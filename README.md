# Invoice reader

Drop PDF invoices, get a table. It runs in the browser: files are not uploaded, there is no server.

**Open it: https://andrii2203.github.io/invoice-reader/**

- Every value is framed on the invoice itself. Yellow frames need a check: fix one, or press Enter if it is right.
- Value not found? Click it or draw around it on the page and say what it is.
- A corrected invoice becomes a template: the next invoice with the same form is read the same way. Templates stay in your browser.
- Export to CSV or JSON.

No AI model is used: rules and templates in Python, running through [Pyodide](https://pyodide.org).

## Limits

- Digital PDFs only. No scans, no photos, no line items.
- Rules cover English, German, French, Dutch and Polish invoices. Other forms have to be corrected once.
- Rules alone read 95% of fields correctly on 211 held-out documents (12 fields each). Almost all of them are synthetic or standard samples, 5 are real invoices, and on those the result was 63%. Part of that test set was scans and photos, which this page does not read.
- Learning, measured on 100 synthetic invoices (25 forms) that were not used to build it, with 1 to 4 earlier invoices of the same form already corrected: wrong or empty fields per invoice fell from 1.56 to 0.19, yellow cells from 99.7% to 28.5%. Two wrong values were not marked yellow. On a second set of 113 invoices, where the rules already do well, wrong or empty fields fell only from 0.35 to 0.28.

## Code

`engine/` is the Python source, `engine.zip` is the same code as the page loads it, `app.js` is the page.
Local run: `python -m http.server` in this folder.
