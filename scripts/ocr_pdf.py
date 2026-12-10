"""
本地 PaddleOCR PDF 识别入口。

由 Node 服务端调用，逐页渲染 PDF 后使用 PP-OCRv5 移动端模型识别文本，
识别结果以 JSON 写入 stdout，日志写入 stderr。
"""

import argparse
import json
import logging
import os
import sys
import traceback
from pathlib import Path

LOG_FORMAT = "[%(asctime)s.%(msecs)03d] %(levelname)-5s %(name)s:%(lineno)d  %(message)s"
logging.basicConfig(format=LOG_FORMAT, datefmt="%Y-%m-%d %H:%M:%S", stream=sys.stderr, level=logging.INFO)
log = logging.getLogger("paddle_ocr_pdf")

# Windows 下不同启动方式可能使用 GBK 等非 UTF-8 标准输出编码，统一强制为 UTF-8
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

# PaddlePaddle 3.3.x 的 oneDNN/PIR 组合在 CPU 上存在已知兼容问题，必须在导入 paddle 前关闭
RUNTIME_ENV_FLAGS = {
    "FLAGS_use_mkldnn": "0",
    "FLAGS_enable_pir_api": "0",
    "PADDLE_PDX_DISABLE_MKLDNN": "1",
    "PADDLE_PDX_ENABLE_MKLDNN_BYDEFAULT": "0",
    "PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK": "True",
    "PADDLE_PDX_MODEL_SOURCE": "BOS",
}
for env_key, env_value in RUNTIME_ENV_FLAGS.items():
    os.environ.setdefault(env_key, env_value)

# OCR 模型配置：移动端检测+识别模型在 CPU 上可在秒级完成单页识别
OCR_DEVICE = "cpu"
OCR_VERSION = "PP-OCRv5"
OCR_LANGUAGE = "ch"
TEXT_DETECTION_MODEL = "PP-OCRv5_mobile_det"
TEXT_RECOGNITION_MODEL = "PP-OCRv5_mobile_rec"
# PDF 渲染倍率：2 倍约 1190×1684，兼顾清晰度与 CPU 推理耗时
PDF_RENDER_SCALE = 2.0
# 每页 Markdown 文件名模板
PAGE_FILE_TEMPLATE = "page_{:03d}.md"
# 每页渲染图片文件名模板，供按题裁剪复用
PAGE_IMAGE_TEMPLATE = "page_{:03d}.jpg"
# 页面图片 JPEG 质量，兼顾清晰度与临时磁盘占用
PAGE_IMAGE_QUALITY = 85
# 行间分隔符与页间分隔符
LINE_SEPARATOR = "\n"
PAGE_SEPARATOR = "\n\n"


def parse_args():
    """解析命令行参数。"""
    parser = argparse.ArgumentParser(description="使用本地 PaddleOCR 识别扫描版 PDF")
    parser.add_argument("--pdf", required=True, help="待识别 PDF 的绝对路径")
    parser.add_argument("--output-dir", required=True, help="文本结果输出目录")
    return parser.parse_args()


def create_ocr_pipeline():
    """创建 CPU 文本检测与识别管线。"""
    try:
        from paddleocr import PaddleOCR
    except ImportError as exc:
        raise RuntimeError("本地 PaddleOCR 未安装，请先安装 paddlepaddle 与 paddleocr") from exc

    try:
        return PaddleOCR(
            lang=OCR_LANGUAGE,
            ocr_version=OCR_VERSION,
            text_detection_model_name=TEXT_DETECTION_MODEL,
            text_recognition_model_name=TEXT_RECOGNITION_MODEL,
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            enable_mkldnn=False,
            device=OCR_DEVICE,
        )
    except Exception as exc:
        log.error("创建 PaddleOCR 管线异常: %s\n%s", exc, traceback.format_exc())
        raise RuntimeError(f"本地 PaddleOCR 初始化失败：{exc}") from exc


def to_plain_list(value):
    """将 NumPy 数组或元组安全转换为 Python 列表。"""
    if value is None:
        return []
    if hasattr(value, "tolist"):
        value = value.tolist()
    if isinstance(value, (list, tuple)):
        return list(value)
    return []


