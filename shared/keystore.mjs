// The keystore: the visitor's ATEP identity kept in this browser, encrypted with a password. The key lab writes it
// and the gallery reads only its public part (to know that keys exist). Layout of the stored value:
//
//   { v: 1, meta: { agentId, created, fileName, bundle, name }, vault: { v, kdf, iter, salt, iv, ct } }
//
// `meta` is public (an Agent ID names public keys, `bundle` is the public key bundle, base64url, and `name` is the display
// name the visitor chose, used only on this device and never sent anywhere; it is kept outside the vault so it can be changed
// without the password). `vault` holds { secret } encrypted with AES-256-GCM under a
// PBKDF2-SHA256 key (shared/vault.mjs). No recovery exists. Storage is passed in so the logic can be tested; in the
// browser it is localStorage. Every access is wrapped: storage can be missing, full or blocked.

import { createVault, openVault, toB64u, fromB64u } from "./vault.mjs";

export const KEYSTORE_KEY = "atep-keystore-v1";

const browserStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function storageAvailable(storage = browserStorage()) {
  if (!storage) return false;
  try {
    const k = "atep-storage-test";
    storage.setItem(k, "1");
    const ok = storage.getItem(k) === "1";
    storage.removeItem(k);
    return ok;
  } catch { return false; }
}

/** The public part of the saved keystore, or null when there is none (or it is damaged). Never throws. */
export function readMeta(storage = browserStorage()) {
  try {
    const raw = storage && storage.getItem(KEYSTORE_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw);
    const m = j && j.v === 1 && j.vault && j.meta;
    if (!m || !/^atep:[a-z2-7]{52}$/.test(m.agentId)) return null;
    let bundle = null;
    try { bundle = m.bundle ? fromB64u(m.bundle) : null; } catch { bundle = null; }
    return { agentId: m.agentId, created: Number(m.created) || 0, fileName: String(m.fileName || ""), bundle, name: cleanName(m.name) };
  } catch { return null; }
}

/** Encrypt the secret key under `password` and store it. Returns true when it was stored. */
export async function saveKeys({ secret, agentId, fileName, bundle, name, created = Math.floor(Date.now() / 1000), password }, storage = browserStorage(), iterations) {
  if (!storage) return false;
  const { stored } = await createVault(password, { secret: toB64u(secret) }, iterations);
  try {
    storage.setItem(KEYSTORE_KEY, JSON.stringify({ v: 1, meta: { agentId, created, fileName, bundle: bundle ? toB64u(bundle) : undefined, name: cleanName(name) || undefined }, vault: stored }));
    return true;
  } catch { return false; }
}

/** Decrypt and return the secret key bytes. A wrong password throws Error("wrong password or damaged vault"). */
export async function unlockKeys(password, storage = browserStorage()) {
  const raw = storage && storage.getItem(KEYSTORE_KEY);
  if (!raw) throw new Error("No keys are saved in this browser.");
  const j = JSON.parse(raw);
  const { data } = await openVault(password, j.vault);
  return fromB64u(data.secret);
}

/** Re-encrypt under a new password (the old one must be right). Returns true when stored. */
export async function changePassword(oldPassword, newPassword, storage = browserStorage(), iterations) {
  const secret = await unlockKeys(oldPassword, storage);
  const meta = readMeta(storage);
  const ok = await saveKeys({ secret, agentId: meta.agentId, fileName: meta.fileName, bundle: meta.bundle, name: meta.name, created: meta.created, password: newPassword }, storage, iterations);
  secret.fill(0);
  return ok;
}

