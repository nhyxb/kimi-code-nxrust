import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';

const toolsDir = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(toolsDir, '..');
const repoRoot = resolve(appRoot, '../..');
const distDir = resolve(appRoot, 'dist');
const cacheDir = resolve(distDir, '.cache', 'node');
const releaseRoot = resolve(distDir, 'release-bundle');

function log(message) {
  process.stdout.write(`[package-release] ${message}\n`);
}

function fail(message) {
  process.stderr.write(`[package-release] ${message}\n`);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function runChecked(command, args, options = {}) {
  const result = run(command, args, options);
  if (result.status !== 0) {
    fail(`${command} failed (exit ${result.status}):\n${result.stderr || result.stdout}`);
  }
  return result;
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

async function downloadFile(url, destination) {
  log(`downloading ${url}`);
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok || response.body === null) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }
  const partial = `${destination}.part`;
  const stream = createWriteStream(partial);
  await finished(Readable.fromWeb(response.body).pipe(stream));
  renameSync(partial, destination);
}

async function ensureNodeArchive(version, mirror) {
  const archiveName = `node-v${version}-win-x64.zip`;
  const archivePath = join(cacheDir, archiveName);
  const nodeExePath = join(cacheDir, `node-v${version}-win-x64`, 'node.exe');
  mkdirSync(dirname(nodeExePath), { recursive: true });

  if (existsSync(nodeExePath) && statSync(nodeExePath).size > 0) {
    log(`reusing cached Node.js v${version} (${nodeExePath})`);
    return { nodeExePath, archivePath, reused: true };
  }

  if (!existsSync(archivePath) || statSync(archivePath).size === 0) {
    const base = mirror.replace(/\/+$/, '');
    const urls = [
      `${base}/v${version}/${archiveName}`,
      `https://npmmirror.com/mirrors/node/v${version}/${archiveName}`,
    ];
    let lastError;
    for (const url of urls) {
      try {
        await downloadFile(url, archivePath);
        lastError = undefined;
        break;
      } catch (error) {
        lastError = error;
        log(`download from ${url} failed: ${error instanceof Error ? error.message : String(error)}`);
        rmSync(`${archivePath}.part`, { force: true });
      }
    }
    if (lastError !== undefined) {
      throw lastError instanceof Error ? lastError : new Error('failed to download Node.js archive');
    }
  } else {
    log(`reusing cached Node.js archive (${archivePath})`);
  }

  const entry = `node-v${version}-win-x64/node.exe`;
  const extractScript = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '$zip=[System.IO.Compression.ZipFile]::OpenRead($env:NODE_ZIP)',
    'try {',
    '  $entry=$zip.Entries | Where-Object { $_.FullName -eq $env:NODE_ENTRY } | Select-Object -First 1',
    '  if ($null -eq $entry) { throw "node.exe entry not found in $env:NODE_ZIP" }',
    '  [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $env:NODE_OUT, $true)',
    '} finally { $zip.Dispose() }',
  ].join('; ');
  const result = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', extractScript], {
    env: {
      ...process.env,
      NODE_ZIP: archivePath,
      NODE_ENTRY: entry,
      NODE_OUT: nodeExePath,
    },
    stdio: 'pipe',
  });
  if (result.status !== 0) {
    fail(`failed to extract node.exe:\n${result.stderr || result.stdout}`);
  }
  if (!existsSync(nodeExePath) || statSync(nodeExePath).size === 0) {
    fail(`node.exe missing after extracting ${archivePath}`);
  }

  const verify = runChecked(nodeExePath, ['--version'], { stdio: 'pipe' }).stdout.trim();
  if (verify !== `v${version}`) {
    fail(`bundled node.exe reported ${verify}, expected v${version}`);
  }
  log(`cached Node.js ${verify} at ${nodeExePath}`);
  return { nodeExePath, archivePath, reused: false };
}

function readBundledNodeVersion() {
  const nvmrc = readFileSync(resolve(repoRoot, '.nvmrc'), 'utf8').trim().replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(nvmrc)) fail(`unexpected .nvmrc content: ${nvmrc}`);
  return nvmrc;
}

