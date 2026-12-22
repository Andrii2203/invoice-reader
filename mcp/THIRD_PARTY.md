# Third-party software

In `assets/`:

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
| invoice-extractor, table parsing and Excel writer (commit 6907bfa), bundled in `pozycje.js` | MIT | https://github.com/renanbazinin/invoice-extractor |
| bidi-js, bundled in `pozycje.js` | MIT | https://github.com/lojjic/bidi-js |

`pozycje.js` contains a changed copy of parts of invoice-extractor: Polish column names, several Excel sheets. In `assets/foto/ppu` only the import paths were changed. The other files are unmodified. License texts of pypdfium2 (with PDFium), PyYAML and Pillow are inside their `.whl` archives (zip files), those of ppu-paddle-ocr and ppu-ocv in `assets/foto/`. ONNX Runtime: https://github.com/microsoft/onnxruntime/blob/main/LICENSE. PP-OCRv6: https://www.apache.org/licenses/LICENSE-2.0. `@napi-rs/canvas` (MIT) is installed by npm as a dependency. Pyodide: https://www.mozilla.org/MPL/2.0/, its source code is in the repository above. CPython: https://docs.python.org/3/license.html

## invoice-extractor

```
MIT License

Copyright (c) 2026 renanbazinin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## bidi-js

```
Copyright (c) 2021 Jason Johnston

MIT License

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
