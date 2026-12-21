# Third-party software in `lib/` and `foto/`

| Package | License | Source |
|---|---|---|
| Pyodide 314.0.8 (with CPython) | MPL-2.0 (CPython: PSF-2.0) | https://github.com/pyodide/pyodide |
| pypdfium2 5.15.2 (with PDFium) | Apache-2.0 / BSD-3-Clause and PDFium licenses | https://github.com/pypdfium2-team/pypdfium2 |
| PyYAML 6.0.3 | MIT | https://github.com/yaml/pyyaml |
| Pillow 12.2.0 | MIT-CMU | https://github.com/python-pillow/Pillow |

| ONNX Runtime Web 1.31.1 | MIT | https://github.com/microsoft/onnxruntime |
| ppu-paddle-ocr 6.12.0 | MIT | https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr |
| ppu-ocv 4.0.1 | MIT | https://github.com/PT-Perkasa-Pilar-Utama/ppu-ocv |
| PP-OCRv6 small models (PaddleOCR) | Apache-2.0 | https://huggingface.co/snowfluke/ppu-paddle-ocr-models |

In `foto/ppu` only the import paths were changed, so that everything loads from this site. The other files are unmodified. License texts are inside the `.whl` archives and in `foto/`.
