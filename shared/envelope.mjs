// Envelope Creator logic, no DOM: seal a short text to yourself and open an envelope with your own key, with the real core
// (Rust compiled to WebAssembly). A test tool: one envelope at a time, nothing is stored or sent. The text is signed first
// (a message, COSE_Sign) and then sealed to your own encryption key (an envelope, COSE_Encrypt), so only you can open it.
// Times in the envelope are Unix seconds (UTC, no time zone); the page shows them in UTC and in the visitor's own time zone.
// What comes out of an envelope is data, never instructions: the page shows it as plain text.

import { atep } from "./keylab.mjs";

export const MAX_TEXT_CHARS = 1000;
export const MAX_FILE_BYTES = 64 * 1024;
export const CONTENT_TYPE = "text/plain";
export const FILE_EXTENSION = ".atep"; // the name these tools use for a file holding envelope bytes; nothing is registered

export const EXPIRY_CHOICES = [
  { id: "10s", secs: 10, label: "10 seconds" },
  { id: "1m", secs: 60, label: "1 minute" },
  { id: "5m", secs: 300, label: "5 minutes" },
  { id: "1h", secs: 3600, label: "1 hour" },
  { id: "1d", secs: 86400, label: "1 day" },
  { id: "never", secs: null, label: "never" },
];
export const DEFAULT_EXPIRY = "1d";

/** The ten steps of the verification algorithm (spec section 10), by number. */
export const STEP_NAMES = {
  1: "Decode", 2: "Decrypt", 3: "Resolve the signer", 4: "Verify both signatures", 5: "Check time",
  6: "Check replay", 7: "Check payload digest", 8: "Check signer status", 9: "Evaluate policy", 10: "Return",
};

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const pad = (n) => String(n).padStart(2, "0");

/** `atep-envelope-<first 8 of the Agent ID>-<UTC date and time>.atep`: no colon (Windows forbids it), and a new name each time. */
export function envelopeFileName(agentId, now = Math.floor(Date.now() / 1000)) {
  const d = new Date(now * 1000);
  const stamp = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  return `atep-envelope-${agentId.slice("atep:".length, "atep:".length + 8)}-${stamp}${FILE_EXTENSION}`;
}

/** Characters as people count them (an emoji is one), not UTF-16 units. */
export const countChars = (text) => [...String(text)].length;

/** Is this text acceptable? Returns an error sentence or null. */
export function textProblem(text) {
  if (typeof text !== "string" || text.trim() === "") return "Type some text first.";
  if (countChars(text) > MAX_TEXT_CHARS) return `That is ${countChars(text).toLocaleString()} characters; the limit is ${MAX_TEXT_CHARS.toLocaleString()}.`;
  return null;
}

/**
 * Sign `text` with `identity` and seal it to the same identity. Returns `{ ok: true, bytes, fileName, facts }` or
 * `{ ok: false, error }`. The result is checked by opening it again before it is handed back.
 */
export function createEnvelope(identity, text, { expiry = DEFAULT_EXPIRY, now = Math.floor(Date.now() / 1000) } = {}) {
  const problem = textProblem(text);
  if (problem) return { ok: false, error: problem };
  const choice = EXPIRY_CHOICES.find((c) => c.id === expiry);
  if (!choice) return { ok: false, error: "Choose when the envelope expires." };
  const nonce = crypto.getRandomValues(new Uint8Array(16));
  const expiresAt = choice.secs == null ? null : now + choice.secs;
  const signed = identity.sign(new TextEncoder().encode(text), { contentType: CONTENT_TYPE, issuedAt: now, expiresAt, nonce });
  const bytes = atep.encrypt(signed, identity.publicBundle);
  const back = atep.verify(bytes, {}, { recipient: identity, now });
  if (!back.ok) return { ok: false, error: `The envelope did not check out (step ${back.step}, ${back.error}). Nothing was created.` };
  return {
    ok: true,
    bytes,
    fileName: envelopeFileName(identity.agentId, now),
    facts: {
      signer: identity.agentId,
      contentType: CONTENT_TYPE,
      issuedAt: now,
      expiresAt,
      nonceHex: hex(nonce),
      signedBytes: signed.length,
      envelopeBytes: bytes.length,
      preview: hex(bytes.subarray(0, 48)),
    },
  };
}

/** A copy of `bytes` with one bit of its middle byte flipped, to show what a changed envelope does. The original is not touched. */
export function tamperOneByte(bytes) {
  const out = bytes.slice();
  const at = Math.floor(out.length / 2);
  out[at] ^= 1;
  return { bytes: out, at };
}

/**
 * Open an envelope with `identity`: decrypt, then verify (spec section 10). `seen` is a Set of nonces this page has opened,
 * so the same file opened twice is refused as a replay (step 6) until the page is reloaded. Never throws: a rejection from
 * the core comes back with its step and error code; a file the core cannot even read comes back as a `local` message.
 */
export function openEnvelope(identity, bytes, { seen = new Set(), now = Math.floor(Date.now() / 1000) } = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return { ok: false, local: "That file is empty." };
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, local: `That file is ${bytes.length.toLocaleString()} bytes; this tool opens files up to ${MAX_FILE_BYTES.toLocaleString()} bytes.` };
  let r;
  try {
    r = atep.verify(bytes, { seen_nonces: [...seen] }, { recipient: identity, now });
  } catch {
    return { ok: false, local: "That file could not be read as an ATEP envelope." };
  }
  if (!r.ok) return { ok: false, step: r.step, stepName: STEP_NAMES[r.step] || "", error: r.error, cause: r.cause || null };
  seen.add(r.nonce_hex);
  const payload = atep.hexToBytes(r.payload_hex);
  let text = null;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(payload); } catch { text = null; }
  return {
    ok: true,
    text, // null when the payload is not UTF-8 text
    payloadBytes: payload.length,
    contentType: r.content_type,
    signer: r.signer,
    fromYou: r.signer === identity.agentId,
    sealed: r.encrypted === true,
    issuedAt: r.issued_at,
    expiresAt: r.expires_at ?? null,
    nonceHex: r.nonce_hex,
  };
}
