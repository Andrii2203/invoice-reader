// npm run build — збирає pozycje.ts у ../pozycje.js
import { build } from "esbuild";
await build({ entryPoints: ["pozycje.ts"], bundle: true, format: "esm", minify: true, outfile: process.argv[2] ?? "../pozycje.js", legalComments: "none", banner: { js: "/* Line items. Table parsing: invoice-extractor, Copyright (c) 2026 renanbazinin, MIT. Contains bidi-js, Copyright (c) 2021 Jason Johnston, MIT. Full texts: THIRD_PARTY.md */" } });
