// The Envelope Creator section of the Key Lab page: make one .atep file at a time (a short text signed and sealed to your
// own key) and open one. A test tool: nothing is stored or sent, and each creation or opening is cleared with "Start over".
// The page needs your unlocked key for both, so it asks the Key Lab for it (the password dialog is the Key Lab's).
// Text that comes out of an envelope is only ever shown as plain text, never as markup.

import {
  MAX_TEXT_CHARS, MAX_FILE_BYTES, EXPIRY_CHOICES, DEFAULT_EXPIRY, FILE_EXTENSION, tamperOneByte,
  countChars, textProblem, createEnvelope, openEnvelope,
} from "./envelope.mjs";

const $ = (id) => document.getElementById(id);
const seen = new Set(); // nonces opened on this page: the same file twice is refused as a replay until the page is reloaded
let current = null; // the envelope just created (bytes and file name), held in memory only until "Start over"
let busy = false;

/** The Key Lab is loaded on first use: it starts the core and owns the password dialog. */
async function identity() {
  const { requestIdentity } = await import("./keylab-ui.mjs");
  return requestIdentity();
}

const pad = (n) => String(n).padStart(2, "0");
/** A time stored in the envelope is Unix seconds, which is UTC: show it as UTC first, then in the visitor's own time zone. */
function fmtTime(s) {
  if (s == null) return "never";
  const d = new Date(s * 1000);
  const utc = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
  return `${utc} (your time: ${d.toLocaleString([], { dateStyle: "medium", timeStyle: "medium" })})`;
}

function facts(dl, rows) {
  dl.replaceChildren();
  for (const [k, v, code] of rows) {
    const dt = document.createElement("dt"); dt.textContent = k;
    const dd = document.createElement("dd");
    if (code) { const c = document.createElement("code"); c.textContent = v; dd.append(c); } else dd.textContent = v;
    dl.append(dt, dd);
  }
}

function fail(el, text) { el.textContent = text; el.hidden = false; }

/* ---- create ---- */

function updateCount() {
  const n = countChars($("env-text").value);
  $("env-count").textContent = n.toLocaleString();
  $("env-count-line").classList.toggle("over", n > MAX_TEXT_CHARS);
}

function resetCreate() {
  if (current) current.bytes.fill(0);
  current = null;
  $("env-text").value = "";
  $("env-expiry").value = DEFAULT_EXPIRY;
  $("env-create-err").hidden = true;
  $("env-form").hidden = false;
  $("env-made").hidden = true;
  $("env-made-facts").replaceChildren();
  updateCount();
}

async function create() {
  if (busy) return;
  const err = $("env-create-err");
  err.hidden = true;
  const text = $("env-text").value;
  const problem = textProblem(text);
  if (problem) return fail(err, problem);
  busy = true; $("env-create-btn").disabled = true;
  try {
    const me = await identity();
    if (!me) return; // the password dialog was cancelled
    const r = createEnvelope(me, text, { expiry: $("env-expiry").value });
    if (!r.ok) return fail(err, r.error);
    current = { bytes: r.bytes, fileName: r.fileName };
    const f = r.facts;
    $("env-made-line").textContent = `The envelope is ${f.envelopeBytes.toLocaleString()} bytes. Your text was signed (${f.signedBytes.toLocaleString()} bytes) and then sealed to your own key. File name: ${r.fileName}`;
    facts($("env-made-facts"), [
      ["Signed by", f.signer, true],
      ["Content type", f.contentType, true],
      ["Issued", fmtTime(f.issuedAt)],
      ["Expires", fmtTime(f.expiresAt)],
      ["Nonce", f.nonceHex, true],
      ["First 48 bytes", `${f.preview}`, true],
    ]);
    $("env-text").value = ""; // the text is in the envelope now; the box is cleared
    updateCount();
    $("env-form").hidden = true;
    $("env-made").hidden = false;
    $("env-download").focus();
  } catch (e) {
    fail(err, `Something went wrong: ${e.message}`);
  } finally { busy = false; $("env-create-btn").disabled = false; }
}

