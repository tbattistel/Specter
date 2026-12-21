#!/usr/bin/env bash
# Tests install.sh and `specter update` against release folders served over HTTP, the way
# the release workflow does before publishing. Runs with no Node on PATH and a fresh HOME.
#
# Usage: scripts/test-install.sh <release url> <older release url> <expected version>
#   <release url>        folder with the binaries, SHA256SUMS and install.sh
#   <older release url>  the same for an older build, to test upgrades
set -euo pipefail

rel="${1:?release url}"
old="${2:?older release url}"
want="${3:?expected version}"
want="${want#v}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
home="$work/home"
mkdir -p "$home/.claude"
bin="$home/.local/bin/specter"

# A PATH with no Node on it.
nonode=""
IFS=: read -r -a dirs <<<"$PATH"
for d in "${dirs[@]}"; do
  [ -n "$d" ] && [ ! -e "$d/node" ] && nonode="${nonode:+$nonode:}$d"
done

pass() { echo "ok   $*"; }
fail() {
  echo "FAIL $*"
  exit 1
}
version_of() { "$bin" --version --json | sed -E 's/.*"version":"([^"]+)".*/\1/'; }

# The one-line install, with the script fetched from the release like a user would.
install_from() { # base url
  curl -fsSL "$rel/install.sh" | env -i HOME="$home" PATH="$nonode" SHELL=/bin/bash \
    SPECTER_DOWNLOAD_URL="$1" sh
}
specter() {
  env -i HOME="$home" PATH="$nonode" SPECTER_DOWNLOAD_URL="$rel" "$bin" "$@"
}

# A copy of the release whose SHA256SUMS doesn't match the binaries.
bad="$work/bad"
mkdir -p "$bad"
case "$(uname -m)" in x86_64 | amd64) cpu=x64 ;; *) cpu=arm64 ;; esac
asset="specter-$(uname -s | tr 'A-Z' 'a-z')-$cpu"
curl -fsSL -o "$bad/$asset" "$rel/$asset"
echo "$(printf '0%.0s' $(seq 64))  $asset" >"$bad/SHA256SUMS"
(cd "$bad" && python3 -m http.server 8799 --bind 127.0.0.1 >/dev/null 2>&1) &
server=$!
trap 'kill $server 2>/dev/null; rm -rf "$work"' EXIT
sleep 2
badurl="http://127.0.0.1:8799"

if install_from "$badurl"; then fail "install.sh accepted a bad checksum"; fi
[ ! -e "$bin" ] || fail "install.sh left a binary after a bad checksum"
pass "install.sh refuses a bad checksum"

install_from "$old" || fail "installing the older build"
older=$(version_of)
[ "$older" != "$want" ] || fail "the older build reports $want too"
pass "install.sh installs $older"

install_from "$rel" || fail "re-running install.sh"
[ "$(version_of)" = "$want" ] || fail "re-running install.sh left $(version_of)"
pass "re-running install.sh upgrades $older to $want in place"

[ -f "$home/.claude/skills/make-plan/SKILL.md" ] || fail "the skills weren't installed"
pass "the skills are installed for Claude Code"
profile=.bashrc
[ "$(uname -s)" = Darwin ] && profile=.bash_profile
[ "$(grep -c 'Added by the Specter installer' "$home/$profile")" = 1 ] || fail "$profile PATH line"
pass "the PATH line is added to $profile once"

install_from "$old" >/dev/null
specter update || fail "specter update"
[ "$(version_of)" = "$want" ] || fail "specter update left $(version_of)"
pass "specter update upgrades $older to $want in place"

specter update --json | grep -q '"status":"unchanged"' || fail "a second update changed something"
pass "specter update again finds nothing newer"

if env -i HOME="$home" PATH="$nonode" SPECTER_DOWNLOAD_URL="$badurl" "$bin" update; then
  fail "specter update accepted a bad checksum"
fi
[ "$(version_of)" = "$want" ] || fail "a refused update changed the binary"
pass "specter update refuses a bad checksum"

echo "Install tests passed."
