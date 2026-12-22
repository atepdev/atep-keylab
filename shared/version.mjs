// The version of this copy of the Key Lab (used by the build for the file name; the page no longer shows it). Change it with every release (README, "Versions").
export const VERSION = "0.1.0-alpha.7";
export const BUILT = "2026-12-22";
export const FROM = "ATEP Draft 10 core (@atep/core 0.1.0-alpha.6 source, rebuilt 2026-12-22); page code from the 0.1.0-alpha.6 Key Lab";
const el = document.getElementById("kl-version");
if (el) el.textContent = `${VERSION} (${BUILT})`;
