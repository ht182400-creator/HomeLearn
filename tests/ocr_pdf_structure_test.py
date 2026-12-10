"""PaddleOCR 结果结构提取测试。

案例库：tests/cases/ocr-pdf-structure.json（ID 与测试代码一一对应）。
只加载脚本标准库部分，不初始化 PaddleOCR 管线。
"""

import importlib.util
import json
import logging
import sys
import traceback
import unittest
from pathlib import Path

LOG_FORMAT = "[%(asctime)s.%(msecs)03d] %(levelname)-5s %(name)s:%(lineno)d  %(message)s"
logging.basicConfig(format=LOG_FORMAT, datefmt="%Y-%m-%d %H:%M:%S", stream=sys.stderr, level=logging.INFO)
log = logging.getLogger("ocr_pdf_structure_test")

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SCRIPT_PATH = PROJECT_ROOT / "scripts" / "ocr_pdf.py"
CASE_PATH = Path(__file__).resolve().parent / "cases" / "ocr-pdf-structure.json"


def load_ocr_module():
    """从文件路径加载 OCR 脚本，避免依赖包名。"""
    spec = importlib.util.spec_from_file_location("ocr_pdf_under_test", SCRIPT_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FakeResult:
    """模拟 PaddleOCR 结果对象，仅暴露 json 属性。"""

    def __init__(self, payload):
        self.json = payload


class OcrStructureTest(unittest.TestCase):
    """按数据驱动验证文本行与坐标提取。"""

    @classmethod
    def setUpClass(cls):
        cls.module = load_ocr_module()
        cls.cases = json.loads(CASE_PATH.read_text(encoding="utf-8"))

    def test_extract_result_lines(self):
        """每个案例都应输出预期的文本行与裁剪矩形。"""
        for case in self.cases:
            with self.subTest(case=case["id"]):
                try:
                    payload = case["input"]["result"]
                    lines = self.module.extract_result_lines(
                        FakeResult({"res": payload}),
                        case["input"]["width"],
                        case["input"]["height"],
                    )
                    self.assertEqual(lines, case["expected"]["lines"])
                    log.info("%s %s 通过", case["id"], case["description"])
                except Exception as exc:
                    log.error("%s 异常: %s\n%s", case["id"], exc, traceback.format_exc())
                    raise


if __name__ == "__main__":
    unittest.main(verbosity=2)
