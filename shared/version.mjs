// The version of this copy of the Key Lab (used by the build for the file name; the page no longer shows it). Change it with every release (README, "Versions").
export const VERSION = "0.1.0-alpha.6";
export const BUILT = "2026-10-12";
export const FROM = "ATEP repository, demo/ as of the commit recorded in HANDOFF-2026-10-12.md";
const el = document.getElementById("kl-version");
if (el) el.textContent = `${VERSION} (${BUILT})`;
