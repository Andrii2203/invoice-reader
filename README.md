https://github.com/user-attachments/assets/374eadea-4de4-4590-93a0-c5870759396e

# Invoice reader: PDF invoice to Excel, in your browser

Convert PDF invoices, scans and photos to Excel, CSV or JSON, with line items. It runs in the browser: files are not uploaded, there is no server.

**Open it: https://andrii2203.github.io/invoice-reader/**

Also in [Polski](https://andrii2203.github.io/invoice-reader/pl/), [Deutsch](https://andrii2203.github.io/invoice-reader/de/), [Français](https://andrii2203.github.io/invoice-reader/fr/), [Nederlands](https://andrii2203.github.io/invoice-reader/nl/).

Guides: [Invoice OCR for scans and photos](https://andrii2203.github.io/invoice-reader/invoice-ocr/), [Extract invoice data and line items](https://andrii2203.github.io/invoice-reader/extract-invoice-data/), [Receipt to Excel](https://andrii2203.github.io/invoice-reader/receipt-to-excel/), [Many invoices into one Excel file](https://andrii2203.github.io/invoice-reader/multiple-invoices-to-excel/), [6 ways to get an invoice into Excel](https://andrii2203.github.io/invoice-reader/ways-to-convert-invoice-to-excel/), [Accuracy test results](https://andrii2203.github.io/invoice-reader/accuracy/), [Without uploading files](https://andrii2203.github.io/invoice-reader/invoice-reader-without-upload/), [What the fields on an invoice mean](https://andrii2203.github.io/invoice-reader/invoice-fields/). Test results as [CSV](https://andrii2203.github.io/invoice-reader/accuracy.csv).

- Every value is framed on the invoice itself. Yellow frames need a check: fix one, or press Enter if it is right.
- Value not found? Click it or draw around it on the page and say what it is.
- A corrected invoice becomes a template: the next invoice with the same form is read the same way. Templates stay in your browser.
- Line items (description, quantity, unit price, amount) are listed under the document, with a note whether they add up to the invoice amount.
- Money is compared in whole cents. "Adds up" means net − discount + tax = gross with no tolerance. Credit notes keep their minus. If the document shows a total and says nothing about tax, net and tax stay empty: an unknown tax is not 0.
- Export to Excel (invoices and items on two sheets), CSV (invoices only) or JSON.

No language model is used: rules and templates in Python, running through [Pyodide](https://pyodide.org). Photos and scans are first turned into text by a small recognition model (PaddleOCR), also inside the browser. It is loaded only with the first photo, 46 MB, and then kept.

## Limits

- Line items, on 164 held-out sample documents (759 rows): 97.8% of the amounts, 91.8% of the rows complete with description, quantity and price. Where the page says that the items add up, all amounts were right in 134 of 137 documents. The samples are mostly synthetic, in English and German; Polish tables were checked only on 3 made-up invoices.
- Photos and scans are new. 24 held-out invoices turned into clean image-only scans: 198 of 203 fields correct (the same files as digital PDFs: 200). Photos of crumpled receipts were checked only on the 4 photos the rules were tuned on, so expect worse results on yours. About 2 to 3 seconds per page on a laptop, in the background.
- Rules cover English, German, French, Dutch and Polish invoices. Other forms have to be corrected once.
- Rules alone read 95% of fields correctly on 211 held-out documents (12 fields each). Almost all of them are synthetic or standard samples, 5 are real invoices, and on those the result was 59%.
- Learning, measured on 100 synthetic invoices (25 forms) that were not used to build it, with 1 to 4 earlier invoices of the same form already corrected: wrong or empty fields per invoice fell from 1.56 to 0.19, yellow cells from 99.7% to 28.5%. Two wrong values were not marked yellow. On a second set of 113 invoices, where the rules already do well, wrong or empty fields fell only from 0.35 to 0.28.

## For AI assistants (MCP)

The same reader as a local MCP server for Claude, Cursor and other clients: it reads a folder of PDF invoices, scans and photos and saves Excel, CSV or JSON. The server sends nothing itself, but the assistant sees what it returns. Details: [mcp/](mcp/).

```
claude mcp add invoice-reader -- npx -y invoice-reader-mcp
```

The server is listed on Glama, where you can see its tools and quality score and try it online with MCP Inspector before installing:

[![Andrii2203/invoice-reader MCP server](https://glama.ai/mcp/servers/Andrii2203/invoice-reader/badges/card.svg)](https://glama.ai/mcp/servers/Andrii2203/invoice-reader)

## Code

- `engine/` is the Python source of the reader, `engine.zip` is the same code as the page loads it.
- `app.js`, `foto.js` and `lang.js` are the page. Local run: `python -m http.server` in this folder.
- `tabele/` is the TypeScript source of `pozycje.js` (line items and Excel). Build: `cd tabele && npm ci && npm run build`.
- `mcp/` is the MCP server. Test: `cd mcp && npm ci && node pakiet.mjs && node test.mjs`.
- `tests/` holds property-based tests: rules that must be true for any invoice, tried on thousands of generated ones with a fixed seed. Run: `pip install -r tests/requirements.txt && python -m pytest tests -q`, line items: `cd tests && npm ci && npm test`. A release goes out only when they pass. The rules for rounding, several VAT rates and tax counted from gross come from art. 106e of the Polish VAT Act. Mutation testing (cosmic-ray, on the code that finds the totals) with 19 of the 21 totals rules caught 752 of 1,055 deliberately broken versions, 71%; the first 9 rules caught 43%. Of those that survived, 103 more make the results worse on 538 invoices with known totals, which are checked before every release: 855 of 1,055, 81%.

Code comments are mostly in Polish and Ukrainian.

## License

[MIT](LICENSE). Third-party software keeps its own licenses: [THIRD_PARTY.md](THIRD_PARTY.md). Found an invoice that is read wrong? [Open an issue](https://github.com/Andrii2203/invoice-reader/issues), but please do not attach a real invoice.