function bsdtarExecutable() {
  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
  const candidate = join(systemRoot, 'System32', 'tar.exe');
  return existsSync(candidate) ? candidate : 'tar.exe';
}

function createZip(sourceDir, destinationZip) {
  rmSync(destinationZip, { force: true });
  const result = run(
    bsdtarExecutable(),
    ['-a', '-c', '-f', destinationZip, basename(sourceDir)],
    { cwd: dirname(sourceDir), stdio: 'pipe' },
  );
  if (result.status !== 0) {
    fail(`failed to create zip:\n${result.stderr || result.stdout}`);
  }
}

function listZipEntries(zipPath) {
  const result = run(bsdtarExecutable(), ['-tf', zipPath], { stdio: 'pipe' });
  if (result.status !== 0) fail(`failed to inspect zip:\n${result.stderr || result.stdout}`);
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim().replaceAll('\\', '/').replace(/\/$/, ''))
    .filter((line) => line.length > 0);
}

function buildReadme({ version, nodeVersion, flavor }) {
  return [
    `Kimi Code Desktop (Windows Rust Refactor - Prism Sonata) ${flavor}`,
    '================================================================================',
    '',
    'Quick Start:',
    '1. Extract the whole folder. No standalone Node.js installation is needed:',
    `   Node.js v${nodeVersion} is bundled as node.exe next to kimi-code-win-rs.exe.`,
    '2. Keep these files together:',
    '   - kimi-code-win-rs.exe',
    '   - node.exe',
    '   - sidecar\\kap-host.mjs',
    '   - skills\\winrs-theme-pack\\',
    '3. Windows 10/11 with Microsoft Edge WebView2 Runtime is required (Windows 11 includes it).',
    '4. Double-click kimi-code-win-rs.exe.',
    '5. Press Alt + Shift + T or click the top-right Kimi avatar to open the Prism Sonata Theme Atelier:',
    '   - Movement: Auto / Nocturne (Dark) / Moonlight (Light) / Classic (Upstream)',
    '   - Kimi Companion: Full / Welcome Only / Minimal Emblem',
    '   - Win11 DWM Backdrop: Mica / Mica Alt / Acrylic / Solid',
    '   - Celestial Staff Stage, Prism Refraction, Piano Rhythm & Sonata Audio',
    '6. The bundled winrs-theme-pack skill is auto-discovered by WinRS; use /skill:winrs-theme-pack',
    '   or ask in chat to create, validate or export a theme pack.',
    '',
    `Version: v${version} · Prism Sonata`,
    'Repository: https://github.com/nhyxb/kimi-code-nxrust',
    'Logs: %LOCALAPPDATA%\\KimiCodeWinRs\\logs\\',
    '',
  ].join('\n');
}

