import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { delimiter, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { IEnvironmentService } from '@moonshot-ai/agent-core-v2/app/environment/environment';
import {
  createServerLogger,
  loadOrCreateServerToken,
  serverTokenPath,
  startServer,
} from '@moonshot-ai/kap-server';
import { installGlobalProxyDispatcher, resolveKimiHome } from '@moonshot-ai/kimi-code-sdk';
import {
  DESKTOP_CLIENT_KIND,
  DESKTOP_DISPLAY_NAME,
  DESKTOP_MSH_PLATFORM,
  DESKTOP_PRODUCT_NAME,
  DESKTOP_REPLY_RENDERING,
} from '../../desktop/src/shared/identity';

declare const __KIMI_CORE_VERSION__: string | undefined;

function timingSafeMatch(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function createSidecarAuthTokenService(homeDir: string, launchSecret: string) {
  const tokenPath = serverTokenPath(homeDir);
  void loadOrCreateServerToken(homeDir).catch(() => {});
  let cache: { token: string; mtimeMs: number; ino: number } | undefined;

  const currentToken = (): string | undefined => {
    let st: ReturnType<typeof statSync>;
    try {
      st = statSync(tokenPath);
    } catch {
      cache = undefined;
      return undefined;
    }
    if (cache !== undefined && st.mtimeMs === cache.mtimeMs && st.ino === cache.ino) {
      return cache.token;
    }
    try {
      const token = readFileSync(tokenPath, 'utf8').trim();
      if (token.length > 0) {
        cache = { token, mtimeMs: st.mtimeMs, ino: st.ino };
      }
    } catch {}
    return cache?.token;
  };

  return {
    _serviceBrand: undefined,
    getToken: () => currentToken() ?? launchSecret,
    isValid: (candidate: string) => {
      if (launchSecret.length > 0 && timingSafeMatch(candidate, launchSecret)) {
        return Promise.resolve(true);
      }
      const token = currentToken();
      return Promise.resolve(token !== undefined && timingSafeMatch(candidate, token));
    },
  };
}

function parseCorsOrigins(raw: string | undefined): string[] {
  const defaults = [
    'http://tauri.localhost',
    'https://tauri.localhost',
    'tauri://localhost',
    'app://renderer',
    'http://127.0.0.1:5178',
    'http://localhost:5178',
  ];
  if (!raw) return defaults;
  const extras = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return [...new Set([...defaults, ...extras])];
}

function resolveBundledSkillsDir(): string | undefined {
  const sidecarDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env['KIMI_WINRS_BUNDLED_SKILLS_DIR'],
    resolve(sidecarDir, '..', 'skills'),
    resolve(sidecarDir, '..', '..', 'skills'),
    resolve(sidecarDir, '..', '..', '..', '..', '.agents', 'skills'),
  ];
  return candidates.find(
    (candidate): candidate is string =>
      typeof candidate === 'string' &&
      candidate.trim().length > 0 &&
      existsSync(resolve(candidate, 'winrs-theme-pack', 'SKILL.md')),
  );
}

async function main(): Promise<void> {
  installGlobalProxyDispatcher();
  process.env['KIMI_CODE_REGION_MARKER'] = 'off';

  const homeDir = resolveKimiHome();
  const launchSecret = process.env['KIMI_WINRS_LAUNCH_SECRET'] ?? '';
  const webAssetsDir = process.env['KIMI_WINRS_WEB_ASSETS_DIR'];
  const corsOrigins = parseCorsOrigins(process.env['KIMI_WINRS_CORS_ORIGINS']);
  const serverVersion =
    process.env['KIMI_WINRS_SERVER_VERSION'] ??
    (typeof __KIMI_CORE_VERSION__ === 'string' && __KIMI_CORE_VERSION__.length > 0
      ? __KIMI_CORE_VERSION__
      : '1.8.1-win-rs');

  const env: NodeJS.ProcessEnv = { ...process.env };
  const bundledSkillsDir = resolveBundledSkillsDir();
  if (bundledSkillsDir !== undefined) {
    const configured = env['KIMI_CODE_EXTRA_SKILL_DIRS']?.trim();
    env['KIMI_CODE_EXTRA_SKILL_DIRS'] =
      configured && configured.length > 0
        ? `${bundledSkillsDir}${delimiter}${configured}`
        : bundledSkillsDir;
  }

  const handle = await startServer({
    host: '127.0.0.1',
    port: 0,
    logger: createServerLogger({ level: 'warn' }),
    webAssetsDir: webAssetsDir && webAssetsDir.length > 0 ? webAssetsDir : undefined,
    env,
    serverVersion,
    clientKind: DESKTOP_CLIENT_KIND,
    hostIdentity: {
      productName: DESKTOP_PRODUCT_NAME,
      version: serverVersion,
      platform: DESKTOP_MSH_PLATFORM,
      displayName: DESKTOP_DISPLAY_NAME,
      replyRendering: DESKTOP_REPLY_RENDERING,
    },
    corsOrigins,
    authTokenService: createSidecarAuthTokenService(homeDir, launchSecret),
  });

  const origin = `http://${handle.host}:${handle.port}`;
  process.stdout.write(`KIMI_WINRS_READY:${JSON.stringify({ origin, port: handle.port })}\n`);

  let closing = false;
  const shutdown = async (): Promise<void> => {
    if (closing) return;
    closing = true;
    try {
      await handle.close();
    } catch {}
    try {
      const environments = handle.core.accessor.get(IEnvironmentService);
      handle.core.dispose();
      environments.killTrackedProcessesSync();
    } catch {}
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

main().catch((error: unknown) => {
  process.stderr.write(`[kap-host] startup failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exit(1);
});