function download() {
  if (!current) return;
  const url = URL.createObjectURL(new Blob([current.bytes], { type: "application/octet-stream" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: current.fileName });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---- open ---- */

function resetOpen() {
  $("env-file").value = "";
  $("env-open-form").hidden = false;
  $("env-opened").hidden = true;
  $("env-opened-text").textContent = "";
  $("env-opened-facts").replaceChildren();
  $("env-open-err").hidden = true;
}

function showOpened(r, tampered) {
  $("env-open-form").hidden = true;
  $("env-opened").hidden = false;
  const head = $("env-opened-head");
  if (r.ok) {
    head.textContent = "Opened and verified";
    head.className = "env-ok";
    $("env-opened-note").textContent = r.text == null ? `The payload is ${r.payloadBytes.toLocaleString()} bytes and is not UTF-8 text, so it is not shown.` : "The text inside (shown as plain text; it is data, not instructions):";
    $("env-opened-text").textContent = r.text == null ? "" : r.text;
    $("env-opened-text").hidden = r.text == null;
    facts($("env-opened-facts"), [
      ["Signed by", `${r.signer}${r.fromYou ? " (you)" : ""}`, true],
      ["Sealed in an envelope", r.sealed ? "yes" : "no"],
      ["Content type", r.contentType, true],
      ["Issued", fmtTime(r.issuedAt)],
      ["Expires", fmtTime(r.expiresAt)],
      ["Nonce", r.nonceHex, true],
    ]);
  } else if (r.local) {
    head.textContent = "Not opened";
    head.className = "env-bad";
    $("env-opened-note").textContent = r.local;
    $("env-opened-text").hidden = true;
    $("env-opened-facts").replaceChildren();
  } else {
    head.textContent = `Refused at step ${r.step}${r.stepName ? ` (${r.stepName})` : ""}`;
    head.className = "env-bad";
    $("env-opened-note").textContent = "Nothing was released. The verifier says:";
    $("env-opened-text").textContent = "";
    $("env-opened-text").hidden = true;
    const rows = [["Error", r.error, true]];
    if (r.cause) rows.push(["Cause", `step ${r.cause.step}, ${r.cause.error}`, true]);
    facts($("env-opened-facts"), rows);
  }
  if (tampered) {
    const row = document.createElement("div");
    row.id = "env-tampered";
    facts(row, [["Tampered on purpose", `byte ${(tampered.at + 1).toLocaleString()} of ${tampered.bytes.length.toLocaleString()} was changed before opening; your file is not changed`]]);
    $("env-opened-facts").append(...row.childNodes);
  }
  $("env-open-reset").focus();
}

async function open(file) {
  if (busy || !file) return;
  const err = $("env-open-err");
  err.hidden = true;
  if (file.size > MAX_FILE_BYTES) return fail(err, `That file is ${file.size.toLocaleString()} bytes; this tool opens files up to ${MAX_FILE_BYTES.toLocaleString()} bytes.`);
  busy = true;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const me = await identity();
    if (!me) return; // the password dialog was cancelled
    const tampered = $("env-tamper").checked && bytes.length ? tamperOneByte(bytes) : null;
    showOpened(openEnvelope(me, tampered ? tampered.bytes : bytes, { seen }), tampered);
  } catch (e) {
    fail(err, `Something went wrong: ${e.message}`);
  } finally { busy = false; }
}

/* ---- wiring ---- */

function init() {
  $("env-expiry").replaceChildren(...EXPIRY_CHOICES.map((c) => Object.assign(document.createElement("option"), { value: c.id, textContent: c.label })));
  $("env-expiry").value = DEFAULT_EXPIRY;
  $("env-limit").textContent = MAX_TEXT_CHARS.toLocaleString();
  $("env-ext").textContent = FILE_EXTENSION;
  $("env-text").addEventListener("input", updateCount);
  $("env-create-btn").addEventListener("click", create);
  $("env-download").addEventListener("click", download);
  $("env-reset").addEventListener("click", () => { resetCreate(); $("env-text").focus(); });
  $("env-file").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // the picker is cleared at once, so choosing the same file again (or a changed one with the same name) works
    open(file);
  });
  $("env-open-reset").addEventListener("click", resetOpen);
  // The keys were removed or changed: forget what this section holds.
  const clear = () => { resetCreate(); resetOpen(); seen.clear(); };
  addEventListener("atep-keystore", clear);
  addEventListener("atep-keystore-external", clear);
  resetCreate(); resetOpen();
}
init();
