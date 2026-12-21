# Mythra Quill: notes for agents

Electron desktop word processor with a built-in Claude agent. Architecture: `docs/ARCHITECTURE.md`.

## Releasing ("release the next version", "ship it", "publish an update")

A release always means **both platforms, published to the public repo `m17h/Mythra-Quill`**.
Build and update details are in `build/README.md` ("Releasing and updates"). In short:

1. Bump `version` in `package.json`, commit, `git push origin master:main` (plain push only; never
   `--all` / `--mirror`, the repo has private checkpoint refs).
2. **Windows** on this PC: `npx electron-vite build && npx electron-builder --win --publish never`
   (one NSIS installer for x64 + arm64).
3. **macOS** on Morgan's MacBook over SSH (`ssh macbook-ai`, see the `lan-access` skill): send the
   pushed commit (`git -c core.autocrlf=false archive HEAD`), `npm ci`, unlock the login keychain,
   then `npx electron-vite build && npx electron-builder --mac --publish never` with `APPLE_ID`,
   `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` set so the app is signed and notarized
   (credentials: the `keys` skill; keychain password:
   `~/.t3/projects/mythra-skills/.secrets/mac-login-password` on the PC). Keep credentials in a
   `umask 077` folder on the Mac and delete it afterwards. **Apple Silicon (arm64) only. Never build
   or ship Intel/x64 or universal Mac builds.**
4. Publish one GitHub release `v<version>` (published + latest, not a draft or prerelease) with
   **every** asset: the Windows `.exe`, `.exe.blockmap`, `latest.yml`, the arm64 `.dmg`, the arm64
   `.zip` + `.zip.blockmap`, and `latest-mac.yml`. Keep electron-builder's file names (no spaces).
   The in-app updater reads `latest.yml` / `latest-mac.yml`; Mythra Work reads the same release to
   install and update the app. A missing file breaks one of them.
5. Check that `https://github.com/m17h/Mythra-Quill/releases/latest/download/latest.yml` and
   `latest-mac.yml` serve the new version, then clean up build output and the Mac build folders.

Release notes: what changed, downloads per platform, and the SmartScreen note (the Windows
installer is not code-signed).
