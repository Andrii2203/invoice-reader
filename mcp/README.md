# invoice-reader-mcp

A local MCP server that reads PDF invoices, scans and photos for your AI assistant (Claude, Cursor and other MCP clients). It runs the same reader as https://andrii2203.github.io/invoice-reader/.

- **Reads** one file or a folder (PDF, JPG, PNG, WebP): invoice number, issue and due date, seller, buyer, VAT IDs, IBAN, currency, net, discount, tax, gross, and the line items. A credit note keeps its minus.
- **Says what is doubtful:** a missing number or total, net − discount + tax that does not equal gross to the cent, line items that do not add up.
- **Saves** Excel (invoices and line items on two sheets, doubtful cells in yellow), CSV or JSON. An existing file is never replaced unless you ask for it.

## What leaves your computer
The server itself sends nothing: no network, no language model, no account. But your AI assistant sees whatever the server returns to it, and a cloud assistant sends that to its provider. If you only want a table, ask the assistant to *save* the folder: it then gets the counts, the names of files with problems and nothing else from the invoices.

## Limits
- Scans and photos: PP-OCRv6 small runs on your computer. The first 5 pages of a scanned PDF are read. HEIC and TIFF files are named in the answer but not read: save them as JPG or PDF.
- Built for invoices in English, German, French, Dutch and Polish.
- On 196 held-out test PDFs 95.6 % of the fields were right. Values without a doubt mark were still wrong in 2.6 % of cases, so check the document before you pay. Most test invoices are synthetic.
- On 39 held-out scans and pictures of invoices 94.7 % of the fields were right. 3.5 % of the values read were wrong, and none of these had a doubt mark, so every row read from a scan or photo says that it needs a comparison with the picture.
- A scan or photo takes about 2 to 6 seconds per page on a 2025 laptop and about 1 GB of memory while it is read.
- Line items are read from the first 20 pages.
- Big folders are read in steps of about 25 seconds; the assistant continues by itself.

## Tools
| Tool | What it does |
|---|---|
| `read_invoices` | `path` (file or folder), `recursive`, `items`, `offset` → fields, line items, doubts |
| `save_invoices` | `path`, `output` (.xlsx, .csv, .json), `recursive`, `overwrite` → one table |

## Set up
Needs Node.js 20.12 or newer. Tested with Claude Code on Windows (Node 24) and with a plain MCP client on Windows, Linux and macOS (Node 20 and 24).

Claude Code:
```
claude mcp add invoice-reader -- npx -y invoice-reader-mcp
```

Claude Desktop, Cursor and others:
```json
{ "mcpServers": { "invoice-reader": { "command": "npx", "args": ["-y", "invoice-reader-mcp"] } } }
```
Then ask: *“Save all invoices from C:\Invoices\November to C:\Invoices\november.xlsx and tell me what to check.”*

The first start downloads about 60 MB (most of it is the reader for scans and photos). On a slow connection the assistant may give up waiting: install it first with the command below. `npx` also asks npm for the current version at every start. To start without internet, install once with `npm install -g invoice-reader-mcp` and use the command `invoice-reader-mcp` with no arguments.

## License
MIT. Third-party software in `assets/` keeps its own licenses: see THIRD_PARTY.md. Questions and wrong readings: https://github.com/Andrii2203/invoice-reader/issues (please do not attach real invoices).
