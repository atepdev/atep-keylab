// The version this copy of the Key Lab shows in its footer. Change it with every release (README, "Versions").
export const VERSION = "0.1.0-alpha.1";
export const BUILT = "2026-10-12";
export const FROM = "ATEP repository, demo/ as of the commit recorded in HANDOFF-2026-10-12.md";
const el = document.getElementById("kl-version");
if (el) el.textContent = `${VERSION} (${BUILT})`;
