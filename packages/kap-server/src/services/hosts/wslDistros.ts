import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { HostConnectFailure } from './sshKapBridge';

const execFileAsync = promisify(execFile);

const WSL_PREFIX = /^wsl:\/\//i;
const VALID_WSL_DISTRO = /^[A-Za-z0-9._-]+$/;
const VALID_WSL_USER = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/;
const WSL_LIST_TIMEOUT_MS = 8_000;

export interface WslHostTarget {
  readonly distro: string;
  readonly user?: string;
}

export interface WslDistroInfo {
  readonly name: string;
  readonly state: string;
  readonly version: number;
  readonly isDefault: boolean;
}

export interface WslDistrosResult {
  readonly available: boolean;
  readonly distros: readonly WslDistroInfo[];
  readonly error?: string;
}

export function isWslHostTarget(host: string): boolean {
  return WSL_PREFIX.test(host.trim());
}

export function parseWslHostTarget(host: string): WslHostTarget | null {
  const trimmed = host.trim();
  if (!WSL_PREFIX.test(trimmed)) return null;
  const remainder = trimmed.replace(WSL_PREFIX, '').replace(/\/+$/, '');
  if (remainder.length === 0) return null;

  let user: string | undefined;
  let distro = remainder;
  const atIndex = remainder.indexOf('@');
  if (atIndex >= 0) {
    user = remainder.slice(0, atIndex);
    distro = remainder.slice(atIndex + 1);
    if (!VALID_WSL_USER.test(user)) return null;
  }

  if (!VALID_WSL_DISTRO.test(distro)) return null;
  return user === undefined ? { distro } : { distro, user };
}

export function formatWslHostTarget(distro: string, user?: string): string {
  return user && user.trim().length > 0 ? `wsl://${user.trim()}@${distro}` : `wsl://${distro}`;
}

export function decodeWslOutputBuffer(buf: Buffer): string {
  if (buf.length === 0) return '';
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le');
  }
  let nulCount = 0;
  const sampleLen = Math.min(buf.length, 256);
  for (let i = 1; i < sampleLen; i += 2) {
    if (buf[i] === 0) nulCount += 1;
  }
  if (sampleLen >= 4 && nulCount >= Math.floor(sampleLen / 4)) {
    return buf.toString('utf16le');
  }
  return buf.toString('utf8');
}

export function parseWslListVerbose(raw: string): WslDistroInfo[] {
  const cleaned = raw.replace(/\uFEFF/g, '').replace(/\0/g, '');
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line) => line.trim().length > 0);

  const distros: WslDistroInfo[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();
    if (i === 0 && /^name\s+/i.test(trimmed)) continue;

    const isDefault = trimmed.startsWith('*');
    const body = isDefault ? trimmed.slice(1).trim() : trimmed;
    const match = /^(.+?)\s{2,}(\S+)\s{2,}(\d+)\s*$/.exec(body) ?? /^(\S+)\s+(\S+)\s+(\d+)$/.exec(body);
    if (!match) continue;

    const name = match[1]!.trim();
    const state = match[2]!.trim();
    const version = Number.parseInt(match[3]!, 10);
    if (!VALID_WSL_DISTRO.test(name) || !Number.isFinite(version)) continue;

    if (name === 'docker-desktop-data') continue;

    distros.push({ name, state, version, isDefault });
  }
  return distros;
}

export interface ListWslDistrosOptions {
  readonly platform?: NodeJS.Platform;
  readonly wslProgram?: string;
}

export async function listWslDistros(options: ListWslDistrosOptions = {}): Promise<WslDistrosResult> {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') {
    return { available: false, distros: [] };
  }
  const wslProgram = options.wslProgram ?? 'wsl.exe';
  try {
    const { stdout } = await execFileAsync(wslProgram, ['--list', '--verbose'], {
      encoding: 'buffer',
      timeout: WSL_LIST_TIMEOUT_MS,
      windowsHide: true,
    });
    const decoded = decodeWslOutputBuffer(stdout as unknown as Buffer);
    return {
      available: true,
      distros: parseWslListVerbose(decoded),
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stdout?: Buffer; stderr?: Buffer };
    if (err.code === 'ENOENT') {
      return { available: false, distros: [] };
    }
    const stderr = Buffer.isBuffer(err.stderr) ? decodeWslOutputBuffer(err.stderr).trim() : '';
    const stdout = Buffer.isBuffer(err.stdout) ? decodeWslOutputBuffer(err.stdout).trim() : '';
    const detail = stderr || stdout || (error instanceof Error ? error.message : String(error));
    if (/has no installed distributions|没有已安装的分发|not installed/i.test(detail)) {
      return { available: true, distros: [] };
    }
    return {
      available: false,
      distros: [],
      error: detail,
    };
  }
}

function shQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function wslKimiShellCommand(remoteBin: string | undefined, subcommand: string): string {
  if (remoteBin !== undefined && remoteBin.trim().length > 0) {
    const bin = remoteBin.startsWith('~/')
      ? `"$HOME"/${shQuote(remoteBin.slice(2))}`
      : shQuote(remoteBin);
    return `${bin} --version; ${bin} ${subcommand}`;
  }
  return [
    'KIMI_BIN=""',
    'for cand in "$HOME/.kimi-code/bin/kimi" "$(command -v kimi 2>/dev/null)" "$HOME/.local/bin/kimi" "$HOME/.npm-global/bin/kimi" "$HOME/.volta/bin/kimi" "$HOME/.fnm/current/bin/kimi" "$HOME"/.nvm/versions/node/*/bin/kimi; do',
    '  if [ -n "$cand" ] && [ -x "$cand" ]; then KIMI_BIN="$cand"; break; fi',
    'done',
    'if [ -z "$KIMI_BIN" ]; then echo "kimi: command not found in WSL (install via curl -fsSL https://code.kimi.com/install.sh | bash or npm i -g @moonshot-ai/kimi-code)" >&2; exit 127; fi',
    `"$KIMI_BIN" --version; "$KIMI_BIN" ${subcommand}`,
  ].join('\n');
}

export function classifyWslFailure(stderr: string, exitCode: number | null): HostConnectFailure {
  if (/There is no distribution with the supplied name|没有具有所提供名称的分发|WSL_E_DISTRO_NOT_FOUND/i.test(stderr)) {
    return 'host_not_found';
  }
  if (/timed out/i.test(stderr)) return 'connect_timeout';
  if (exitCode === 126 || exitCode === 127 || /kimi: command not found/i.test(stderr)) {
    return 'executor_not_found';
  }
  if (/unknown command|unknown option|too many arguments|excess arguments|has been deprecated/i.test(stderr)) {
    return 'executor_outdated';
  }
  if (/WslRegisterDistribution|HCS_E_|0x8007|WSL 2 requires|virtual machine/i.test(stderr)) {
    return 'host_unreachable';
  }
  return 'unknown';
}
