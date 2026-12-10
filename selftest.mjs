// Headless self-test of the Key Lab page logic (real @atep/core crypto, no DOM): key generation, the password vault,
// the keystore, and the page scripts' listeners.
// Usage: node demo/selftest.mjs

let pass = 0;
let fail = 0;
const check = (name, cond, detail = "") => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond || !detail ? "" : "  <- " + detail}`);
};

console.log("\nKey lab (keygen page logic)");
import { ready, secretFileName, importIdentity, makeIdentity, checkWorks, publicFileName, splitAgentId, toBase64, wipe, atep } from "./shared/keylab.mjs";
await ready();
const made = makeIdentity();
check("a new identity has an atep: Agent ID that is the hash of its public bundle", /^atep:[a-z2-7]{52}$/.test(made.agentId) && atep.agentId(made.bundle) === made.agentId);
check("the public file is named atep-<id>.pub with no colon", made.fileName === `atep-${made.agentId.slice(5)}.pub` && !made.fileName.includes(":") && publicFileName(made.agentId) === made.fileName);
const parts = splitAgentId(made.agentId);
check("the ID is split for display into atep: and 13 blocks of four, and the parts join to the real ID with no space", parts[0] === "atep:" && parts.length === 14 && parts.slice(1).every((p) => p.length === 4) && parts.join("") === made.agentId && !parts.some((p) => /\s/.test(p)));
check("the secret key file is named atep-<agent id>.key, with no colon, like the public file", made.secretName === `atep-${made.agentId.slice(5)}.key` && !made.secretName.includes(":") && secretFileName(made.agentId) === made.secretName && /^atep-[a-z2-7]{52}\.key$/.test(made.secretName));
{
  const imp = importIdentity(new Uint8Array(made.secret));
  let junk = null;
  try { importIdentity(new Uint8Array([1, 2, 3])); } catch (e) { junk = e.message; }
  check("importing a secret key file gives the same Agent ID and file names; a junk file is refused plainly", imp.agentId === made.agentId && imp.secretName === made.secretName && imp.fileName === made.fileName && junk === "That file is not an ATEP secret key.");
}
check("the secret key file reloads to the same Agent ID", atep.Identity.fromSecret(new Uint8Array(made.secret)).agentId === made.agentId);
const works = checkWorks(made.identity);
check(`the new keys sign, encrypt to themselves, verify and open (${works.envelopeBytes} byte envelope)`, works.ok === true && works.signer === made.agentId);
const other = makeIdentity();
check("two identities differ", other.agentId !== made.agentId);
check("base64 of the bundle decodes to the same bytes", Buffer.from(toBase64(made.bundle), "base64").equals(Buffer.from(made.bundle)));
const sec = new Uint8Array(made.secret);
wipe(sec);
check("wipe zeroes a secret held in memory", sec.every((b) => b === 0));

console.log("\nVault (the password-encrypted saved keys)");
import { createVault, openVault, VaultSession } from "./shared/vault.mjs";
import { fromB64u } from "./shared/vault.mjs";
{
  const data = { hello: "vault", n: [1, 2, 3] };
  const { session, stored } = await createVault("correct horse", data, 2000);
  check("the vault stores no plaintext", !JSON.stringify(stored).includes("vault") && stored.kdf === "PBKDF2-SHA256" && stored.iter === 2000);
  const opened = await openVault("correct horse", stored);
  check("the right password opens the vault", JSON.stringify(opened.data) === JSON.stringify(data));
  let wrong = null;
  try { await openVault("wrong password", stored); } catch (e) { wrong = e.message; }
  check("a wrong password is refused", wrong === "wrong password or damaged vault");
  const tampered = { ...stored, ct: stored.ct.slice(0, -4) + (stored.ct.endsWith("AAAA") ? "BBBB" : "AAAA") };
  let dmg = null;
  try { await openVault("correct horse", tampered); } catch (e) { dmg = e.message; }
  check("a damaged vault is refused", dmg === "wrong password or damaged vault");
  const a = await opened.session.seal(data), b = await opened.session.seal(data);
  check("each save uses a fresh IV", a.iv !== b.iv && a.ct !== b.ct);
  let short = null;
  try { await createVault("short", data, 1000); } catch (e) { short = e.message; }
  check("a password under 8 characters is refused", /at least 8/.test(short || ""));
}
  // regression guard: the demo page script must keep following the saved keys
  {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("./shared/gallery.mjs", import.meta.url), "utf8");
    const needed = ['addEventListener("storage"', 'addEventListener("atep-keystore"', 'addEventListener("pageshow"', 'addEventListener("atep-lab-close"', 'atep-keystore-external', "setInterval(", "goBtn.addEventListener(", "bindPop("];
    const missing = needed.filter((n) => !src.includes(n));
    check("the demo page script registers every listener that keeps the banner and cards in step with the saved keys" + (missing.length ? ` (missing: ${missing.join(", ")})` : ""), missing.length === 0);
    const lab = readFileSync(new URL("./shared/keylab-ui.mjs", import.meta.url), "utf8");
    const labNeeded = ['addEventListener("storage"', 'addEventListener("atep-keystore-external"', "resetAfterRemoval()"];
    const labMissing = labNeeded.filter((n) => !lab.includes(n));
    check("the Key Lab follows removals made outside the page" + (labMissing.length ? ` (missing: ${labMissing.join(", ")})` : ""), labMissing.length === 0);
  }

console.log("\nKeystore (saved keys, password guidance, identicon)");
import { saveKeys, unlockKeys, readMeta, changePassword, eraseKeys, eraseAll, cleanName, shortAgentId, setName, storageAvailable, passwordStrength, randomPassword, identicon, KEYSTORE_KEY } from "./shared/keystore.mjs";
{
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, _m: m }; };
  const st = mem();
  check("storage that works is reported available, missing storage is not", storageAvailable(st) === true && storageAvailable(null) === false);
  check("no keys are found in an empty store", readMeta(st) === null);
  const k = makeIdentity();
  const saved = await saveKeys({ secret: new Uint8Array(k.secret), agentId: k.agentId, fileName: k.fileName, bundle: k.bundle, password: "a long enough password", created: 1800000000 }, st, 2000);
  check("keys are saved and only the public part is readable without the password", saved === true && readMeta(st)?.agentId === k.agentId && readMeta(st)?.created === 1800000000 && atep.agentId(readMeta(st).bundle) === k.agentId);
  const raw = st.getItem(KEYSTORE_KEY);
  check("the stored keystore does not contain the secret key", !raw.includes(toBase64(k.secret).replace(/=+$/, "")) && !raw.includes("secret"));
  const back = await unlockKeys("a long enough password", st);
  check("the right password returns the same secret and so the same Agent ID", atep.Identity.fromSecret(back).agentId === k.agentId);
  let wrongPw = null;
  try { await unlockKeys("not the password!", st); } catch (e) { wrongPw = e.message; }
  check("a wrong password is refused", wrongPw === "wrong password or damaged vault");
  check("a password change keeps the keys and takes the new password", (await changePassword("a long enough password", "another good password", st, 2000)) === true && atep.Identity.fromSecret(await unlockKeys("another good password", st)).agentId === k.agentId);
  let oldPw = null;
  try { await unlockKeys("a long enough password", st); } catch (e) { oldPw = e.message; }
  check("after a change the old password no longer works", oldPw === "wrong password or damaged vault");
  st.setItem(KEYSTORE_KEY, "{broken");
  check("a damaged keystore reads as no keys and never throws", readMeta(st) === null);
  st.setItem(KEYSTORE_KEY, JSON.stringify({ v: 1, meta: { agentId: "atep:nope" }, vault: {} }));
  check("a keystore with a bad Agent ID reads as no keys", readMeta(st) === null);
  check("erasing removes the keys", eraseKeys(st) === true && readMeta(st) === null);
  {
    const own = { removeItem(k) { delete this[k]; } };
    Object.assign(own, { [KEYSTORE_KEY]: "k", "atep-chat-vault-v1": "v", "atep-chat-wallpaper-v1": "w", "atep-future-setting": "f", other: "keep" });
    check("remove all erases the keys and every atep- entry, nothing else", eraseAll(own) === true && !(KEYSTORE_KEY in own) && !("atep-chat-vault-v1" in own) && !("atep-future-setting" in own) && own.other === "keep");
  }
  const full = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} };
  check("a store that refuses writes is reported, not thrown", (await saveKeys({ secret: new Uint8Array(k.secret), agentId: k.agentId, fileName: k.fileName, password: "a long enough password" }, full, 1000)) === false);

  // display name
  check("a display name is cleaned: control characters and runs of spaces go, 40 characters at most", cleanName("  Ada \n\t Lovelace\u0000  ") === "Ada Lovelace" && cleanName("x".repeat(60)).length === 40 && cleanName(null) === "" && cleanName(42) === "42");
  check("the default display name is atep- and the first 8 characters of the Agent ID", shortAgentId(k.agentId) === `atep-${k.agentId.slice(5, 13)}` && /^atep-[a-z2-7]{8}$/.test(shortAgentId(k.agentId)));
  const stn = mem();
  await saveKeys({ secret: new Uint8Array(k.secret), agentId: k.agentId, fileName: k.fileName, bundle: k.bundle, name: "  Ada ", password: "a long enough password" }, stn, 2000);
  check("the name is saved with the keys and read back without the password", readMeta(stn).name === "Ada");
  check("changing the name needs no password and keeps the keys", setName("Grace Hopper", stn) === "Grace Hopper" && readMeta(stn).name === "Grace Hopper" && atep.Identity.fromSecret(await unlockKeys("a long enough password", stn)).agentId === k.agentId);
  check("an empty name falls back to the short Agent ID", setName("   ", stn) === shortAgentId(k.agentId) && readMeta(stn).name === shortAgentId(k.agentId));
  await changePassword("a long enough password", "second long password", stn, 2000);
  setName("Keeper", stn);
  await changePassword("second long password", "third long password", stn, 2000);
  check("a password change keeps the display name", readMeta(stn).name === "Keeper");
  check("setting a name with no saved keys does nothing", setName("Nobody", mem()) === null);
  check("short passwords are not accepted", passwordStrength("abc").ok === false && /more/.test(passwordStrength("abc").hint));
  check("a well-known password is rated weak", passwordStrength("password123").score === 1);
  check("strength rises with length and variety", passwordStrength("correct horse battery staple").score >= 3 && passwordStrength("Tr0ub4dor&3xK9!q").score >= 3 && passwordStrength("aaaaaaaaaa").score <= 1);
  const rp = randomPassword();
  check("a generated password is 20 symbols in four groups, rated strong, and differs each time", /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/.test(rp) && passwordStrength(rp).score === 4 && randomPassword() !== rp);
  const ic = identicon(k.agentId), ic2 = identicon(k.agentId), other = identicon(makeIdentity().agentId);
  check("the identicon is a 5x5 mirrored pattern, stable for an ID", ic.cells.length === 5 && ic.cells.every((r) => r.length === 5 && r[0] === r[4] && r[1] === r[3]) && JSON.stringify(ic) === JSON.stringify(ic2) && ic.hue >= 0 && ic.hue < 8);
  check("different IDs usually give different identicons", JSON.stringify(ic.cells) !== JSON.stringify(other.cells) || ic.hue !== other.hue);
}

console.log("\nEnvelope Creator (seal a text to yourself, open an envelope)");
import { MAX_TEXT_CHARS, MAX_FILE_BYTES, EXPIRY_CHOICES, STEP_NAMES, envelopeFileName, countChars, textProblem, createEnvelope, openEnvelope, tamperOneByte } from "./shared/envelope.mjs";
{
  const me = makeIdentity().identity;
  const now = Math.floor(Date.now() / 1000);
  const text = "hello \u00e9 \u{1F600} world";
  const made = createEnvelope(me, text, { expiry: "1h", now });
  check("a text is signed and sealed to yourself, and the result is checked before it is handed back", made.ok === true && made.bytes.length === made.facts.envelopeBytes && made.facts.signedBytes < made.facts.envelopeBytes && made.facts.signer === me.agentId);
  check("the file is named atep-envelope-<8 of the Agent ID>-<UTC date and time>.atep, with no colon", made.fileName === `atep-envelope-${me.agentId.slice(5, 13)}-${made.fileName.slice(23, 38)}.atep` && /^atep-envelope-[a-z2-7]{8}-\d{8}-\d{6}\.atep$/.test(made.fileName));
  check("the file name stamp is the UTC time of creation", envelopeFileName(me.agentId, 1800000000) === `atep-envelope-${me.agentId.slice(5, 13)}-20270115-080000.atep`);
  check("the preview is the first 48 bytes of the envelope, which is ciphertext after the COSE_Encrypt header", made.facts.preview.length === 96 && !made.facts.preview.includes(Buffer.from(text).toString("hex")));
  const seen = new Set();
  const opened = openEnvelope(me, made.bytes, { seen, now });
  check("the envelope opens with your key: text, signer, sealed, content type and times come back", opened.ok === true && opened.text === text && opened.signer === me.agentId && opened.fromYou === true && opened.sealed === true && opened.contentType === "text/plain" && opened.expiresAt === now + 3600);
  const again = openEnvelope(me, made.bytes, { seen, now });
  check("opening the same file again is refused as a replay, step 6 nonce_replayed", again.ok === false && again.step === 6 && again.error === "nonce_replayed" && again.stepName === STEP_NAMES[6]);
  check("without the seen set, the same file opens again (the replay memory is the page's, not the file's)", openEnvelope(me, made.bytes, { now }).ok === true);
  const stranger = makeIdentity().identity;
  const other = openEnvelope(stranger, made.bytes, { now });
  check("someone else's key cannot open it: step 2 not_addressed_to_recipient", other.ok === false && other.step === 2 && other.error === "not_addressed_to_recipient");
  const late = openEnvelope(me, made.bytes, { now: now + 7200 });
  check("after the expiry it is refused at step 5, expired", late.ok === false && late.step === 5 && late.error === "expired");
  const forever = createEnvelope(me, "no expiry", { expiry: "never", now });
  check("an envelope with no expiry has no expires-at and still opens years later", forever.ok && forever.facts.expiresAt === null && openEnvelope(me, forever.bytes, { now: now + 10 * 365 * 86400 }).ok === true);
  check("the expiry choices are 10 seconds, 1 minute, 5 minutes, 1 hour, 1 day and never", EXPIRY_CHOICES.map((c) => c.id).join() === "10s,1m,5m,1h,1d,never" && EXPIRY_CHOICES[0].secs === 10 && EXPIRY_CHOICES[4].secs === 86400);
  const ten = createEnvelope(me, "ten seconds", { expiry: "10s", now });
  check("a 10 second envelope opens at 9 seconds and is refused at step 5 (expired) at 10", ten.ok && openEnvelope(me, ten.bytes, { now: now + 9 }).ok === true && openEnvelope(me, ten.bytes, { now: now + 10 }).step === 5);
  const minute = createEnvelope(me, "one minute", { expiry: "1m", now });
  check("a 1 minute envelope opens inside the minute and is refused at step 5 (expired) after it", minute.ok && minute.facts.expiresAt === now + 60 && openEnvelope(me, minute.bytes, { now: now + 30 }).ok === true && openEnvelope(me, minute.bytes, { now: now + 61 }).error === "expired");
  const t = tamperOneByte(ten.bytes);
  const refused = openEnvelope(me, t.bytes, { now: now + 1 });
  check("Tamper 1 byte changes exactly one byte of a copy, which is refused at step 2, and leaves the original alone", t.bytes.length === ten.bytes.length && t.bytes.filter((b, i) => b !== ten.bytes[i]).length === 1 && refused.ok === false && refused.step === 2 && openEnvelope(me, ten.bytes, { now: now + 1 }).ok === true);
  check("an unknown expiry choice is refused", createEnvelope(me, "x", { expiry: "forever-and-a-day" }).ok === false);
  check("the text limit is 1,000 characters counted as people count them: an emoji is one", MAX_TEXT_CHARS === 1000 && countChars("a\u{1F600}b") === 3 && textProblem("\u{1F600}".repeat(1000)) === null && /1,001/.test(textProblem("x".repeat(1001))));
  check("an empty or blank text is refused, and nothing is created for it", /Type some text/.test(textProblem("")) && /Type some text/.test(textProblem("   \n ")) && createEnvelope(me, "   ").ok === false);
  const big = createEnvelope(me, "\u{1F600}".repeat(1000), { now });
  check("a full 1,000 characters of four-byte text fits in an envelope well below the file limit", big.ok && big.bytes.length < MAX_FILE_BYTES && openEnvelope(me, big.bytes, { now }).text === "\u{1F600}".repeat(1000));
  // Trying to break it: every answer is a clean value, never a throw, and a changed envelope never opens as the original.
  let thrown = 0, openedChanged = 0, malformed = 0, total = 0;
  for (let i = 0; i < made.bytes.length; i += 41) {
    for (const mask of [0x01, 0x80]) {
      const bad = new Uint8Array(made.bytes); bad[i] ^= mask; total++;
      try {
        const r = openEnvelope(me, bad, { now });
        if (r.ok) openedChanged++;
        else if (!(r.local || (Number.isInteger(r.step) && r.step >= 1 && r.step <= 10 && typeof r.error === "string" && r.error.length))) malformed++;
      } catch { thrown++; }
    }
  }
  check(`flipping bits across the whole envelope (${total} tries): never a throw, always a step and an error code`, thrown === 0 && malformed === 0);
  check("flipping bits across the envelope never opens it as if nothing happened", openedChanged === 0, `${openedChanged} changed envelopes still opened`);
  let cutThrown = 0, cutOpened = 0;
  for (let n = 0; n < made.bytes.length; n += 53) { try { if (openEnvelope(me, made.bytes.subarray(0, n), { now }).ok) cutOpened++; } catch { cutThrown++; } }
  check("cutting the file short at many lengths: never a throw, never opens", cutThrown === 0 && cutOpened === 0);
  let junkThrown = 0, junkOpened = 0;
  for (let k = 0; k < 40; k++) { try { if (openEnvelope(me, crypto.getRandomValues(new Uint8Array(1 + k * 97)), { now }).ok) junkOpened++; } catch { junkThrown++; } }
  check("random bytes of many lengths: never a throw, never opens", junkThrown === 0 && junkOpened === 0);
  check("an empty file and a file over 64 KB are turned away before the core sees them", /empty/.test(openEnvelope(me, new Uint8Array(0)).local) && /65,536/.test(openEnvelope(me, new Uint8Array(MAX_FILE_BYTES + 1)).local));
  const signedOnly = me.sign(new TextEncoder().encode("bare"), { contentType: "text/plain", issuedAt: now, expiresAt: now + 60, nonce: crypto.getRandomValues(new Uint8Array(16)) });
  const bare = openEnvelope(me, signedOnly, { now });
  check("a signed message with no envelope around it is refused: data must be sealed (step 1)", bare.ok === false && bare.step === 1);
  const binary = me.sign(Uint8Array.from([0xff, 0xfe, 0x00, 0x80]), { contentType: "application/octet-stream", issuedAt: now, expiresAt: now + 60, nonce: crypto.getRandomValues(new Uint8Array(16)) });
  const binOpen = openEnvelope(me, atep.encrypt(binary, me.publicBundle), { now });
  check("a payload that is not UTF-8 text opens but is not shown as text", binOpen.ok === true && binOpen.text === null && binOpen.payloadBytes === 4);
  const html = createEnvelope(me, "<img src=x onerror=alert(1)> <script>alert(2)</script>", { now });
  check("text that looks like markup comes back as the same characters (the page shows it as plain text only)", openEnvelope(me, html.bytes, { now }).text === "<img src=x onerror=alert(1)> <script>alert(2)</script>");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