async function main() {
  if (process.platform !== 'win32') {
    fail('WinRS release packaging must run on Windows (WebView2 + PowerShell).');
  }
  const packageJson = JSON.parse(readFileSync(resolve(appRoot, 'package.json'), 'utf8'));
  const version = packageJson.version;
  const tag = process.env.KIMI_WINRS_RELEASE_TAG ?? `win-rs-v${version}-prism-sonata`;
  const flavor = tag.replace(/^win-rs-/, '');
  const bundleName = process.env.KIMI_WINRS_BUNDLE_NAME ?? `Kimi-Code-WinRS-${flavor}-win-x64`;

  const exePath = resolve(appRoot, 'src-tauri', 'target', 'release', 'kimi-code-win-rs.exe');
  const sidecarPath = resolve(distDir, 'sidecar', 'kap-host.mjs');
  if (!existsSync(exePath)) {
    fail(`missing release executable: ${exePath}\nRun: node apps/desktop-win-rs/winrs.mjs package`);
  }
  if (!existsSync(sidecarPath)) {
    fail(`missing sidecar bundle: ${sidecarPath}\nRun: node apps/desktop-win-rs/winrs.mjs package`);
  }

  const nodeVersion = readBundledNodeVersion();
  const mirrorBase = process.env.KIMI_WINRS_NODE_MIRROR ?? 'https://nodejs.org/dist';
  const { nodeExePath, reused } = await ensureNodeArchive(nodeVersion, mirrorBase);

  const tagDir = resolve(releaseRoot, tag);
  const bundleDir = resolve(tagDir, bundleName);
  const zipPath = resolve(tagDir, `${bundleName}.zip`);
  rmSync(bundleDir, { recursive: true, force: true });
  mkdirSync(resolve(bundleDir, 'sidecar'), { recursive: true });

  copyFileSync(exePath, resolve(bundleDir, 'kimi-code-win-rs.exe'));
  copyFileSync(nodeExePath, resolve(bundleDir, 'node.exe'));
  copyFileSync(sidecarPath, resolve(bundleDir, 'sidecar', 'kap-host.mjs'));
  const bundledSkillDir = resolve(repoRoot, '.agents', 'skills', 'winrs-theme-pack');
  if (!existsSync(resolve(bundledSkillDir, 'SKILL.md'))) {
    fail(`missing bundled theme-pack skill: ${bundledSkillDir}`);
  }
  cpSync(bundledSkillDir, resolve(bundleDir, 'skills', 'winrs-theme-pack'), {
    recursive: true,
  });
  const readmePath = resolve(bundleDir, 'README.txt');
  const readme = buildReadme({ version, nodeVersion, flavor });
  await import('node:fs/promises').then(({ writeFile }) => writeFile(readmePath, readme, 'utf8'));

  const notesSource = resolve(appRoot, 'RELEASE_NOTES.md');
  if (existsSync(notesSource)) {
    copyFileSync(notesSource, resolve(tagDir, 'RELEASE_NOTES.md'));
  }

  log(`creating ${zipPath}`);
  createZip(bundleDir, zipPath);
  const entries = listZipEntries(zipPath);
  for (const required of [
    `${bundleName}/kimi-code-win-rs.exe`,
    `${bundleName}/node.exe`,
    `${bundleName}/sidecar/kap-host.mjs`,
    `${bundleName}/skills/winrs-theme-pack/SKILL.md`,
    `${bundleName}/skills/winrs-theme-pack/references/validate-pack.mjs`,
    `${bundleName}/README.txt`,
  ]) {
    if (!entries.includes(required)) {
      fail(`release zip is missing ${required}; entries:\n${entries.join('\n')}`);
    }
  }

  const checksum = sha256File(zipPath);
  const sumsLine = `${checksum}  ${bundleName}.zip`;
  await import('node:fs/promises').then(({ writeFile }) =>
    writeFile(resolve(tagDir, 'SHA256SUMS.txt'), `${sumsLine}\n`, 'utf8'),
  );
  await import('node:fs/promises').then(({ writeFile }) =>
    writeFile(resolve(releaseRoot, 'SHA256SUMS.txt'), `${sumsLine}\n`, 'utf8'),
  );

  const notesPath = resolve(tagDir, 'RELEASE_NOTES.md');
  if (existsSync(notesPath)) {
    const body = readFileSync(notesPath, 'utf8');
    await import('node:fs/promises').then(({ writeFile }) =>
      writeFile(
        resolve(tagDir, '.release-payload.json'),
        JSON.stringify({
          tag_name: tag,
          name: `Kimi Code Desktop Win-RS v${version} · Prism Sonata`,
          body,
          draft: false,
          prerelease: false,
          make_latest: 'true',
        }),
        'utf8',
      ),
    );
  }

  const zipSizeMb = (statSync(zipPath).size / (1024 * 1024)).toFixed(2);
  log(`bundled Node.js v${nodeVersion}${reused ? ' (cached)' : ''}`);
  log(`bundle: ${bundleDir}`);
  log(`zip:    ${zipPath} (${zipSizeMb} MB)`);
  log(`sha256: ${checksum}`);
  if (!existsSync(notesSource)) {
    log('note: apps/desktop-win-rs/RELEASE_NOTES.md not found; skipped release notes copy');
  }
}

try {
  await main();
} catch (error) {
  fail(error instanceof Error ? error.stack ?? error.message : String(error));
}
