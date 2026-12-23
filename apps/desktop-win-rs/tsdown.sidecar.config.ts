import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsdown';
import { esmEntryAlias } from '../../build/esm-entry-alias.mjs';
import { rawTextPlugin } from '../desktop/scripts/raw-text-plugin.mjs';
import { KIMI_CORE_VERSION } from '../desktop/scripts/kimi-core-version.mjs';

const appRoot = dirname(fileURLToPath(import.meta.url));
const upstreamDesktopAnchor = resolve(appRoot, '../desktop/src/main/app/index.ts');
const nativeExternals = [
  'electron',
  'node-pty',
  'electron-updater',
  'canvas',
  'bufferutil',
  'utf-8-validate',
];

function desktopWorkspaceResolvePlugin() {
  return {
    name: 'nxrust-desktop-resolve',
    async resolveId(source, importer) {
      if (
        importer !== undefined &&
        importer.replaceAll('\\', '/').includes('/apps/desktop-win-rs/') &&
        !source.startsWith('.') &&
        !source.startsWith('/') &&
        !source.startsWith('node:')
      ) {
        return this.resolve(source, upstreamDesktopAnchor, { skipSelf: true });
      }
      return null;
    },
  };
}

export default defineConfig({
  entry: {
    'kap-host': resolve(appRoot, 'sidecar/kap-host.ts'),
  },
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: resolve(appRoot, 'dist/sidecar'),
  clean: true,
  dts: false,
  fixedExtension: true,
  outputOptions: {
    codeSplitting: false,
  },
  plugins: [desktopWorkspaceResolvePlugin(), rawTextPlugin()],
  alias: esmEntryAlias,
  define: {
    __KIMI_CORE_VERSION__: JSON.stringify(KIMI_CORE_VERSION),
  },
  deps: {
    alwaysBundle: [/^@moonshot-ai\//, /^typebox(?:\/|$)/],
    neverBundle: nativeExternals,
    onlyBundle: false,
  },
});
