// Password vault for the Key Lab. Everything it keeps (the saved secret key and its settings) is one JSON
// document encrypted with AES-256-GCM under a key derived from the password with PBKDF2-SHA256 (WebCrypto). No
// recovery exists: a lost password means the vault cannot be opened. This protects data at rest in the browser. It does
// not protect against a script running on the page, a browser extension, or someone who watches the password being typed.

const te = new TextEncoder();
const td = new TextDecoder();

export const ITERATIONS = 600000; // PBKDF2-SHA256 work factor (OWASP 2023 guidance); stored per vault so it can be raised later
const FORMAT = 1;

const b64 = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64 = (text) => {
  const pad = "=".repeat((4 - (text.length % 4)) % 4);
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
export { b64 as toB64u, unb64 as fromB64u };

async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** A session holds the derived key in memory so saving does not repeat the slow derivation. It is dropped on lock. */
export class VaultSession {
  #key;
  constructor(key, salt, iterations) {
    this.#key = key;
    this.salt = salt;
    this.iterations = iterations;
  }

  /** Encrypt `data` (any JSON value) to the stored form `{ v, kdf, iter, salt, iv, ct }`. A new random IV per save. */
  async seal(data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, this.#key, te.encode(JSON.stringify(data))));
    return { v: FORMAT, kdf: "PBKDF2-SHA256", iter: this.iterations, salt: b64(this.salt), iv: b64(iv), ct: b64(ct) };
  }
}

/** New vault: derive a key from the password with a fresh random salt. Returns the session and the first stored form. */
export async function createVault(password, data, iterations = ITERATIONS) {
  if (typeof password !== "string" || password.length < 8) throw new Error("The password needs at least 8 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const session = new VaultSession(await deriveKey(password, salt, iterations), salt, iterations);
  return { session, stored: await session.seal(data) };
}

/** Open a stored vault. A wrong password (or damaged data) throws Error("wrong password or damaged vault"). */
export async function openVault(password, stored) {
  if (!stored || stored.v !== FORMAT || stored.kdf !== "PBKDF2-SHA256") throw new Error("unsupported vault format");
  const salt = unb64(stored.salt);
  const iterations = Number(stored.iter);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 10_000_000) throw new Error("unsupported vault format");
  const key = await deriveKey(password, salt, iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(stored.iv) }, key, unb64(stored.ct));
    return { session: new VaultSession(key, salt, iterations), data: JSON.parse(td.decode(pt)) };
  } catch {
    throw new Error("wrong password or damaged vault");
  }
}
