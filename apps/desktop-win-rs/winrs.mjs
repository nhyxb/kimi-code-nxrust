import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const upstreamDesktopDir = resolve(appRoot, '../desktop');
const tauriDir = resolve(appRoot, 'src-tauri');

function runCommand(cmd, args, opts = {}) {
  return new Promise((resolvePromise, reject) => {
    const child =
      process.platform === 'win32' && (cmd.endsWith('.cmd') || cmd.endsWith('.bat'))
        ? spawn('cmd.exe', ['/d', '/s', '/c', cmd, ...args], {
            stdio: 'inherit',
            ...opts,
          })
        : spawn(cmd, args, { stdio: 'inherit', ...opts });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${cmd} exited with code ${String(code)}`));
    });
  });
}

function binIn(dir, name) {
  return resolve(dir, 'node_modules/.bin', process.platform === 'win32' ? `${name}.cmd` : name);
}

function resolveCargoBinary() {
  const userCargo = join(homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
  return existsSync(userCargo) ? userCargo : 'cargo';
}

function cargoEnv() {
  const sep = process.platform === 'win32' ? ';' : ':';
  return {
    ...process.env,
    PATH: `${join(homedir(), '.cargo', 'bin')}${sep}${process.env['PATH'] ?? ''}`,
  };
}

function cargoArgsWithMirror(extra) {
  const args = [];
  if (process.env['KIMI_WINRS_USE_RSPROXY'] === '1') {
    args.push(
      '--config',
      'registries.crates-io.protocol="sparse"',
      '--config',
      'source.crates-io.replace-with="rsproxy-sparse"',
      '--config',
      'source.rsproxy-sparse.registry="sparse+https://rsproxy.cn/index/"',
    );
  }
  return [...args, ...extra];
}

async function buildSidecar() {
  await runCommand(
    binIn(upstreamDesktopDir, 'tsdown'),
    ['--config', resolve(appRoot, 'tsdown.sidecar.config.ts')],
    { cwd: upstreamDesktopDir },
  );
}

async function buildRenderer() {
  await runCommand(process.execPath, [resolve(appRoot, 'tools/vite-runner.mjs'), 'build'], {
    cwd: upstreamDesktopDir,
  });
}

async function devRenderer() {
  await runCommand(process.execPath, [resolve(appRoot, 'tools/vite-runner.mjs'), 'dev'], {
    cwd: upstreamDesktopDir,
  });
}

async function runCargo(extra) {
  await runCommand(resolveCargoBinary(), cargoArgsWithMirror(extra), {
    cwd: tauriDir,
    env: cargoEnv(),
  });
}

async function runTests() {
  await runCommand(
    binIn(repoRoot, 'vitest'),
    ['run', '--config', resolve(appRoot, 'tools/vitest-winrs.mjs')],
    { cwd: repoRoot },
  );
}

async function runTypecheck() {
  await runCommand(
    binIn(upstreamDesktopDir, 'tsc'),
    ['--noEmit', '-p', resolve(appRoot, 'tsconfig.json')],
    { cwd: upstreamDesktopDir },
  );
}

async function runSyncCheck() {
  await runCommand(process.execPath, [resolve(appRoot, 'tools/upstream-sync-check.mjs')], {
    cwd: repoRoot,
  });
}

async function runDev() {
  await buildSidecar();
  const viteChild = spawn(process.execPath, [resolve(appRoot, 'tools/vite-runner.mjs'), 'dev'], {
    cwd: upstreamDesktopDir,
    stdio: 'inherit',
  });

  const rustChild = spawn(
    resolveCargoBinary(),
    cargoArgsWithMirror(['run', '--no-default-features']),
    {
      cwd: tauriDir,
      stdio: 'inherit',
      env: {
        ...cargoEnv(),
        KIMI_WINRS_DEV_URL: 'http://127.0.0.1:5178/',
      },
    },
  );

  let closing = false;
  const shutdown = (code) => {
    if (closing) return;
    closing = true;
    viteChild.kill('SIGTERM');
    rustChild.kill('SIGTERM');
    process.exit(code);
  };

  rustChild.on('exit', (code) => shutdown(code ?? 0));
  viteChild.on('exit', (code) => {
    if (!closing) shutdown(code ?? 1);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => shutdown(0));
  }
}

const command = process.argv[2] ?? 'help';
const extraArgs = process.argv.slice(3);

switch (command) {
  case 'dev':
    await runDev();
    break;
  case 'dev:renderer':
    await devRenderer();
    break;
  case 'build:sidecar':
    await buildSidecar();
    break;
  case 'build:renderer':
    await buildRenderer();
    break;
  case 'build':
    await buildSidecar();
    await buildRenderer();
    break;
  case 'build:rust':
    await runCargo(['build', ...extraArgs]);
    break;
  case 'build:rust:release':
    await runCargo(['build', '--release', ...extraArgs]);
    break;
  case 'package':
    await buildSidecar();
    await buildRenderer();
    await runCargo(['build', '--release']);
    await runCommand(process.execPath, [resolve(appRoot, 'tools/package-release.mjs')], {
      cwd: repoRoot,
    });
    break;
  case 'package:bundle':
    await runCommand(
      process.execPath,
      [resolve(appRoot, 'tools/package-release.mjs'), ...extraArgs],
      { cwd: repoRoot },
    );
    break;
  case 'test':
    await runTests();
    break;
  case 'test:rust':
    await runCargo(['test', '--lib', ...extraArgs]);
    break;
  case 'typecheck':
    await runTypecheck();
    break;
  case 'clippy':
    await runCargo(['clippy', '--all-targets', '--', '-D', 'warnings']);
    break;
  case 'sync:check':
    await runSyncCheck();
    break;
  case 'check:all':
    await runSyncCheck();
    await runTypecheck();
    await runTests();
    await runCargo(['test', '--lib']);
    await runCargo(['clippy', '--all-targets', '--', '-D', 'warnings']);
    break;
  default:
    process.stdout.write(
      [
        'Usage: node apps/desktop-win-rs/winrs.mjs <command>',
        'Commands:',
        '  dev | dev:renderer | build | build:sidecar | build:renderer',
        '  build:rust | build:rust:release | package | package:bundle',
        '  typecheck | clippy | test | test:rust | sync:check | check:all',
      ].join('\n') + '\n',
    );
}
