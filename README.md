# ATEP Key Lab and Envelope Creator (standalone)

Two browser tools that run the real ATEP reference core (Rust compiled to WebAssembly) on your device. Nothing is sent anywhere.

- **Key Lab:** makes a hybrid post-quantum identity (Ed25519 with ML-DSA-65 for signing, X25519 with ML-KEM-768 for encryption), keeps it encrypted in this browser under a password, and lets you download your secret key (`atep-<agent id>.key`) and public key (`atep-<agent id>.pub`). Test keys only.
- **Envelope Creator** (shown once keys are saved): signs a short text (up to 1,000 characters) with your key and seals it to your own key as one `.atep` file with an expiry (10 seconds to never), and opens an envelope file (up to 64 KB), showing the text as plain text or the exact verification step and error code of a refusal. One file at a time; a file opened twice on one page is refused as a replay. Made to be tested and broken.

ATEP is an experimental alpha and has not been independently audited. `.atep` is the file name these tools use; nothing is registered.

This folder is the Key Lab that used to live in the ATEP repository as `demo/` and at https://atep.dev/demo/. It was made standalone on 2026-10-12 from commit `ca2fbf2` of the ATEP repository. See `HANDOFF-2026-10-12.md` for the plan.

## Run

```
node serve.mjs            # then open http://127.0.0.1:8088/   (optional port argument)
node selftest.mjs         # headless self-test, no browser, 70 checks, exit code 1 on failure
```

Node 18 or later, no install, no build, no network after load. The page must be served over http (browsers refuse to load WebAssembly from `file://`); `serve.mjs` does that. A browser test that drives the real page is in `tools/browser-test.mjs` (its header says how to run it).

## One-file build

```
cd tools/build && npm install && cd ../..   # esbuild, a build tool only
node tools/build-single.mjs                  # writes dist/atep-keylab-<version>.html, dist/releases.json, dist/SHA256SUMS
```

The file holds the CSS, scripts, images and the WebAssembly (about 1.1 MB). `tools/browser-test.mjs` passes against it both over http and from `file://` (headless Chromium only; Firefox and Safari not run). Note that a downloaded HTML file can be edited by anyone who has it: compare its SHA-256 with the published one.

## Versions

`shared/version.mjs` holds the version, used for the file name of the build. Change it with every release and record what changed here.

| Version | Date | What |
| --- | --- | --- |
| 0.1.0-alpha.7 | 2026-12-22 | The embedded ATEP core is rebuilt from the Draft 10 code (`vendor/atep-core` was the 6 October build): the ATEP-R claims are under `/claims/R/`, with the generic profile interface and ATEP-N. No change to the page. The 70 self-test checks pass. |
| 0.1.0-alpha.6 | 2026-12-10 | The introduction under the logo is now the subtitle "KeyLab". |
| 0.1.0-alpha.5 | 2026-12-10 | A "Tamper 1 byte" check box on the Open side: one byte of the copy being opened is changed, to show a refusal. The file is not changed. The notices under the Envelope Creator and the page footer (with the version) were removed (owner); the version is in the file name, and the "!" button still says experimental alpha, not audited. |
| 0.1.0-alpha.4 | 2026-12-10 | A 10 second expiry choice, to show a refusal quickly. |
| 0.1.0-alpha.3 | 2026-10-12 | Status chips that wrap on a phone are rounded rectangles with tighter lines, not tall pills. |
| 0.1.0-alpha.2 | 2026-10-12 | The page no longer says the browser will offer to save the password (a page opened as a file usually gets no prompt); it tells the visitor to save it themselves. |
| 0.1.0-alpha.1 | 2026-10-12 | First release candidate: the one-file build, trimmed `style.css`, dialog field styling, no links to atep.dev. Not signed; check the SHA-256. |
| 0.1.0-dev | 2026-10-12 | (local builds) Made standalone from the ATEP repository. Same code as the site's Key Lab page. Adds the one-file build (`tools/build-single.mjs`) and a trimmed `style.css` (35 KB to 26 KB; the first screen is pixel-identical at 390, 768 and 1280 px). |

## Layout

- `index.html`, `style.css`, `assets/`: the page (the site's stylesheet, trimmed to the rules this page uses).
- `shared/keylab.mjs`, `keylab-ui.mjs`: the Key Lab. `keystore.mjs`, `vault.mjs`: the encrypted saved keys. `envelope.mjs` (logic, no DOM), `envelope-ui.mjs`: the Envelope Creator. `gallery.mjs`: the page script (banner, shows the Envelope Creator). `version.mjs`: the version.
- `vendor/atep-core/`: a copy of the built `@atep/core` package with its third-party notices, as it was in the repository on that date.
- `selftest.mjs`, `serve.mjs`, `tools/browser-test.mjs`, `LICENSE` (Apache-2.0).

## Decisions (2026-10-12, owner)

- Downloads live as GitHub Releases (HTML file, `SHA256SUMS`, `releases.json`), with the hash also to be shown on the ATEP site. The owner publishes; nothing is published from a session.
- The file is not signed; the SHA-256 is the minimum. A signature over `SHA256SUMS` can come later without changing the file.
- Versions are named `0.1.0-alpha.N` (first release `0.1.0-alpha.1`); `0.1.0-dev` stays for local builds.
- No further import options: "Use my secret key file" already loads a `.key` made elsewhere.
