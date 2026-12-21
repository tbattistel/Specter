import { createHash } from 'node:crypto';
import { chmod, readFile, rename, rm, writeFile } from 'node:fs/promises';

/** Where releases are published. */
export const RELEASE_REPO = 'tbattistel/Specter';

/**
 * The release asset for a platform, matching what the release workflow builds and the
 * install scripts download: specter-<linux|darwin|windows>-<x64|arm64>[.exe].
 */
export function assetName(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string {
  const os =
    platform === 'linux'
      ? 'linux'
      : platform === 'darwin'
        ? 'darwin'
        : platform === 'win32'
          ? 'windows'
          : undefined;
  if (!os) throw new Error(`no Specter binary is published for ${platform}`);
  if (arch !== 'x64' && arch !== 'arm64')
    throw new Error(`no Specter binary is published for ${platform} on ${arch}`);
  // Windows on Arm runs the x64 binary under emulation.
  return os === 'windows' ? 'specter-windows-x64.exe' : `specter-${os}-${arch}`;
}

/**
 * The folder URL holding a release's assets: the latest release by default, or the given
 * version. SPECTER_DOWNLOAD_URL replaces it (a mirror, or a local folder in tests).
 */
export function releaseBaseUrl(version?: string, env: NodeJS.ProcessEnv = process.env): string {
  const override = env.SPECTER_DOWNLOAD_URL?.replace(/\/+$/, '');
  if (override) return override;
  const base = `https://github.com/${RELEASE_REPO}/releases`;
  if (!version || version === 'latest') return `${base}/latest/download`;
  return `${base}/download/${version.startsWith('v') ? version : `v${version}`}`;
}

/** Parse a SHA256SUMS file ("<hex>  <name>" per line) into name → lower-case hash. */
export function parseSums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(\S+)\s*$/.exec(line);
    if (m) sums.set(m[2]!, m[1]!.toLowerCase());
  }
  return sums;
}

export function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export interface UpdateOptions {
  /** The executable to replace. */
  exePath: string;
  /** A release version like 0.2.0 or v0.2.0; the latest release by default. */
  version?: string;
  /** Overrides releaseBaseUrl(version). */
  baseUrl?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  fetch?: typeof fetch;
}

export interface UpdateResult {
  /** "unchanged" when the release's binary is the one already installed. */
  status: 'updated' | 'unchanged';
  asset: string;
  url: string;
  sha256: string;
}

async function download(f: typeof fetch, url: string): Promise<Uint8Array> {
  const res = await f(url, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok) throw new Error(`download failed: ${url} answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Download the release binary for this platform, check it against the release's
 * SHA256SUMS, and swap it in for `exePath`. A checksum mismatch changes nothing.
 */
export async function updateBinary(opts: UpdateOptions): Promise<UpdateResult> {
  const f = opts.fetch ?? fetch;
  const asset = assetName(opts.platform, opts.arch);
  const base = (opts.baseUrl ?? releaseBaseUrl(opts.version)).replace(/\/+$/, '');
  const url = `${base}/${asset}`;
  const windows = (opts.platform ?? process.platform) === 'win32';
  const old = `${opts.exePath}.old`;
  // Left behind by an earlier update on Windows, where a running program can't be deleted.
  await rm(old, { force: true }).catch(() => undefined);

  const sums = parseSums(new TextDecoder().decode(await download(f, `${base}/SHA256SUMS`)));
  const expected = sums.get(asset);
  if (!expected) throw new Error(`SHA256SUMS at ${base} has no entry for ${asset}`);
  const binary = await download(f, url);
  const actual = sha256(binary);
  if (actual !== expected)
    throw new Error(
      `checksum mismatch for ${asset}: expected ${expected}, got ${actual}. Nothing was changed.`,
    );

  const current = await readFile(opts.exePath).catch(() => undefined);
  if (current && sha256(current) === actual)
    return { status: 'unchanged', asset, url, sha256: actual };

  const next = `${opts.exePath}.new`;
  await writeFile(next, binary, { mode: 0o755 });
  await chmod(next, 0o755);
  if (windows) {
    // Windows lets a running program be renamed but not overwritten.
    if (current) await rename(opts.exePath, old);
    try {
      await rename(next, opts.exePath);
    } catch (e) {
      if (current) await rename(old, opts.exePath).catch(() => undefined);
      throw e;
    }
  } else {
    await rename(next, opts.exePath);
  }
  return { status: 'updated', asset, url, sha256: actual };
}
