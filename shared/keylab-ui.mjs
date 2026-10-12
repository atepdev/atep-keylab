// Key lab page. A guided flow: make keys, protect them with a password (saved encrypted in this browser), back them
// up, then a ready screen that a returning visitor lands on. The secret key is held in memory only while this page
// has it unlocked; the saved copy is encrypted (shared/keystore.mjs). Nothing here uses a network.

import { ready, makeIdentity, importIdentity, checkWorks, splitAgentId, toBase64, wipe, secretFileName, atep } from "./keylab.mjs";
import { storageAvailable, readMeta, saveKeys, unlockKeys, changePassword, eraseKeys, eraseAll, passwordStrength, randomPassword, identicon, cleanName, shortAgentId, setName, KEYSTORE_KEY } from "./keystore.mjs";

const $ = (id) => document.getElementById(id);
const state = { phase: "intro", quickPassword: null, skippedBackup: false, name: "", ident: null, saved: false, meta: null, backedUp: false, checked: null, imported: false, persisted: null };
let storageOk = true;

/* ------------------------------------------------------------------ helpers */

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
let toastTimer = null;
function toast(text, ms = 3500) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function download(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied.`); } catch { toast("Copying is blocked in this browser. Select the text and copy it by hand."); }
}
/** The name a browser's password manager files the password under: derived from the Agent ID, the same at save and unlock. */
const usernameFor = (agentId) => `atep-${agentId.slice(5, 13)}`;
/** Offer the password to the browser's password manager (Chrome's credential API). Other browsers use the form fields. */
async function offerToPasswordManager(username, password) {
  try {
    if (window.PasswordCredential && navigator.credentials?.store) await navigator.credentials.store(new window.PasswordCredential({ id: username, name: "ATEP key lab", password }));
  } catch { /* the form fields remain the fallback; a refusal is not an error */ }
}
/** Tell the page (the gallery banner and cards) that the keys were saved or removed in this tab. */
const notifyKeystore = () => window.dispatchEvent(new Event("atep-keystore"));
const fmtDate = (s) => new Date(s * 1000).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });

/** The Agent ID as one continuous string in alternating-colour blocks (no gaps, so selecting it copies the real ID). */
function fillId(el, agentId) {
  el.replaceChildren(...splitAgentId(agentId).map((part) => h("span", { class: part === "atep:" ? "chunk prefix" : "chunk" }, part)));
}
function fillIdenticon(el, agentId) {
  const { cells, hue } = identicon(agentId);
  el.className = el.className.replace(/\bkl-h-\d\b/g, "").trim() + ` kl-h-${hue}`;
  el.replaceChildren(...cells.flat().map((on) => h("span", { class: on ? "kl-cell on" : "kl-cell" })));
}

const STAGES = ["intro", "protect", "backup", "ready"];
let firstShow = true; // the first screen appears on page load: do not scroll to it or take focus
function show(phase) {
  state.phase = phase;
  for (const s of STAGES) $(`stage-${s}`).hidden = s !== phase;
  $("status").hidden = true;
  if (!firstShow && !$("keylab").hidden) $("keylab").scrollIntoView({ block: "nearest" });
  render();
  const focus = { intro: "btn-make", protect: "pw1", backup: "dl-sec", ready: "h-ready" }[phase];
  const el = $(focus);
  const wasFirst = firstShow;
  firstShow = false;
  if (el && !wasFirst) { if (phase === "ready") el.setAttribute("tabindex", "-1"); el.focus({ preventScroll: true }); }
}

/* ------------------------------------------------------------------ rendering */

function render() {
  if (state.phase === "protect") {
    fillId($("id-protect"), state.ident.agentId);
    fillIdenticon($("ic-protect"), state.ident.agentId);
    $("pw-user").value = usernameFor(state.ident.agentId);
    $("h-protect").textContent = state.imported ? "Keys loaded. Protect them." : "Keys made. Protect them.";
    updatePwFeedback();
  }
  if (state.phase === "backup") $("sec-name").textContent = state.ident ? state.ident.secretName : "atep-<agent id>.key";
  if (state.phase === "ready") renderReady();
}

function renderReady() {
  const id = state.ident?.agentId || state.meta?.agentId;
  fillId($("id-ready"), id);
  fillIdenticon($("ic-ready"), id);
  const saved = state.saved && state.meta;
  $("ready-sub").textContent = saved
    ? `Saved in this browser, encrypted${state.meta.created ? `, made ${fmtDate(state.meta.created)}` : ""}.`
    : "Not saved in this browser. Download your files before you leave this page.";
  const unlocked = !!state.ident;
  const chips = [
    [saved ? "ok" : "warn", saved ? "Saved in this browser, encrypted" : "Not saved here"],
    [unlocked ? "ok" : "muted", unlocked ? "Unlocked for this visit" : "Locked: password needed to use the secret key"],
  ];
  if (state.backedUp) chips.push(["ok", "Backup downloaded this visit"]);
  else if (state.skippedBackup) chips.push(["warn", "No backup downloaded yet"]);
  if (state.checked === true) chips.push(["ok", "Checked: signs, encrypts and verifies"]);
  if (saved && state.persisted === true) chips.push(["ok", "The browser agreed to keep this data"]);
  if (saved && state.persisted === false) chips.push(["muted", "The browser may clear this data on its own"]);
  $("chips").replaceChildren(...chips.map(([k, t]) => h("li", { class: `kl-chip ${k}` }, t)));
  const bundle = state.ident?.bundle || state.meta?.bundle;
  const name = id ? `atep-${id.slice(5)}.pub` : "";
  $("pub-name").textContent = name;
  $("dl-pub").disabled = !bundle; $("copy-b64").disabled = !bundle;
  $("manage-hint").textContent = unlocked
    ? "Your secret key is open for this visit. It is never shown on screen."
    : "Your secret key is locked. Enter your password to back it up, check it or change the password.";
  $("btn-chpw").hidden = !saved;
  $("btn-save-now").hidden = saved || !state.ident;
  $("btn-erase").hidden = !saved;
  // The password Quick Start made, shown once.
  // The display name: the heading and the profile field.
  const shown = (state.saved && state.meta?.name) || state.name || shortAgentId(id);
  $("h-ready").textContent = shown;
  if (document.activeElement !== $("in-name2")) $("in-name2").value = shown;
  $("card-pw").hidden = !state.quickPassword;
  $("quick-pw").textContent = state.quickPassword || "";
}

/* ---------------------------------------------------------------- password UI */

function updatePwFeedback() {
  const pw = $("pw1").value, again = $("pw2").value;
  const r = passwordStrength(pw);
  const fill = $("meter-fill");
  fill.className = `kl-fill s${pw ? r.score : 0}`;
  $("pw-hint").textContent = pw ? `${r.label}. ${r.hint}` : "Use at least 8 characters.";
  $("pw-match").textContent = again ? (pw === again ? "The passwords match." : "The passwords do not match yet.") : "";
}
$("pw1").addEventListener("input", updatePwFeedback);
$("pw2").addEventListener("input", updatePwFeedback);
$("eye").addEventListener("click", () => {
  const on = $("pw1").type === "password";
  for (const id of ["pw1", "pw2"]) $(id).type = on ? "text" : "password";
  $("eye").textContent = on ? "Hide" : "Show";
  $("eye").setAttribute("aria-pressed", String(on));
  $("eye").setAttribute("aria-label", on ? "Hide password" : "Show password");
});
$("btn-suggest").addEventListener("click", () => {
  const pw = randomPassword();
  $("pw1").value = pw; $("pw2").value = pw;
  $("pw1").type = "text"; $("pw2").type = "text";
  $("eye").textContent = "Hide"; $("eye").setAttribute("aria-pressed", "true");
  const out = $("suggest-out");
  out.hidden = false;
  out.replaceChildren("Suggested: ", h("code", { translate: "no" }, pw), " ", h("button", { type: "button", class: "kl-linkish", onclick: () => copy(pw, "Password") }, "Copy"), h("span", { class: "kl-hintline" }, " Save it in your password manager now."));
  updatePwFeedback();
});

/* ---- info tips: a small "i" icon that floats an explanation, here and inside the backup dialog ---- */
/** Wire an info icon to its bubble: click toggles, an outside click or Escape closes (Escape closes only the bubble). */
function bindTip(btn, tip) {
  const set = (open) => {
    tip.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) { // point the arrow at the icon
      const bb = btn.getBoundingClientRect(), t = tip.getBoundingClientRect();
      tip.style.setProperty("--arrow-x", `${Math.max(14, Math.min(t.width - 14, bb.left + bb.width / 2 - t.left))}px`);
    }
  };
  btn.addEventListener("click", () => set(tip.hidden));
  const outside = (e) => {
    if (!btn.isConnected) { document.removeEventListener("click", outside); removeEventListener("keydown", esc, true); return; }
    if (!tip.hidden && e.target !== btn && !tip.contains(e.target)) set(false);
  };
  const esc = (e) => {
    if (!btn.isConnected) { removeEventListener("keydown", esc, true); document.removeEventListener("click", outside); return; }
    if (e.key === "Escape" && !tip.hidden) { e.stopImmediatePropagation(); set(false); btn.focus(); }
  };
  document.addEventListener("click", outside);
  addEventListener("keydown", esc, true); // capture: runs before the dialog's own Escape handling
}
bindTip($("info-btn"), $("info-tip"));

/* ------------------------------------------------------------------ the flow */

/** The display name for new keys: what was typed (step-by-step setup only), or a short form of the Agent ID. */
const nameFor = (agentId) => ($("quick").checked ? "" : cleanName($("in-name").value)) || shortAgentId(agentId);
// The name field belongs to the step-by-step setup: with Quick Start on it is hidden and the short Agent ID is used.
$("quick").addEventListener("change", () => { $("name-field").hidden = $("quick").checked; });

$("btn-make").addEventListener("click", () => {
  state.ident = makeIdentity(); state.saved = false; state.backedUp = false; state.skippedBackup = false; state.imported = false;
  state.name = nameFor(state.ident.agentId);
  state.checked = checkWorks(state.ident.identity).ok;
  if ($("quick").checked && storageOk) return quickSetup();
  goProtectOrBackup();
});

/**
 * The end of Quick Start. The password is shown once with a Copy button (it opens the keys), and, for keys made
 * here, the visitor is asked whether to download a backup of the secret key: nothing downloads on its own, and an info
 * bubble says the file is only a backup because the keys are already saved in this browser for this page. When the dialog
 * closes the Key Lab tucks itself away so the page shows the name banner. The password stays in the lab
 * (until it is hidden or the page is left) in case the visitor wants it again.
 */
async function finishQuickStart(pw) {
  const backup = !state.imported; // keys loaded from a file already have a copy
  const pwBox = h("p", { class: "kl-suggest" }, h("code", { translate: "no" }, pw));
  const copyBtn = h("button", { type: "button", class: "kl-btn", onclick: () => copy(pw, "Password") }, "Copy password");
  const yes = await modal({
    title: "You're all set",
    before: [
      h("p", { class: "kl-hint" }, "Your password. It opens your keys. Save it in your password manager now: it is shown once here."),
      pwBox, h("div", { class: "kl-row" }, copyBtn),
    ],
    ...(backup ? {
      lead: "Want a backup copy of your secret key?",
      info: "These files are only backups. Your keys are already saved, encrypted, in this browser for this page, so you do not need the file to use it. Keep it private if you download it: it is the way back in if you lose your password.",
      okText: "Download backup", cancelText: "Continue",
    } : { okText: "Done", hideCancel: true }),
    onSubmit: async () => {},
  });
  if (backup && yes) { download(state.ident.secretName, state.ident.secret); state.backedUp = true; state.skippedBackup = false; toast("Backup downloaded. Keep it private."); }
  else if (backup) state.skippedBackup = true;
  renderReady();
  window.dispatchEvent(new Event("atep-lab-close")); // Quick Start is done: tuck the lab away
}

/**
 * Quick Start: assume the defaults and automate what can be automated. A strong random password is made and used to
 * save the keys encrypted in this browser, the password is offered to the browser's password manager when the browser allows it (a page opened from a file usually gets no prompt, so the page tells the visitor to save it themselves), a backup of the
 * ready screen shows the password once and a dialog asks whether to download a backup of the secret key (not for keys loaded
 * from a file the visitor already has). The backup file is the way back in if the password is lost.
 */
async function quickSetup() {
  const btn = $("btn-make");
  btn.disabled = true; btn.textContent = "Setting up...";
  const pw = randomPassword();
  try {
    const ok = await saveKeys({ secret: state.ident.secret, agentId: state.ident.agentId, fileName: state.ident.fileName, bundle: state.ident.bundle, name: state.name, password: pw });
    if (!ok) { toast("Quick Start could not save in this browser. Choose a password yourself instead.", 6000); show("protect"); return; }
    state.saved = true; state.meta = readMeta(); notifyKeystore();
    await offerToPasswordManager(usernameFor(state.ident.agentId), pw);
    if (navigator.storage?.persist) { try { state.persisted = await navigator.storage.persist(); } catch { state.persisted = null; } }
    state.quickPassword = pw;
    show("ready");
    await finishQuickStart(pw);
  } catch (ex) {
    toast(ex.message || "Quick Start could not finish. Choose a password yourself instead.", 6000);
    show("protect");
  } finally {
    btn.disabled = false; btn.textContent = "Run Setup";
  }
}
$("btn-import").addEventListener("click", () => $("in-import").click());
$("in-import").addEventListener("change", async () => {
  const f = $("in-import").files[0];
  if (!f) return;
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const ident = importIdentity(bytes);
    bytes.fill(0);
    const named = /^atep-([a-z2-7]{52})\.key$/.exec(f.name);
    if (named && `atep:${named[1]}` !== ident.agentId) toast("Note: the file name carries a different Agent ID than the key inside. The key inside is the one used.", 7000);
    state.ident = ident; state.saved = false; state.backedUp = true; state.imported = true;
    state.name = nameFor(ident.agentId);
    state.checked = checkWorks(ident.identity).ok;
    if ($("quick").checked && storageOk) quickSetup(); else goProtectOrBackup();
  } catch (ex) { toast(ex.message, 5000); }
  $("in-import").value = "";
});

function goProtectOrBackup() {
  if (!storageOk) { toast("This browser blocks saving, so the keys cannot be kept here. Download your files.", 6000); show("backup"); return; }
  show("protect");
}

$("form-protect").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("protect-err");
  err.hidden = true;
  const pw = $("pw1").value;
  if (!passwordStrength(pw).ok) return fail(err, "The password needs at least 8 characters.");
  if (pw !== $("pw2").value) return fail(err, "The two passwords are different.");
  const btn = $("btn-save");
  btn.disabled = true; btn.textContent = "Encrypting...";
  try {
    const ok = await saveKeys({ secret: state.ident.secret, agentId: state.ident.agentId, fileName: state.ident.fileName, bundle: state.ident.bundle, name: state.name, password: pw });
    if (!ok) return fail(err, "The browser refused to store the keys (storage may be full or blocked). Download your files instead.");
    state.saved = true; state.meta = readMeta(); notifyKeystore();
    await offerToPasswordManager(usernameFor(state.ident.agentId), pw);
    $("pw1").value = ""; $("pw2").value = ""; $("suggest-out").hidden = true;
    updatePwFeedback();
    if (navigator.storage?.persist) { try { state.persisted = await navigator.storage.persist(); } catch { state.persisted = null; } }
    toast("Saved in this browser, encrypted.");
    show(state.imported ? "ready" : "backup");
  } catch (ex) {
    fail(err, ex.message || "Could not save the keys.");
  } finally {
    btn.disabled = false; btn.textContent = "Save encrypted in this browser";
  }
});
function fail(el, text) { el.textContent = text; el.hidden = false; }

$("btn-skip").addEventListener("click", () => show("backup"));

/* ---- backup ---- */
function updateBackupGate() { $("btn-backup-done").disabled = !($("ack").checked || state.backedUp); }
$("ack").addEventListener("change", updateBackupGate);
$("dl-sec").addEventListener("click", () => { download(state.ident.secretName, state.ident.secret); state.backedUp = true; $("ack").checked = true; updateBackupGate(); toast("Secret key downloaded. Keep it private."); });
$("btn-backup-done").addEventListener("click", () => show("ready"));

/* ---- ready: share and manage ---- */
function bundleNow() { return state.ident?.bundle || state.meta?.bundle || null; }
/**
 * For the Envelope Creator (shared/envelope-ui.mjs): the unlocked identity, asking for the password when the keys are saved but
 * locked. Returns null when there are no saved keys or the dialog was cancelled.
 */
export async function requestIdentity() {
  if (!state.ident && !state.meta) return null;
  if (!(await ensureUnlocked())) return null;
  return state.ident.identity;
}
$("copy-id").addEventListener("click", () => copy(state.ident?.agentId || state.meta.agentId, "Agent ID"));
$("dl-pub").addEventListener("click", () => { const b = bundleNow(); if (!b) return; const id = state.ident?.agentId || state.meta.agentId; if (atep.agentId(b) !== id) return toast("The saved public key does not match the Agent ID. Do not use it."); download(`atep-${id.slice(5)}.pub`, b); });
$("copy-b64").addEventListener("click", () => { const b = bundleNow(); if (b) copy(toBase64(b), "Public key"); });

async function ensureUnlocked() {
  if (state.ident) return true;
  const ok = await modal({
    title: "Unlock your keys",
    username: usernameFor(state.meta.agentId),
    fields: [{ id: "m-pw", label: "Password", type: "password", autocomplete: "current-password" }],
    okText: "Unlock",
    onSubmit: async (v) => {
      let secret;
      try { secret = await unlockKeys(v["m-pw"]); } catch (ex) { throw new Error(ex.message === "wrong password or damaged vault" ? "That password does not open these keys." : ex.message); }
      state.ident = importIdentity(secret);
      secret.fill(0);
    },
  });
  if (ok) renderReady();
  return ok;
}

$("btn-check").addEventListener("click", async () => {
  if (!(await ensureUnlocked())) return;
  const r = checkWorks(state.ident.identity);
  state.checked = r.ok;
  $("manage-out").textContent = r.ok ? `Works: signed, encrypted to itself (${r.envelopeBytes.toLocaleString()} byte envelope), verified and opened.` : `Failed at step ${r.step} (${r.error}).`;
  renderReady();
});
$("btn-backup").addEventListener("click", async () => {
  if (!(await ensureUnlocked())) return;
  download(secretFileName(state.ident.agentId), state.ident.secret);
  state.backedUp = true; renderReady();
  toast("Secret key downloaded. Keep it private.");
});
$("btn-chpw").addEventListener("click", async () => {
  const ok = await modal({
    title: "Change password",
    username: usernameFor(state.meta.agentId),
    fields: [
      { id: "m-old", label: "Current password", type: "password", autocomplete: "current-password" },
      { id: "m-new", label: "New password (8 or more characters)", type: "password", autocomplete: "new-password" },
      { id: "m-new2", label: "Repeat the new password", type: "password", autocomplete: "new-password" },
    ],
    okText: "Change password",
    onSubmit: async (v) => {
      if (!passwordStrength(v["m-new"]).ok) throw new Error("The new password needs at least 8 characters.");
      if (v["m-new"] !== v["m-new2"]) throw new Error("The two new passwords are different.");
      try { if (!(await changePassword(v["m-old"], v["m-new"]))) throw new Error("The browser refused to store the keys."); await offerToPasswordManager(usernameFor(state.meta.agentId), v["m-new"]); }
      catch (ex) { throw new Error(ex.message === "wrong password or damaged vault" ? "The current password is wrong." : ex.message); }
    },
  });
  if (ok) { toast("Password changed."); }
});
$("btn-save-now").addEventListener("click", () => show("protect"));
$("form-name").addEventListener("submit", (e) => {
  e.preventDefault();
  const id = state.ident?.agentId || state.meta?.agentId;
  const name = cleanName($("in-name2").value) || shortAgentId(id);
  if (state.saved && state.meta) { const kept = setName(name); if (kept) { state.meta = readMeta(); notifyKeystore(); } }
  state.name = name;
  $("in-name2").value = name;
  renderReady();
  toast("Display name saved on this device.");
});
$("copy-pw").addEventListener("click", () => state.quickPassword && copy(state.quickPassword, "Password"));
$("dismiss-pw").addEventListener("click", () => { state.quickPassword = null; renderReady(); toast("Password hidden. It is not shown again."); });
$("btn-new").addEventListener("click", async () => {
  const ok = await modal({
    title: "Make new keys?",
    text: state.saved ? "The new keys replace the ones saved in this browser once you save them. Anything sealed to the old keys cannot be opened without your backup of the old key file." : "These keys are not saved here. Download them first if you still need them.",
    okText: "Make new keys", danger: true,
    onSubmit: async () => {},
  });
  if (!ok) return;
  wipe(state.ident?.secret);
  state.quickPassword = null;
  state.ident = makeIdentity(); state.backedUp = false; state.imported = false; state.checked = checkWorks(state.ident.identity).ok;
  goProtectOrBackup();
});
$("btn-erase").addEventListener("click", async () => {
  const ok = await modal({
    title: "Remove the keys from this browser?",
    text: `Everything this page saved in this browser is deleted: the keys and your settings. If you have no backup of the key file, these keys are gone for good.`,
    okText: "Remove keys", danger: true,
    onSubmit: async () => {},
  });
  if (!ok) return;
  eraseAll(); // the keys and every other thing this page saved, whoever they belong to
  resetAfterRemoval();
  notifyKeystore();
  toast("Keys removed from this browser.");
});

/**
 * Back to a clean start after the saved keys are gone, whether the visitor pressed Remove or the storage was cleared some
 * other way: the secret held in memory is wiped, every field and switch of the setup returns to its default (Quick Start on,
 * no typed name, no password), and the first screen shows.
 */
function resetAfterRemoval() {
  wipe(state.ident?.secret);
  Object.assign(state, { phase: "intro", quickPassword: null, skippedBackup: false, name: "", ident: null, saved: false, meta: null, backedUp: false, checked: null, imported: false, persisted: null });
  for (const id of ["in-name", "pw1", "pw2", "in-name2"]) $(id).value = "";
  $("quick").checked = true; $("name-field").hidden = true;
  $("ack").checked = false; $("btn-backup-done").disabled = true;
  $("suggest-out").hidden = true; $("protect-err").hidden = true; $("manage-out").textContent = "";
  $("quick-pw").textContent = ""; $("card-pw").hidden = true;
  for (const id of ["pw1", "pw2"]) $(id).type = "password";
  $("eye").textContent = "Show"; $("eye").setAttribute("aria-pressed", "false");
  updatePwFeedback();
  show("intro");
}

/* ---------------------------------------------------------------------- modal */

let modalReturn = null;
function modal({ title, text, lead, info, before = [], after = [], hideCancel = false, username, fields = [], okText = "OK", cancelText = "Cancel", danger = false, onSubmit }) {
  return new Promise((resolve) => {
    modalReturn = document.activeElement;
    $("modal-title").textContent = title;
    $("modal-err").hidden = true;
    $("modal-ok").textContent = okText;
    $("modal-cancel").textContent = cancelText;
    $("modal-cancel").hidden = hideCancel;
    $("modal-ok").className = danger ? "kl-primary danger" : "kl-primary";
    const body = [...before];
    if (text) body.push(h("p", { class: "kl-hint" }, text));
    if (lead) { // a question with an optional info bubble beside it
      const parts = [lead];
      if (info) {
        const btn = h("button", { type: "button", class: "kl-info", "aria-expanded": "false", "aria-label": "More about this" }, "i");
        const tip = h("span", { class: "kl-tip", hidden: true }, info);
        parts.push(" ", btn, tip);
        queueMicrotask(() => bindTip(btn, tip));
      }
      body.push(h("p", { class: "kl-lead" }, ...parts));
    }
    body.push(...after);
    if (username) body.push(h("input", { type: "text", id: "m-user", name: "username", autocomplete: "username", value: username, class: "sr-only", tabindex: "-1", "aria-hidden": "true" }));
    for (const f of fields) body.push(h("label", { class: "kl-field" }, h("span", {}, f.label), h("input", { type: f.type || "text", id: f.id, autocomplete: f.autocomplete || "off", required: true })));
    $("modal-body").replaceChildren(...body);
    $("modal").hidden = false;
    const finish = (value) => {
      $("modal").hidden = true;
      $("modal-body").replaceChildren();
      $("modal-form").onsubmit = null; $("modal-cancel").onclick = null; $("modal-backdrop").onclick = null;
      if (modalReturn && document.contains(modalReturn)) modalReturn.focus();
      resolve(value);
    };
    $("modal-form").onsubmit = async (e) => {
      e.preventDefault();
      const values = Object.fromEntries(fields.map((f) => [f.id, $(f.id).value]));
      $("modal-ok").disabled = true;
      try { await onSubmit(values); finish(true); }
      catch (ex) { $("modal-err").textContent = ex.message; $("modal-err").hidden = false; }
      finally { $("modal-ok").disabled = false; }
    };
    $("modal-cancel").onclick = () => finish(false);
    $("modal-backdrop").onclick = () => finish(false);
    addEventListener("keydown", function esc(e) { if (e.key === "Escape" && !$("modal").hidden) finish(false); if ($("modal").hidden) removeEventListener("keydown", esc); });
    ($("modal-body").querySelector("input") || $("modal-ok")).focus();
  });
}

/* ------------------------------------------------------------------ other tabs, and storage cleared from outside */

/** The saved keys changed without this page doing it (another tab, or storage cleared from the browser): follow them. */
function syncWithStorage() {
  const meta = readMeta();
  if (!meta && state.saved) { resetAfterRemoval(); return; } // the keys this page was showing are gone
  state.meta = meta;
  state.saved = !!meta;
  if (state.phase === "ready") renderReady();
}
addEventListener("storage", (e) => { if (e.key === KEYSTORE_KEY || e.key === null) syncWithStorage(); });
addEventListener("atep-keystore-external", syncWithStorage); // storage cleared from the browser: no storage event reaches this tab, the page notices by polling

/* ------------------------------------------------------------------------ boot */

try {
  await ready(globalThis.__ATEP_WASM); // the one-file build puts the WebAssembly bytes here; served from a folder this is undefined and the core fetches its own file
  storageOk = storageAvailable();
  state.meta = readMeta();
  if (state.meta) {
    state.saved = true;
    if (navigator.storage?.persisted) { try { state.persisted = await navigator.storage.persisted(); } catch { state.persisted = null; } }
    show("ready");
  } else {
    if (!storageOk) $("info-btn").closest("p").insertAdjacentElement("afterend", h("p", { class: "kl-err" }, "This browser blocks saving, so keys made here cannot be kept. You can still make them and download the files."));
    show("intro");
  }
} catch (e) {
  $("status").textContent = `Could not load the ATEP module: ${e.message}`;
}
