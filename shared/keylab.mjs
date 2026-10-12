// Key lab logic, no DOM: make a hybrid ATEP identity with the real core (Rust compiled to WebAssembly),
// name the public file after the Agent ID, and check that the new keys work. Nothing here touches a network
// or any storage; the secret exists only in memory until the page hands it to the visitor as a download.

import * as atep from "../vendor/atep-core/index.js";

export async function ready(wasm) {
  await atep.init(wasm);
}

/** `atep-<base32>.pub`: the Agent ID is the hash of the bundle, so the name checks the contents. No colon: Windows forbids it. */
export const publicFileName = (agentId) => `atep-${agentId.slice("atep:".length)}.pub`;

/**
 * The ID split for display: "atep:" then 13 blocks of four characters (the 52 character body divides evenly, so no short last block).
 * The page colours alternate blocks and draws no gap, so the ID reads as one string and selecting it copies the real Agent ID.
 */
export function splitAgentId(agentId) {
  const body = agentId.slice("atep:".length);
  return ["atep:", ...(body.match(/.{1,4}/g) || [])];
}

/** `atep-<base32>.key`: the secret key file named by the Agent ID, like the public file. No colon: Windows forbids it. */
export const secretFileName = (agentId) => `atep-${agentId.slice("atep:".length)}.key`;

/** A new identity with signing and encryption keys. `secret` is the CBOR secret key file (atep-<agent id>.key). */
export function makeIdentity() {
  const identity = atep.keygen(true);
  const secret = identity.exportSecret();
  const bundle = identity.publicBundle;
  return { identity, agentId: identity.agentId, bundle, secret, fileName: publicFileName(identity.agentId), secretName: secretFileName(identity.agentId) };
}

/** Use an existing secret key file (atep-<agent id>.key, or identity.key from the command line tool). Throws a plain message when it is not one, or has no encryption keys. */
export function importIdentity(secretBytes) {
  let identity;
  try { identity = atep.Identity.fromSecret(secretBytes); } catch { throw new Error("That file is not an ATEP secret key."); }
  if (!identity.hasEncryption) throw new Error("This key has no encryption keys. Make a new one here.");
  return { identity, agentId: identity.agentId, bundle: identity.publicBundle, secret: identity.exportSecret(), fileName: publicFileName(identity.agentId), secretName: secretFileName(identity.agentId) };
}

/** Prove the new keys work: sign a short message, encrypt it to the identity itself, then verify and open it. */
export function checkWorks(identity, now = Math.floor(Date.now() / 1000)) {
  const nonce = crypto.getRandomValues(new Uint8Array(16));
  const text = "key lab check";
  const signed = identity.sign(new TextEncoder().encode(text), { contentType: "text/plain", issuedAt: now, expiresAt: now + 300, nonce });
  const envelope = atep.encrypt(signed, identity.publicBundle);
  const r = atep.verify(envelope, {}, { recipient: identity, now });
  const ok = r.ok === true && r.signer === identity.agentId && new TextDecoder().decode(atep.hexToBytes(r.payload_hex)) === text;
  return { ok, envelopeBytes: envelope.length, signer: r.ok ? r.signer : null, step: r.ok ? null : r.step, error: r.ok ? null : r.error };
}

export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Overwrite a secret in memory when the visitor is done (best effort: JavaScript gives no guarantee about copies). */
export function wipe(bytes) {
  if (bytes) bytes.fill(0);
}

export { atep };
