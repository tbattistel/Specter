# Releasing Specter

Releases are GitHub Releases. Each one has a standalone `specter` binary per platform, `SHA256SUMS`, `install.sh` (macOS, Linux, WSL), `install.ps1` (Windows) and notes listing the commits since the previous tag.

| File                      | Platform                               |
| ------------------------- | -------------------------------------- |
| `specter-linux-x64`       | Linux and WSL on x64 (glibc)           |
| `specter-linux-arm64`     | Linux on arm64 (glibc)                 |
| `specter-darwin-arm64`    | macOS on Apple silicon                 |
| `specter-darwin-x64`      | macOS on Intel                         |
| `specter-windows-x64.exe` | Windows on x64 (and Arm, by emulation) |

## The binary

`npm run build:binary` builds the binary for the machine it runs on, with Node's [single executable application](https://nodejs.org/api/single-executable-applications.html) feature (`scripts/build-binary.mjs`):

1. `vite build` builds the UI into `dist/web`.
2. esbuild bundles the CLI and server (`src/cli/standalone.ts`) into one CommonJS file. The version (`SPECTER_VERSION`, default `package.json`) and commit (`SPECTER_COMMIT`, `GITHUB_SHA` or git) are baked in for `specter --version`.
3. The built UI (`web/…`) and the skills (`skills/…`) are embedded as SEA assets, with `index.json` listing them. At run time `src/embedded.ts` reads them: the server serves the UI from memory and `install-skills` writes the skills from there.
4. The blob is injected into a copy of the running Node binary with postject. On macOS the signature is removed first and an ad-hoc one added afterwards.

**Intel Macs are the exception.** Node doesn't support single executables on macOS x64: the injected binary is refused by dyld at launch ("unsupported thread-local, larger than 4GB"), and Node's own docs list macOS as arm64 only. So `specter-darwin-x64` is built with `bun build --compile` (Bun 1.4.5 in the workflow) from the same source: the build writes an entry that puts the assets, base64 encoded, in `globalThis.__SPECTER_ASSETS__` and then loads the CLI, and `src/embedded.ts` reads from there instead of node:sea. `SPECTER_BUILD_WITH=bun` builds this way on any platform; it passes the same smoke and install tests on Linux.

The binary embeds the Node that built it, so the release workflow uses Node 24. It is a little over 100 MB. The server and ACP agents are started as child processes of the binary itself, the same as with the npm build.

`node scripts/smoke-binary.mjs <binary> [<version>]` checks a binary with no Node on its PATH: `--version`, `validate` on both example plans, starting the server and fetching the UI and a script, running one task through the mock ACP agent, `install-skills`, and `stop`. `SPECTER_E2E_BINARY=<binary> npm run test:e2e` runs the end-to-end tests against it.

## The install scripts and `specter update`

Both scripts and `specter update` detect the OS and CPU, download the matching binary and `SHA256SUMS` from `releases/latest/download` (or `releases/download/<version>` when a version is given), refuse a binary whose checksum doesn't match, and replace the installed binary in place. Then they run `specter install-skills` if Claude Code, Cursor or Codex is installed.

- `install.sh` installs to `~/.local/bin` and adds it to the shell profile if it isn't on the PATH. Settings: a version argument or `SPECTER_VERSION`, `SPECTER_INSTALL_DIR`, `SPECTER_NO_MODIFY_PATH=1`, `SPECTER_NO_SKILLS=1`. It refuses musl systems such as Alpine, since the binaries need glibc, and picks the Apple silicon binary under Rosetta.
- `install.ps1` installs to `%LOCALAPPDATA%\Programs\specter` and adds that to the user PATH. Settings: `SPECTER_VERSION`, `SPECTER_INSTALL_DIR`, `SPECTER_NO_MODIFY_PATH=1`, `SPECTER_NO_SKILLS=1`. Under `irm | iex` a failure is reported without closing the window. It works in Windows PowerShell 5.1 and PowerShell 7.
- `specter update [<version>]` only works in the standalone binary. On Windows it renames the running `specter.exe` aside to `specter.exe.old` (removed by the next update) because a running program can't be overwritten.
- `SPECTER_DOWNLOAD_URL` points all three at another folder of release files; the tests use it with a local HTTP server.

## The release workflow

`.github/workflows/release.yml`:

1. **checks:** the whole CI workflow (lint, format, typecheck, build, unit and end-to-end tests on Linux, macOS and Windows). Linux and Windows run Node 22 and 24; macOS runs Node 24 only, because GitHub's Mac runners are scarce. For the same reason, pull requests skip macOS: it runs on every push to `main` and in the release workflow.
2. **build:** each binary on its own runner (`ubuntu-latest`, `ubuntu-24.04-arm`, `macos-latest`, `macos-15-intel`, `windows-latest`), plus an older build (`0.0.1-test`) to test upgrades from. Each binary is smoke tested and then runs the end-to-end tests.
3. **assemble:** collects the binaries, adds both install scripts and writes `SHA256SUMS`.
4. **install-test:** on each of the five runners, serves the release files locally and runs `scripts/test-install.sh` (or `scripts/test-install.ps1` on Windows): the one-line install with no Node on PATH, a bad checksum refused by the script and by `specter update`, and an upgrade from the older build by re-running the script and by `specter update`.
5. **publish:** only for a pushed `v*` tag. Creates the release with the files from step 3 and notes from `scripts/release-notes.mjs`. A tag with a hyphen, like `v0.1.0-rc.1`, is published as a pre-release, which the `releases/latest` links skip.

Running the workflow by hand (Actions > Release > Run workflow), or a pull request that changes the release files, does a dry run: steps 2 to 4, with the files kept as workflow artifacts and nothing published.

## Cutting a release

1. Make sure `main` is green, and set `version` in `package.json` if it changes.
2. Tag and push: `git tag v0.1.0-rc.1 && git push origin v0.1.0-rc.1`. The tag is the version the binaries report.
3. Watch the Release workflow. Publishing is the last step, so a failure anywhere publishes nothing; fix it, delete the tag and push it again.

If a job is cancelled with "The job was not acquired by Runner of type hosted", GitHub never found a runner for it and nothing is wrong with the code. Re-run the failed jobs (**Re-run failed jobs** on the run's page, or `gh run rerun <run-id> --failed`) instead of pushing the tag again.

## Code signing

The binaries aren't code signed or notarized yet. The install scripts aren't affected: files downloaded by `curl` and `Invoke-WebRequest` aren't quarantined. A binary downloaded by hand in a browser gets a macOS Gatekeeper warning (`xattr -d com.apple.quarantine <file>` clears it) and a Windows SmartScreen warning (**More info**, then **Run anyway**).
