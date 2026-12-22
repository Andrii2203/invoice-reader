// node pakiet.mjs [тека для .tgz] — кладе рушій сторінки в assets і пакує. Нічого не публікує. У репозиторії рушій лежить поверхом вище, у нас — у strona/wydanie.
import { cpSync, existsSync, mkdirSync } from "node:fs"; import { execSync } from "node:child_process"; import { fileURLToPath } from "node:url"; import { resolve } from "node:path";
const M = fileURLToPath(new URL(".", import.meta.url)), W = M + (existsSync(M + "../engine.zip") ? "../" : "../strona/wydanie/"), out = resolve(process.argv[2] ?? M + "wydanie"); mkdirSync(out, { recursive: true }); mkdirSync(M + "assets/lib", { recursive: true });
for (const f of ["engine.zip", "pozycje.js", "foto.js"]) cpSync(W + f, M + "assets/" + f);
for (const d of ["lib", "foto"]) cpSync(W + d, M + "assets/" + d, { recursive: true });
console.log(execSync(`npm pack --pack-destination "${out}"`, { cwd: M, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim());
