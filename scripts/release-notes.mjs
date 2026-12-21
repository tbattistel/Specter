// Release notes for a tag: how to install it, and the commits since the previous v* tag.
// Usage: node scripts/release-notes.mjs <tag>   (needs the full git history and tags)
import { execFileSync } from 'node:child_process';

const tag = process.argv[2];
if (!tag) throw new Error('usage: node scripts/release-notes.mjs <tag>');
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

let previous = '';
try {
  previous = git('describe', '--tags', '--abbrev=0', '--match', 'v*', `${tag}^`);
} catch {
  // the first release
}
const range = previous ? `${previous}..${tag}` : tag;
const commits = git('log', '--no-merges', '--pretty=format:- %s (%h)', range);
const prerelease = tag.includes('-');
const base = 'https://github.com/tbattistel/Specter/releases';
const from = prerelease ? `${base}/download/${tag}` : `${base}/latest/download`;
const arg = prerelease ? ` -s -- ${tag}` : '';
const psVersion = prerelease ? `$env:SPECTER_VERSION = '${tag}'; ` : '';

console.log(`## Install

macOS, Linux and WSL:

\`\`\`sh
curl -fsSL ${from}/install.sh | sh${arg}
\`\`\`

Windows (PowerShell):

\`\`\`powershell
${psVersion}irm ${from}/install.ps1 | iex
\`\`\`

Already installed? Run \`specter update${prerelease ? ` ${tag}` : ''}\`.

Or download the binary for your platform below and check it against \`SHA256SUMS\`. The binaries aren't code signed yet. The install scripts aren't affected, but a binary downloaded in a browser gets a Gatekeeper warning on macOS (run \`xattr -d com.apple.quarantine <file>\`) and a SmartScreen warning on Windows (choose **More info**, then **Run anyway**).

## Changes${previous ? ` since ${previous}` : ''}

${commits || '- No changes.'}`);
