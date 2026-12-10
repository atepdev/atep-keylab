// End-to-end test of the Key Lab and the Envelope Creator in a real (headless) Chromium. Exit code 1 on any failure.
//
//   node serve.mjs 8191 &                                  # in another terminal
//   PLAYWRIGHT_DIR=/path/with/node_modules/ CHROMIUM=/path/to/chrome-headless-shell BASE=http://127.0.0.1:8191/ node tools/browser-test.mjs
//
// PLAYWRIGHT_DIR is a folder whose node_modules holds playwright-core (it is not a dependency of this project). CHROMIUM is
// the browser binary. On a machine without system libraries for the browser, also set LD_LIBRARY_PATH.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()).replace(/\/?$/, "/"));
const { chromium } = require("playwright-core");
const BASE = process.env.BASE || "http://127.0.0.1:8191/";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atep-keylab-"));
let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : "  <- " + detail}`); };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 } });
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
p.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });

await p.goto(BASE); await p.waitForTimeout(1500);
check("the page title is ATEP Key Lab", (await p.title()) === "ATEP Key Lab");
check("the Envelope Creator is hidden before there are keys", !(await p.locator("#envelope").isVisible()));

await p.getByRole("button", { name: /Run Setup/i }).first().click();
await p.waitForTimeout(6000);
const password = (await p.$eval("#quick-pw", (e) => e.textContent)).trim();
check("Quick Start makes keys and shows a password once", password.length > 10);
await p.locator("#modal-cancel").click(); await p.waitForTimeout(1200);
check("only the keystore is saved in the browser", JSON.stringify(await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("atep-")))) === '["atep-keystore-v1"]');
check("the Envelope Creator shows once keys exist", await p.locator("#envelope").isVisible());

await p.fill("#env-text", "Hello from the Envelope Creator é \u{1F600}");
await p.selectOption("#env-expiry", "1h");
await p.click("#env-create-btn"); await p.waitForTimeout(1500);
check("after Create the result shows and the form is really hidden", (await p.locator("#env-made").isVisible()) && !(await p.locator("#env-form").isVisible()));
check("the text box was cleared", (await p.$eval("#env-text", (e) => e.value)) === "");
const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#env-download")]);
const name = dl.suggestedFilename();
const file = path.join(tmp, name);
await dl.saveAs(file);
const bytes = fs.readFileSync(file);
check("the download is a .atep file named atep-envelope-<id>-<time>.atep", /^atep-envelope-[a-z2-7]{8}-\d{8}-\d{6}\.atep$/.test(name) && bytes.length > 5000);

await p.setInputFiles("#env-file", file); await p.waitForTimeout(1500);
check("Open shows the file opened and verified, with the text", (await p.$eval("#env-opened-head", (e) => e.textContent)) === "Opened and verified" && (await p.$eval("#env-opened-text", (e) => e.textContent)).startsWith("Hello from the Envelope Creator"));
check("the Open form is really hidden while the result shows", !(await p.locator("#env-open-form").isVisible()));

async function attempt(buf) {
  if (await p.locator("#env-open-reset").isVisible()) await p.click("#env-open-reset");
  const f = path.join(tmp, "attempt.atep"); fs.writeFileSync(f, buf);
  await p.setInputFiles("#env-file", f); await p.waitForTimeout(900);
  const err = await p.$eval("#env-open-err", (e) => (e.hidden ? "" : e.textContent));
  const head = await p.$eval("#env-opened-head", (e) => e.textContent);
  const facts = (await p.$eval("#env-opened-facts", (e) => e.innerText)).replace(/\s+/g, " ");
  return err || `${head} | ${facts}`;
}
check("the same file again is refused as a replay (step 6)", /step 6.*nonce_replayed/.test(await attempt(bytes)));
const flipped = Buffer.from(bytes); flipped[flipped.length - 5] ^= 1;
check("one byte changed is refused at step 2", /step 2.*aead_failure/.test(await attempt(flipped)));
await p.click("#env-open-reset"); await p.check("#env-tamper");
check("with Tamper 1 byte on, a good file is refused at step 2 and the page says it was changed on purpose", /step 2.*aead_failure.*changed before opening/.test(await attempt(bytes)));
await p.click("#env-open-reset"); await p.uncheck("#env-tamper");
check("a cut-short file is refused at step 1", /step 1.*malformed_cbor/.test(await attempt(bytes.subarray(0, 200))));
check("random bytes are refused at step 1", /step 1/.test(await attempt(Buffer.from(Array.from({ length: 600 }, () => Math.floor(Math.random() * 256))))));
check("a file over 64 KB is turned away with a message", /65,536/.test(await attempt(Buffer.alloc(70 * 1024, 7))));
check("a plain text file is refused", /step 1/.test(await attempt(Buffer.from("hello, I am not an envelope"))));

if (await p.locator("#env-open-reset").isVisible()) await p.click("#env-open-reset");
await p.click("#env-reset");
await p.click("#env-create-btn");
check("an empty text is refused", /Type some text/.test(await p.$eval("#env-create-err", (e) => e.textContent)));
await p.fill("#env-text", "x".repeat(1001)); await p.click("#env-create-btn");
check("1,001 characters is over the limit", /1,001/.test(await p.$eval("#env-create-err", (e) => e.textContent)));

await p.reload(); await p.waitForTimeout(2500);
check("after a reload the Envelope Creator is still there", await p.locator("#envelope").isVisible());
await p.setInputFiles("#env-file", file); await p.waitForTimeout(1200);
check("a locked page asks for the password before opening", await p.locator("#modal").isVisible());
check("the password field in the dialog is styled like the page's fields", (await p.locator("#m-pw").evaluate((e) => getComputedStyle(e).backgroundColor)) === "rgb(10, 19, 27)");
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }); // optional: keep a picture of the dialog
await p.fill("#m-pw", "wrong password here"); await p.click("#modal-ok"); await p.waitForTimeout(1500);
check("a wrong password is refused", /does not open/.test(await p.$eval("#modal-err", (e) => e.textContent)));
await p.fill("#m-pw", password); await p.click("#modal-ok"); await p.waitForTimeout(2500);
check("the right password opens the file", (await p.$eval("#env-opened-head", (e) => e.textContent)) === "Opened and verified");
check("there is no sideways scroll at phone width", !(await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)));
check("no script errors in the whole run", errors.length === 0, JSON.stringify(errors));

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
