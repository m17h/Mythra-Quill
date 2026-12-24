# Packaging resources

Windows NSIS targets x64 and arm64. macOS DMG/ZIP target Apple silicon (arm64) only; Intel Macs are
not supported. The Mythra Quill logo lives in
`icon.svg` (master artwork). `npm run icon` renders it to the 1024px `icon.png`, which
electron-builder converts to the Windows .ico and macOS .icns, and to the 256px `window-icon.png`
used as the window/taskbar icon in development.

The macOS main/helper entitlements permit JIT, unsigned executable memory and
library loading needed by Electron and the Claude CLI's spawned runtime. App
Sandbox is deliberately not enabled. SDK executables/resources are unpacked from
ASAR. Hardened runtime does not replace code signing: a macOS signing identity,
notarization credentials and signed child binaries must be verified on macOS
before distribution. No signing credentials are stored here.

## Thesaurus data

`src/renderer/src/thesaurus/wordnet.txt.gz` is built from WordNet 3.1 and committed; it only needs rebuilding if
`thesaurus/build.mjs` changes. Run `npm pack wordnet-db@3.1.14` in a folder outside the repo, unpack it, then
`node build/thesaurus/build.mjs <its dict folder>`.

## Releasing and updates

The app updates itself with electron-updater from this repo's GitHub releases (`publish` in
`electron-builder.yml`). Each release needs, besides the installers, `latest.yml` (Windows) and
`latest-mac.yml` plus the arm64 `.zip` and `.zip.blockmap` (macOS; the updater installs the zip).
Artifact names have no spaces so the manifests match the names GitHub serves. Mythra Work installs
from the same release (the `.exe` and the `.dmg`).

Build Windows on Windows: `npx electron-builder --win --publish never`. Build macOS on the Mac:
`npx electron-builder --mac --publish never`, with `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and
`APPLE_TEAM_ID` set so electron-builder notarizes the app. Over SSH, unlock the login keychain first
(`security unlock-keychain`), or codesign fails with errSecInternalComponent. Then upload the files
with `gh release create`.

Verified electron-vite output: main `out/main/index.js`, preload
`out/preload/index.mjs`, renderer `out/renderer/index.html`.
