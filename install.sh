#!/bin/sh
# Install or upgrade Specter on macOS, Linux or WSL:
#
#   curl -fsSL https://github.com/tbattistel/Specter/releases/latest/download/install.sh | sh
#
# A version can be given as an argument (or SPECTER_VERSION), for example a release candidate:
#
#   curl -fsSL https://github.com/tbattistel/Specter/releases/download/v0.1.0-rc.1/install.sh | sh -s -- v0.1.0-rc.1
#
# It downloads the binary for this OS and CPU, checks it against the release's SHA256SUMS,
# puts it in ~/.local/bin (or SPECTER_INSTALL_DIR), adds that folder to your PATH if needed,
# and installs the skills for Claude Code, Cursor and Codex. Running it again upgrades.
#
# Other settings: SPECTER_DOWNLOAD_URL (a folder holding the release files, instead of
# GitHub), SPECTER_NO_MODIFY_PATH=1 (don't touch shell profiles), SPECTER_NO_SKILLS=1.
set -eu

REPO="tbattistel/Specter"

say() { printf '%s\n' "$*"; }
fail() {
  printf 'specter install: %s\n' "$*" >&2
  exit 1
}

version="${1:-${SPECTER_VERSION:-latest}}"
install_dir="${SPECTER_INSTALL_DIR:-$HOME/.local/bin}"

# ---- which binary
os=$(uname -s)
case "$os" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  MINGW* | MSYS* | CYGWIN*) fail "on Windows, use install.ps1 in PowerShell (WSL can use this script)." ;;
  *) fail "no Specter binary is published for $os." ;;
esac
arch=$(uname -m)
case "$arch" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "no Specter binary is published for $os on $arch." ;;
esac
# A shell running under Rosetta reports x86_64 on Apple silicon; use the native binary.
if [ "$os" = darwin ] && [ "$arch" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
  arch=arm64
fi
if [ "$os" = linux ] && ldd --version 2>&1 | grep -qi musl; then
  fail "the Linux binaries need glibc; musl systems such as Alpine aren't supported yet."
fi
asset="specter-$os-$arch"

# ---- where from
if [ -n "${SPECTER_DOWNLOAD_URL:-}" ]; then
  base="${SPECTER_DOWNLOAD_URL%/}"
elif [ "$version" = latest ]; then
  base="https://github.com/$REPO/releases/latest/download"
else
  case "$version" in v*) ;; *) version="v$version" ;; esac
  base="https://github.com/$REPO/releases/download/$version"
fi

download() { # url file
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 3 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    fail "curl or wget is needed to download Specter."
  fi
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | cut -d ' ' -f 1
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | sed 's/^.*= *//'
  else
    fail "sha256sum, shasum or openssl is needed to check the download."
  fi
}

tmp=$(mktemp -d 2>/dev/null || mktemp -d -t specter)
trap 'rm -rf "$tmp"' EXIT INT TERM

say "Downloading $asset from $base"
download "$base/SHA256SUMS" "$tmp/SHA256SUMS" || fail "couldn't download $base/SHA256SUMS"
download "$base/$asset" "$tmp/$asset" || fail "couldn't download $base/$asset"

# ---- check it
expected=$(awk -v name="$asset" '$2 == name || $2 == "*" name { print tolower($1) }' "$tmp/SHA256SUMS" | head -n 1)
[ -n "$expected" ] || fail "SHA256SUMS has no entry for $asset."
actual=$(sha256_of "$tmp/$asset" | tr 'A-F' 'a-f')
if [ "$actual" != "$expected" ]; then
  fail "checksum mismatch for $asset (expected $expected, got $actual). Nothing was installed."
fi
say "Checksum OK"

# ---- install it
mkdir -p "$install_dir"
target="$install_dir/specter"
previous=""
if [ -x "$target" ]; then
  previous=$("$target" --version 2>/dev/null || true)
fi
chmod 755 "$tmp/$asset"
# Copy next to the target, then rename over it, so a running copy is never half written.
cp "$tmp/$asset" "$install_dir/.specter.new"
mv -f "$install_dir/.specter.new" "$target"
current=$("$target" --version) || fail "the installed binary didn't run: $target"
if [ -n "$previous" ] && [ "$previous" != "$current" ]; then
  say "Upgraded $previous to $current in $target"
else
  say "Installed $current in $target"
fi

# ---- PATH
on_path=no
case ":$PATH:" in *":$install_dir:"*) on_path=yes ;; esac
if [ "$on_path" = no ] && [ "${SPECTER_NO_MODIFY_PATH:-}" != 1 ]; then
  case "${SHELL:-}" in
    */zsh) profile="$HOME/.zshrc" ;;
    */bash) if [ "$os" = darwin ]; then profile="$HOME/.bash_profile"; else profile="$HOME/.bashrc"; fi ;;
    */fish) profile="" ;;
    *) profile="$HOME/.profile" ;;
  esac
  if [ -z "$profile" ]; then
    mkdir -p "$HOME/.config/fish/conf.d"
    profile="$HOME/.config/fish/conf.d/specter.fish"
    line="fish_add_path \"$install_dir\""
  else
    line="export PATH=\"$install_dir:\$PATH\""
  fi
  if grep -qsF "$line" "$profile"; then
    say "$profile already adds $install_dir to your PATH. Open a new terminal to use specter."
  else
    printf '\n# Added by the Specter installer\n%s\n' "$line" >>"$profile"
    say "Added $install_dir to your PATH in $profile. Open a new terminal, or run: $line"
  fi
fi

# ---- skills
if [ "${SPECTER_NO_SKILLS:-}" != 1 ]; then
  if [ -d "$HOME/.claude" ] || [ -d "$HOME/.cursor" ] || [ -d "$HOME/.codex" ]; then
    say "Installing the skills"
    PATH="$install_dir:$PATH" "$target" install-skills || say "note: installing the skills failed; run \"specter install-skills\" later."
  else
    say "No Claude Code, Cursor or Codex found. Run \"specter install-skills\" after installing one."
  fi
fi

say "Done. Run \"specter --help\" to get started."
