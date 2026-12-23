import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'oxc-parser';

const toolsDir = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(toolsDir, '..');
const repoRoot = resolve(appRoot, '../..');

function extractExportedObjectKeys(filePath, constName) {
  const source = readFileSync(filePath, 'utf-8');
  const { program } = parseSync(filePath, source);
  const keys = new Set();
  for (const stmt of program.body) {
    if (stmt.type !== 'ExportNamedDeclaration') continue;
    const decl = stmt.declaration;
    if (decl?.type !== 'VariableDeclaration') continue;
    for (const item of decl.declarations) {
      if (item.id?.type === 'Identifier' && item.id.name === constName) {
        const init = item.init;
        if (init?.type === 'ObjectExpression') {
          for (const prop of init.properties) {
            if (prop.type === 'Property' && prop.key?.type === 'Identifier') {
              keys.add(prop.key.name);
            }
          }
        }
      }
    }
  }
  return keys;
}

function extractReturnedObjectKeys(filePath, fnName) {
  const source = readFileSync(filePath, 'utf-8');
  const { program } = parseSync(filePath, source);
  const keys = new Set();
  for (const stmt of program.body) {
    if (stmt.type !== 'ExportNamedDeclaration') continue;
    const decl = stmt.declaration;
    if (decl?.type !== 'FunctionDeclaration' || decl.id?.name !== fnName) continue;
    for (const bodyStmt of decl.body.body) {
      if (bodyStmt.type === 'ReturnStatement' && bodyStmt.argument?.type === 'ObjectExpression') {
        for (const prop of bodyStmt.argument.properties) {
          if (prop.type === 'Property' && prop.key?.type === 'Identifier') {
            keys.add(prop.key.name);
          }
        }
      }
    }
  }
  return keys;
}

const PAIRS = [
  {
    name: 'windowBridge',
    upstreamFile: resolve(repoRoot, 'apps/desktop/src/main/ipc/bridge/windowBridge.ts'),
    upstreamConst: 'windowBridge',
    winrsFile: resolve(appRoot, 'bridge/windowBridge.ts'),
    winrsFn: 'createWindowBridge',
  },
  {
    name: 'releaseBridge',
    upstreamFile: resolve(repoRoot, 'apps/desktop/src/main/ipc/bridge/releaseBridge.ts'),
    upstreamConst: 'releaseBridge',
    winrsFile: resolve(appRoot, 'bridge/releaseBridge.ts'),
    winrsFn: 'createReleaseBridge',
  },
  {
    name: 'systemBridge',
    upstreamFile: resolve(repoRoot, 'apps/desktop/src/main/ipc/bridge/systemBridge.ts'),
    upstreamConst: 'systemBridge',
    winrsFile: resolve(appRoot, 'bridge/systemBridge.ts'),
    winrsFn: 'createSystemBridge',
  },
  {
    name: 'browserBridge',
    upstreamFile: resolve(repoRoot, 'apps/desktop/src/main/ipc/bridge/browserBridge.ts'),
    upstreamConst: 'browserBridge',
    winrsFile: resolve(appRoot, 'bridge/browserBridge.ts'),
    winrsFn: 'createBrowserBridge',
  },
];

let hasDrift = false;
let totalUpstreamKeys = 0;

for (const pair of PAIRS) {
  const upstream = extractExportedObjectKeys(pair.upstreamFile, pair.upstreamConst);
  const local = extractReturnedObjectKeys(pair.winrsFile, pair.winrsFn);
  totalUpstreamKeys += upstream.size;
  const missing = [...upstream].filter((k) => !local.has(k)).toSorted((a, b) => a.localeCompare(b));
  const extra = [...local].filter((k) => !upstream.has(k)).toSorted((a, b) => a.localeCompare(b));
  if (missing.length > 0 || extra.length > 0) {
    hasDrift = true;
    process.stderr.write(`[sync-check] DRIFT in ${pair.name}:\n`);
    if (missing.length > 0) process.stderr.write(`  missing from win-rs: ${missing.join(', ')}\n`);
    if (extra.length > 0) process.stderr.write(`  extra in win-rs:     ${extra.join(', ')}\n`);
  } else {
    process.stdout.write(`[sync-check] ${pair.name}: OK (${upstream.size}/${upstream.size} methods matched)\n`);
  }
}

const upstreamPkg = JSON.parse(readFileSync(resolve(repoRoot, 'apps/desktop/package.json'), 'utf-8'));
const tauriConf = JSON.parse(readFileSync(resolve(appRoot, 'src-tauri/tauri.conf.json'), 'utf-8'));
if (upstreamPkg.version !== tauriConf.version) {
  process.stderr.write(
    `[sync-check] VERSION NOTICE: upstream desktop is ${upstreamPkg.version}, tauri.conf.json is ${tauriConf.version}\n`,
  );
} else {
  process.stdout.write(`[sync-check] version aligned: ${upstreamPkg.version}\n`);
}

if (hasDrift) {
  process.exit(1);
}
process.stdout.write(`[sync-check] ALL CLEAR (${totalUpstreamKeys} upstream IPC bridge members verified)\n`);
