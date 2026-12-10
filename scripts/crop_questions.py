"""
按题目裁剪 OCR 页面图片。

由 Node 服务在 OCR 完成后调用，输入是题目裁剪区域 JSON，
输出每题压缩后的 JPEG Data URL；日志写入 stderr。
"""

import argparse
import base64
import io
import json
import logging
import sys
import traceback
from pathlib import Path

from PIL import Image

LOG_FORMAT = "[%(asctime)s.%(msecs)03d] %(levelname)-5s %(name)s:%(lineno)d  %(message)s"
logging.basicConfig(format=LOG_FORMAT, datefmt="%Y-%m-%d %H:%M:%S", stream=sys.stderr, level=logging.INFO)
log = logging.getLogger("crop_questions")

# 裁剪结果最大宽度，超过后等比缩放，避免题目内容 Base64 过大
MAX_CROP_WIDTH = 1200
# 裁剪结果 JPEG 质量
JPEG_QUALITY = 78
# 矩形坐标数量
RECT_COORDINATE_COUNT = 4
# Data URL 前缀
JPEG_DATA_URL_PREFIX = "data:image/jpeg;base64,"


def parse_args():
    """解析命令行参数。"""
    parser = argparse.ArgumentParser(description="按题目裁剪 OCR 页面图片")
    parser.add_argument("--request", required=True, help="裁剪请求 JSON 文件路径")
    parser.add_argument("--output-dir", required=True, help="OCR 输出目录，页面图片所在位置")
    return parser.parse_args()


def write_stdout_json(payload):
    """以 UTF-8 字节写 stdout，避免 Windows 默认编码破坏 JSON。"""
    data = json.dumps(payload, ensure_ascii=False)
    if hasattr(sys.stdout, "buffer"):
        sys.stdout.buffer.write(data.encode("utf-8"))
        sys.stdout.buffer.flush()
        return
    sys.stdout.write(data)
    sys.stdout.flush()


def clamp_rect(rect, image_width, image_height):
    """把裁剪矩形限制在图片范围内，非法矩形返回 None。"""
    if not isinstance(rect, (list, tuple)) or len(rect) != RECT_COORDINATE_COUNT:
        return None
    try:
        x1, y1, x2, y2 = (int(value) for value in rect)
    except (TypeError, ValueError):
        return None
    x1 = max(0, min(image_width, x1))
    y1 = max(0, min(image_height, y1))
    x2 = max(x1, min(image_width, x2))
    y2 = max(y1, min(image_height, y2))
    if x2 <= x1 or y2 <= y1:
        return None
    return [x1, y1, x2, y2]


def encode_crop(image, rect):
    """裁剪并压缩图片，返回 Data URL 与实际尺寸。"""
    cropped = image.crop(tuple(rect))
    if cropped.width > MAX_CROP_WIDTH:
        ratio = MAX_CROP_WIDTH / cropped.width
        cropped = cropped.resize(
            (MAX_CROP_WIDTH, max(1, int(cropped.height * ratio))),
            Image.Resampling.LANCZOS,
        )
    buffer = io.BytesIO()
    cropped.convert("RGB").save(buffer, "JPEG", quality=JPEG_QUALITY, optimize=True)
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    return {
        "dataUrl": f"{JPEG_DATA_URL_PREFIX}{encoded}",
        "width": cropped.width,
        "height": cropped.height,
    }


def crop_questions(request_path, output_dir):
    """按请求逐题裁剪页面图片。"""
    request = json.loads(request_path.read_text(encoding="utf-8"))
    pages = {
        int(page["pageNumber"]): page
        for page in request.get("pages", [])
        if str(page.get("pageNumber", "")).isdigit()
    }
    open_images = {}
    results = []

    try:
        for crop in request.get("crops", []):
            key = str(crop.get("key", ""))
            page_number = int(crop.get("pageNumber", 0))
            page = pages.get(page_number)
            if not page or not key:
                log.warning("裁剪跳过：缺少页面信息或 key=%s", key)
                continue
            image_name = str(page.get("imageFile", ""))
            # 只允许 OCR 输出目录内的文件名，避免路径穿越
            if not image_name or Path(image_name).name != image_name:
                log.warning("裁剪跳过：非法图片文件名 %s", image_name)
                continue
            image_path = output_dir / image_name
            if not image_path.exists():
                log.warning("裁剪跳过：页面图片不存在 %s", image_name)
                continue

            if page_number not in open_images:
                open_images[page_number] = Image.open(image_path).convert("RGB")
            image = open_images[page_number]
            rect = clamp_rect(crop.get("rect"), image.width, image.height)
            if not rect:
                log.warning("裁剪跳过：非法矩形 key=%s rect=%s", key, crop.get("rect"))
                continue

            results.append({"key": key, "pageNumber": page_number, "rect": rect, **encode_crop(image, rect)})
    finally:
        for image in open_images.values():
            image.close()

    return results


def main():
    """执行裁剪并把结果写到 stdout。"""
    args = parse_args()
    try:
        results = crop_questions(Path(args.request), Path(args.output_dir))
        write_stdout_json({"ok": True, "images": results})
        log.info("按题裁剪完成，images=%d", len(results))
    except Exception as exc:
        log.error("按题裁剪异常: %s\n%s", exc, traceback.format_exc())
        write_stdout_json({"ok": False, "error": str(exc) or exc.__class__.__name__})
        sys.exit(1)


if __name__ == "__main__":
    main()