/** The display name as stored: control characters removed, spaces collapsed, at most 40 characters. Empty when nothing is left. */
export function cleanName(text) {
  return [...String(text ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim()].slice(0, 40).join("").trim();
}

/** The default display name: a short form of the Agent ID, the same form used to file the password with a password manager. */
export const shortAgentId = (agentId) => `atep-${agentId.slice("atep:".length, "atep:".length + 8)}`;

/** Change the display name without the password (it is public metadata). Returns the stored name, or null when there are no saved keys. */
export function setName(name, storage = browserStorage()) {
  try {
    const raw = storage && storage.getItem(KEYSTORE_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw);
    const clean = cleanName(name) || shortAgentId(j.meta.agentId);
    j.meta.name = clean;
    storage.setItem(KEYSTORE_KEY, JSON.stringify(j));
    return clean;
  } catch { return null; }
}

export function eraseKeys(storage = browserStorage()) {
  try { storage && storage.removeItem(KEYSTORE_KEY); return true; } catch { return false; }
}

/**
 * Remove everything this page keeps in the browser: the saved keys and any other setting it saved (this also clears the
 * data of the chat and simulator demos that earlier versions of this site kept). Every entry whose name starts with "atep-" is deleted, so nothing is left behind when a
 * new one is added later. Whichever screen asks to remove the keys, this is what runs.
 */
export function eraseAll(storage = browserStorage()) {
  let ok = eraseKeys(storage);
  try {
    if (storage) for (const k of Object.keys(storage)) if (k.startsWith("atep-")) storage.removeItem(k);
  } catch { ok = false; }
  return ok;
}

/* ---- passwords ---- */

const COMMON = ["password", "passw0rd", "12345678", "123456789", "qwertyui", "qwerty123", "letmein", "iloveyou", "11111111", "00000000", "admin123", "welcome1"];

/**
 * A rough estimate for guidance, not a guarantee: bits from length and character classes, with a penalty for repeats,
 * runs and well-known passwords. Returns { ok, score 0-4, label, hint }. `ok` means long enough to be accepted (8+).
 */
export function passwordStrength(pw) {
  const len = [...pw].length;
  if (len < 8) return { ok: false, score: 0, label: "Too short", hint: `Use at least 8 characters (${8 - len} more).` };
  const lower = pw.toLowerCase();
  if (COMMON.some((c) => lower.includes(c))) return { ok: true, score: 1, label: "Weak", hint: "That is a very common password. Pick something no one could guess, or use the generator." };
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^A-Za-z0-9]/.test(pw)) pool += 33;
  const distinct = new Set(pw).size;
  let bits = Math.min(len, distinct * 2) * Math.log2(pool || 1);
  if (/(.)\1{2,}/.test(pw)) bits -= 10;
  if (/(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|asdf|zxcv)/i.test(pw)) bits -= 12;
  bits = Math.max(0, bits);
  if (bits < 40) return { ok: true, score: 1, label: "Weak", hint: "Longer is stronger: try four or five unrelated words, or use the generator." };
  if (bits < 60) return { ok: true, score: 2, label: "Fair", hint: "A few more characters or words would make it good." };
  if (bits < 80) return { ok: true, score: 3, label: "Good", hint: "Keep it in a password manager." };
  return { ok: true, score: 4, label: "Strong", hint: "Keep it in a password manager: there is no recovery." };
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols, no look-alikes (0 O 1 I)
/** A random password of 20 symbols (100 bits) in four groups: XXXXX-XXXXX-XXXXX-XXXXX. */
export function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...bytes].map((b) => ALPHABET[b & 31]); // 256 is a multiple of 32, so no bias
  return [0, 5, 10, 15].map((i) => chars.slice(i, i + 5).join("")).join("-");
}

/* ---- identicon ---- */

/** A 5x5 mirrored pattern and a hue (0 to 7) derived from the Agent ID, so a key is recognizable at a glance. */
export function identicon(agentId) {
  const body = agentId.slice("atep:".length);
  const v = [...body].map((c) => (c >= "a" ? c.charCodeAt(0) - 97 : c.charCodeAt(0) - 24)); // base32 digit values 0..31
  const cells = [];
  for (let r = 0; r < 5; r++) {
    const row = [];
    for (let c = 0; c < 3; c++) row.push(((v[(r * 3 + c) % v.length] >> (c % 3)) & 1) === 1);
    cells.push([row[0], row[1], row[2], row[1], row[0]]);
  }
  return { cells, hue: (v[40] ^ v[41]) % 8 };
}