def normalize_box(value, image_width, image_height):
    """把 PaddleOCR 的四点多边形或矩形转成裁剪用的 [x1, y1, x2, y2]。"""
    points = to_plain_list(value)
    if not points:
        return None
    try:
        if isinstance(points[0], (list, tuple)):
            xs = [float(point[0]) for point in points if len(point) >= 2]
            ys = [float(point[1]) for point in points if len(point) >= 2]
        else:
            numbers = [float(number) for number in points]
            if len(numbers) < 4:
                return None
            xs = [numbers[0], numbers[2]]
            ys = [numbers[1], numbers[3]]
        if not xs or not ys:
            return None
        x1 = max(0, min(image_width, int(min(xs))))
        y1 = max(0, min(image_height, int(min(ys))))
        x2 = max(x1, min(image_width, int(max(xs))))
        y2 = max(y1, min(image_height, int(max(ys))))
        return [x1, y1, x2, y2]
    except (TypeError, ValueError, IndexError) as exc:
        log.warning("OCR 坐标转换失败，跳过该行: %s", exc)
        return None


def extract_result_lines(result, image_width, image_height):
    """从 PaddleOCR 结果对象中提取文本行及对应坐标。"""
    payload = getattr(result, "json", {})
    res_data = payload.get("res", {}) if isinstance(payload, dict) else {}
    texts = to_plain_list(res_data.get("rec_texts"))
    if not texts:
        single_text = res_data.get("rec_text")
        texts = [single_text] if single_text else []
    boxes = to_plain_list(res_data.get("rec_boxes"))
    if not boxes:
        boxes = to_plain_list(res_data.get("rec_polys"))

    lines = []
    for index, text in enumerate(texts):
        box = normalize_box(boxes[index], image_width, image_height) if index < len(boxes) else None
        lines.append({"text": str(text), "box": box})
    return lines


def extract_result_text(result):
    """从 PaddleOCR 结果对象中提取按版面顺序排列的文本行。"""
    lines = extract_result_lines(result, 0, 0)
    return LINE_SEPARATOR.join(line["text"] for line in lines)


def recognize_pdf(pdf_path, output_dir):
    """逐页识别 PDF，返回页数、合并文本与带坐标的页面结构。"""
    import numpy as np
    import pypdfium2 as pdfium

    pipeline = create_ocr_pipeline()
    page_texts = []
    pages = []
    document = pdfium.PdfDocument(pdf_path)
    try:
        page_count = len(document)
        log.info("开始本地 OCR，pages=%d", page_count)
        for page_index in range(page_count):
            page_image = document[page_index].render(scale=PDF_RENDER_SCALE).to_pil().convert("RGB")
            results = list(pipeline.predict(input=np.asarray(page_image)))
            lines = []
            for result in results:
                lines.extend(extract_result_lines(result, page_image.width, page_image.height))
            page_text = LINE_SEPARATOR.join(line["text"] for line in lines)
            page_texts.append(page_text)

            page_number = page_index + 1
            image_name = PAGE_IMAGE_TEMPLATE.format(page_number)
            page_image.save(output_dir / image_name, "JPEG", quality=PAGE_IMAGE_QUALITY)
            markdown_path = output_dir / PAGE_FILE_TEMPLATE.format(page_number)
            markdown_path.write_text(page_text, encoding="utf-8")
            pages.append({
                "pageNumber": page_number,
                "imageFile": image_name,
                "width": page_image.width,
                "height": page_image.height,
                "lines": lines,
            })
            log.info(
                "第 %d/%d 页识别完成，字符数=%d，行数=%d",
                page_number,
                page_count,
                len(page_text),
                len(lines),
            )
        return page_count, PAGE_SEPARATOR.join(page_texts), pages
    finally:
        document.close()


def write_stdout_json(payload):
    """以 UTF-8 字节写入 stdout，避免 Node 侧按 UTF-8 解码时出现替换字符。"""
    data = json.dumps(payload, ensure_ascii=False)
    if hasattr(sys.stdout, "buffer"):
        sys.stdout.buffer.write(data.encode("utf-8"))
        sys.stdout.buffer.flush()
        return
    sys.stdout.write(data)
    sys.stdout.flush()


def main():
    """执行 OCR 并把结果写到 stdout。"""
    args = parse_args()
    try:
        log.debug("开始本地 OCR, pdf=%s", args.pdf)
        output_dir = Path(args.output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)

        page_count, text, pages = recognize_pdf(args.pdf, output_dir)
        if not text.strip():
            raise RuntimeError("PaddleOCR 未识别到有效文本，请确认 PDF 图片清晰")

        write_stdout_json({
            "ok": True,
            "pageCount": page_count,
            "text": text,
            "pages": pages,
        })
        log.info("本地 OCR 完成，pages=%d, chars=%d", page_count, len(text))
    except Exception as exc:
        log.error("本地 OCR 异常: %s\n%s", exc, traceback.format_exc())
        write_stdout_json({
            "ok": False,
            "error": str(exc) or exc.__class__.__name__,
        })
        sys.exit(1)


if __name__ == "__main__":
    main()
