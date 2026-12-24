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
4. **Check the app's About page in Mythra Work**, once the version and release notes are settled. Compare `mythra-quill/about.json` in
   `C:\Users\puzzl\.t3\projects\mythra-about` (public repo `m17h/Mythra-About`) with what this
   release changes: features, platforms, requirements, and UI the screenshots show. If it needs
   changes, update it as [the notes below](#mythra-works-about-page) describe, with `"appliesFrom": "<version>"` if the page
   must wait for this release; run `npm run about -- check C:\Users\puzzl\.t3\projects\mythra-about`
   from `C:\Users\puzzl\.t3\projects\mythra-work`, then commit and push Mythra-About's `main`. If
   nothing needs to change, say so in the release report.
5. Publish one GitHub release `v<version>` (published + latest, not a draft or prerelease) with
   **every** asset: the Windows `.exe`, `.exe.blockmap`, `latest.yml`, the arm64 `.dmg`, the arm64
   `.zip` + `.zip.blockmap`, and `latest-mac.yml`. Keep electron-builder's file names (no spaces).
   The in-app updater reads `latest.yml` / `latest-mac.yml`; Mythra Work reads the same release to
   install and update the app. A missing file breaks one of them.
6. Check that `https://github.com/m17h/Mythra-Quill/releases/latest/download/latest.yml` and
   `latest-mac.yml` serve the new version, then clean up build output and the Mac build folders.

Release notes: what changed, downloads per platform, and the SmartScreen note (the Windows
installer is not code-signed).

## Mythra Work's About page

Mythra Work shows an "About Mythra Quill" page for this app (right-click it in Work). The page isn't in this
repo: it's the `mythra-quill/` folder (an `about.json` plus WebP screenshots) in the public repo
[`m17h/Mythra-About`](https://github.com/m17h/Mythra-About), locally
`C:\Users\puzzl\.t3\projects\mythra-about`. Every app's page lives there because some app repos are
private and Work reads the pages without signing in. Format and limits: that repo's README.

- **Check it** after a release that adds, removes or renames features, changes platforms or
  requirements, or changes UI that the screenshots show.
- **Update it:** edit `mythra-quill/about.json` (a changed screenshot gets a new file name; delete the old
  file), then from Mythra Work's repo (`C:\Users\puzzl\.t3\projects\mythra-work`) run
  `npm run about -- check C:\Users\puzzl\.t3\projects\mythra-about`, commit, and push Mythra-About's
  `main`. That push is the publish step; do it when Morgan asked for the change. Work picks it up at
  its next update check, and GitHub can take about five minutes to serve the new file.
- A page that describes a version that isn't out yet gets `"appliesFrom": "<version>"`; Work keeps
  the old page until that version is installed or is the latest release.
- It never needs a release of Mythra Work or of Mythra Quill.
- Screenshots are real UI with demo data only: no real names, paths, usernames or keys.
