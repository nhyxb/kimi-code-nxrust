import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const toolsDir = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(toolsDir, '..');
const repoRoot = resolve(appRoot, '../..');
const upstreamDesktopRoot = resolve(appRoot, '../desktop');
const rendererRoot = resolve(upstreamDesktopRoot, 'src/renderer');
const outDir = resolve(appRoot, 'dist/renderer');
const bootstrapEntry = resolve(appRoot, 'theme/bootstrap.ts');

const desktopRequire = createRequire(resolve(upstreamDesktopRoot, 'package.json'));
const viteEntry = desktopRequire.resolve('vite');
const presetEntry = desktopRequire.resolve('@moonshot-ai/vite-preset');
const appUiPkg = desktopRequire.resolve('@moonshot-ai/app-ui/package.json');

const { build, createServer } = await import(pathToFileURL(viteEntry).href);
const { kimiRendererViteConfig } = await import(pathToFileURL(presetEntry).href);

const iconsDir = resolve(dirname(appUiPkg), 'src/icons/kimi');
const upstreamPkg = JSON.parse(readFileSync(resolve(upstreamDesktopRoot, 'package.json'), 'utf-8'));

const VIRTUAL_BOOTSTRAP_ID = 'virtual:nxrust-bootstrap';
const RESOLVED_VIRTUAL_BOOTSTRAP_ID = `\0${VIRTUAL_BOOTSTRAP_ID}`;

function nxrustPrismPlugin() {
  return {
    name: 'nxrust-prism-bootstrap',
    resolveId(id) {
      if (id === VIRTUAL_BOOTSTRAP_ID || id === '/@nxrust-bootstrap') {
        return RESOLVED_VIRTUAL_BOOTSTRAP_ID;
      }
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_BOOTSTRAP_ID) {
        const normalized = bootstrapEntry.replaceAll('\\', '/');
        return `import ${JSON.stringify(normalized)};\n`;
      }
      return null;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html
          .replace('<title>Kimi Code</title>', '<title>Kimi Code · Prism Sonata</title>')
          .replace(
            '<script type="module" src="./main.ts"></script>',
            `<script type="module" src="/@nxrust-bootstrap"></script>\n    <script type="module" src="./main.ts"></script>`,
          );
      },
    },
  };
}

const preset = kimiRendererViteConfig({
  root: rendererRoot,
  iconsDir,
  defines: {
    __KIMI_DEV_PROXY_TARGET__: JSON.stringify(''),
    __KIMI_CLIENT_VERSION__: JSON.stringify(upstreamPkg.version),
    __KIMI_CODE_DESKTOP__: JSON.stringify(true),
  },
});

const config = {
  ...preset,
  configFile: false,
  root: rendererRoot,
  publicDir: resolve(rendererRoot, 'public'),
  plugins: [...(preset.plugins ?? []), nxrustPrismPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5178,
    strictPort: true,
    fs: {
      allow: [repoRoot],
    },
  },
  build: {
    ...preset.build,
    outDir,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(rendererRoot, 'index.html'),
      },
    },
  },
};

const mode = process.argv[2] ?? 'build';
if (mode === 'dev') {
  const server = await createServer(config);
  await server.listen();
  server.printUrls();
} else {
  await build(config);
}
