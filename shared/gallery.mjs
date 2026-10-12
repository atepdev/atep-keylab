// The Key Lab page (/demo/): the banner shows whether this browser holds the visitor's keys (a saved keystore, written
// by the Key Lab on this same page). Only the public part of the keystore is read here, never the secret. With no keys
// the Key Lab is open and its button is hidden; once keys exist the Key Lab is hidden and its button shows and hides it.
// The Key Lab code loads on first use (it brings the WebAssembly core). Below it, once keys exist, sits the Envelope Creator.

import { readMeta, storageAvailable, identicon, shortAgentId, KEYSTORE_KEY } from "./keystore.mjs";

const $ = (id) => document.getElementById(id);
const banner = $("banner");
const goBtn = $("banner-go");
const lab = $("keylab");
const envelope = $("envelope");
let loaded = false;
let envLoaded = false;

/** The Envelope Creator shows once keys are saved; its code loads then (it brings nothing until a button is pressed). */
function syncEnvelope(have) {
  envelope.hidden = !have;
  if (!have || envLoaded) return;
  envLoaded = true;
  import("./envelope-ui.mjs").catch((e) => { envLoaded = false; $("status").textContent = `Could not load the Envelope Creator: ${e.message}`; });
}

function paintIdenticon(el, agentId) {
  const { cells, hue } = identicon(agentId);
  el.className = `demo-ic dh-${hue}`;
  el.replaceChildren(...cells.flat().map((on) => Object.assign(document.createElement("span"), { className: on ? "cell on" : "cell" })));
  el.hidden = false;
}

async function setOpen(open, { scroll = true } = {}) {
  lab.hidden = !open;
  goBtn.setAttribute("aria-expanded", String(open));
  if (!open) return;
  if (!loaded) {
    loaded = true;
    try { await import("./keylab-ui.mjs"); }
    catch (e) { $("status").textContent = `Could not load the Key Lab: ${e.message}`; loaded = false; }
  }
  if (!scroll) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  lab.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
}

const signature = () => { const m = readMeta(); return m ? `${m.agentId}|${m.name}` : ""; };
let lastSignature = "";

function render() {
  const meta = readMeta();
  lastSignature = signature();
  const have = !!meta;
  banner.classList.toggle("has-keys", have);
  // The Key Lab button is only needed once keys exist (the lab is then hidden). With no keys the lab is open and stays open.
  goBtn.hidden = !have;
  syncEnvelope(have);
  if (!have && lab.hidden) setOpen(true, { scroll: false });
  // With keys saved the visitor knows what this page is: drop the logo and intro from view. The page title (an h1 that is
  // always hidden visually, the logo stands for it) stays for screen readers.
  $("demo-logo").hidden = have;
  $("demo-intro").hidden = have;
  // With keys ready the title is the visitor's display name (the short Agent ID when none was chosen).
  $("banner-title").textContent = have ? (meta.name || shortAgentId(meta.agentId)) : "Start here";
  $("banner-desc").textContent = have
    ? "Saved in this browser, encrypted with your password."
    : "Make your ATEP keys.";
  const id = $("banner-id");
  if (have) { id.textContent = `${meta.agentId.slice(0, 13)}...`; id.hidden = false; paintIdenticon($("banner-ic"), meta.agentId); }
  else { id.hidden = true; $("banner-ic").hidden = true; }
  $("banner-warn").hidden = storageAvailable();
}

goBtn.addEventListener("click", () => setOpen(lab.hidden));

/* ---- the two icons in the banner: each floats its own panel, like the Key Lab's info tip. Only one is open at a time. ---- */
/** Wire an icon button to its floating panel: click toggles, an outside click or Escape closes. */
function bindPop(btn, pop) {
  function set(open) {
    pop.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) { // point the arrow at the icon
      const b = btn.getBoundingClientRect(), t = pop.getBoundingClientRect();
      pop.style.setProperty("--arrow-x", `${Math.max(16, Math.min(t.width - 16, b.left + b.width / 2 - t.left))}px`);
    }
  }
  btn.addEventListener("click", () => set(pop.hidden));
  document.addEventListener("click", (e) => { if (!pop.hidden && e.target !== btn && !pop.contains(e.target)) set(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) { set(false); btn.focus(); } });
}
bindPop($("attn-btn"), $("warn-pop"));
bindPop($("keeps-btn"), $("keeps-pop"));

// The Key Lab asks to be tucked away (Quick Start is finished): close it and show the banner.
addEventListener("atep-lab-close", () => {
  render(); // the keys were just saved: make sure the banner and the title show them before the lab closes
  setOpen(false);
  $("banner").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
});
addEventListener("hashchange", () => { if (location.hash === "#keylab") setOpen(true); });

/**
 * Browsers send no event to a page that is already open when its storage is cleared from DevTools or the site settings, so
 * look again now and then (and whenever the tab is shown again): if the saved keys changed, redraw and tell the Key Lab.
 */
function checkStorage() {
  if (signature() === lastSignature) return;
  render();
  dispatchEvent(new Event("atep-keystore-external"));
}
// The keys changed: another tab (a storage event), the Key Lab on this page (atep-keystore), or this page shown again from the
// back/forward cache. Redraw the banner, and tell the Key Lab when the change did not come from it.
addEventListener("storage", (e) => { if (e.key === KEYSTORE_KEY || e.key === null) { render(); dispatchEvent(new Event("atep-keystore-external")); } });
addEventListener("atep-keystore", render);
addEventListener("pageshow", render);
setInterval(() => { if (!document.hidden) checkStorage(); }, 1500);
addEventListener("focus", checkStorage);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkStorage(); });

render();
if (location.hash === "#keylab") setOpen(true); // /demo/keylab/ redirects here
