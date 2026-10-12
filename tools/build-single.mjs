// Builds dist/atep-keylab-<version>.html: the Key Lab and Envelope Creator in ONE file (CSS, modules, images and the ATEP
// WebAssembly inside), plus dist/releases.json and dist/SHA256SUMS. esbuild is a build tool only; nothing of it is in the output.
// Usage: cd tools/build && npm install, then: node tools/build-single.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { build } = await import(path.join(root, "tools/build/node_modules/esbuild/lib/main.js"));
const read = (p) => fs.readFileSync(path.join(root, p));
const safe = (t) => t.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--"); // nothing inside a script may close it
const version = /VERSION = "([^"]+)"/.exec(read("shared/version.mjs").toString())[1];
const built = new Date().toISOString().slice(0, 10);

// version.mjs and gallery.mjs are the page's two scripts; the Key Lab and Envelope Creator load lazily from gallery.mjs.
const out = await build({
  stdin: { contents: 'import "./shared/version.mjs"; import "./shared/gallery.mjs";', resolveDir: root, sourcefile: "entry.mjs" },
  bundle: true, minify: true, format: "esm", write: false, legalComments: "none", logLevel: "warning", target: "es2022",
  external: ["node:fs/promises"], // the ATEP package reads the wasm from disk only under Node; the page passes the bytes itself
});
const js = out.outputFiles[0].text;
const wasm = read("vendor/atep-core/wasm/atep_wasm_bg.wasm").toString("base64");
const uri = (f, type) => `data:${type};base64,${read(f).toString("base64")}`;

let html = read("index.html").toString("utf8");
const swap = (from, to) => { if (!html.includes(from)) throw new Error(`index.html lacks ${from}`); html = html.split(from).join(to); };
swap('<link rel="stylesheet" href="style.css">', `<style>\n${read("style.css").toString("utf8")}\n</style>`);
swap('href="assets/favicon.svg"', `href="${uri("assets/favicon.svg", "image/svg+xml")}"`);
swap('href="assets/favicon-32.png"', `href="${uri("assets/favicon-32.png", "image/png")}"`);
swap('src="assets/atep-wordmark.jpg"', `src="${uri("assets/atep-wordmark.jpg", "image/jpeg")}"`);
swap('<script type="module" src="shared/version.mjs"></script>\n', "");
swap('<script type="module" src="shared/gallery.mjs"></script>',
  `<script>globalThis.__ATEP_WASM = Uint8Array.from(atob("${wasm}"), (c) => c.charCodeAt(0));</script>\n<script type="module">\n${safe(js)}\n</script>`);
if (/(?:src|href)="(?:assets|shared|style)/.test(html)) throw new Error("the page still points at an outside file");

fs.mkdirSync(path.join(root, "dist"), { recursive: true });
const name = `atep-keylab-${version}.html`;
const bytes = Buffer.from(html, "utf8");
fs.writeFileSync(path.join(root, "dist", name), bytes);
const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
fs.writeFileSync(path.join(root, "dist/SHA256SUMS"), `${sha256}  ${name}\n`);
fs.writeFileSync(path.join(root, "dist/releases.json"), JSON.stringify({ tools: [{ id: "keylab", name: "ATEP Key Lab and Envelope Creator", version, date: built, file: name, size: bytes.length, sha256 }] }, null, 2) + "\n");
console.log(`dist/${name}: ${(bytes.length / 1048576).toFixed(2)} MB, sha256 ${sha256}`);
