import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const toolsDir = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(toolsDir, '..');
const repoRoot = resolve(appRoot, '../..');

const WATCHED_CONTRACT_PATHS = [
  'apps/desktop/src/main/ipc/',
  'apps/desktop/src/main/app/protocol.ts',
  'apps/desktop/src/main/server/',
  'apps/desktop/src/shared/',
  'apps/desktop/src/renderer/api/',
  'apps/desktop/src/renderer/core/lib/desktopFlag.ts',
  'apps/desktop/src/renderer/ui/style.css',
  'packages/kap-server/src/',
];

function git(args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function runNode(script, args = []) {
  execFileSync(process.execPath, [script, ...args], { cwd: repoRoot, stdio: 'inherit' });
}

const upstreamRef = process.argv[2] ?? 'upstream/main';
const hasRemoteRef = (() => {
  try {
    git(['rev-parse', '--verify', upstreamRef]);
    return true;
  } catch {
    return false;
  }
})();

if (hasRemoteRef) {
  const changed = git(['diff', '--name-only', `HEAD...${upstreamRef}`])
    .split(/\r?\n/)
    .filter((line) => line.length > 0);
  const contractHits = changed.filter((file) =>
    WATCHED_CONTRACT_PATHS.some((prefix) => file.startsWith(prefix)),
  );
  process.stdout.write(`[upstream-sync] comparing HEAD against ${upstreamRef}: ${changed.length} changed file(s)\n`);
  if (contractHits.length === 0) {
    process.stdout.write('[upstream-sync] no watched desktop/theme contract files changed upstream\n');
  } else {
    process.stdout.write('[upstream-sync] watched contract files touched upstream:\n');
    for (const hit of contractHits) {
      process.stdout.write(`  - ${hit}\n`);
    }
  }
} else {
  process.stdout.write(
    `[upstream-sync] ref '${upstreamRef}' not found locally; running local contract & hygiene checks only\n`,
  );
}

const upstreamModified = git(['diff', '--name-only', 'HEAD'])
  .split(/\r?\n/)
  .filter((line) => line.length > 0 && !line.startsWith('apps/desktop-win-rs/'));

if (upstreamModified.length > 0) {
  process.stderr.write('[upstream-sync] WARNING: upstream files modified outside apps/desktop-win-rs/:\n');
  for (const file of upstreamModified) {
    process.stderr.write(`  - ${file}\n`);
  }
} else {
  process.stdout.write('[upstream-sync] isolation check: OK (0 modified upstream files)\n');
}

runNode(resolve(toolsDir, 'upstream-sync-check.mjs'));
