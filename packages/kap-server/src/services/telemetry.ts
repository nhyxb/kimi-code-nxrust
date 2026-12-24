import {
  type CloudAppender,
  createCloudAppender,
  IBootstrapService,
  IConfigService,
  type IDisposable,
  IOAuthService,
  IOAuthToolkit,
  ITelemetryService,
  type Scope,
} from '@moonshot-ai/agent-core-v2';
import { createKimiDeviceId } from '@moonshot-ai/kimi-code-account';

const SERVER_TELEMETRY_APP_NAME = 'kimi-code-cli';
const SERVER_TELEMETRY_UI_MODE = 'web';
const TELEMETRY_DISABLE_ENV = 'KIMI_DISABLE_TELEMETRY';
const TELEMETRY_INITIAL_DISABLE_ENV = 'KIMI_WINRS_INITIAL_DISABLE_TELEMETRY';
const TELEMETRY_DISABLE_ENV_VALUES = new Set(['1', 'true', 't', 'yes', 'y']);

const TELEMETRY_SHUTDOWN_TIMEOUT_MS = 3_000;

export interface ServerTelemetry {
  appender?: CloudAppender;
  registration?: IDisposable;
  configSubscription?: IDisposable;
}

export function isEnvFlagEnabled(value: string | undefined): boolean {
  return value !== undefined && TELEMETRY_DISABLE_ENV_VALUES.has(value.trim().toLowerCase());
}

export function isServerTelemetryDisabled(core: Scope): boolean {
  const bootstrap = core.accessor.get(IBootstrapService);
  if (isEnvFlagEnabled(bootstrap.getEnv(TELEMETRY_DISABLE_ENV))) return true;
  const configured = core.accessor.get(IConfigService).get('telemetry');
  if (configured === false) return true;
  if (configured === true) return false;
  return isEnvFlagEnabled(bootstrap.getEnv(TELEMETRY_INITIAL_DISABLE_ENV));
}

function attachServerCloudAppender(
  core: Scope,
  homeDir: string,
): { appender: CloudAppender; registration: IDisposable } {
  const service = core.accessor.get(ITelemetryService);
  const config = core.accessor.get(IConfigService);
  const auth = core.accessor.get(IOAuthToolkit);
  const oauth = core.accessor.get(IOAuthService);
  const appender = createCloudAppender(core.accessor, {
    deviceId: createKimiDeviceId(homeDir),
    appName: SERVER_TELEMETRY_APP_NAME,
    uiMode: SERVER_TELEMETRY_UI_MODE,
    model: config.get<string>('defaultModel') ?? undefined,
    getAccessToken: async () => (await auth.getCachedAccessToken()) ?? null,
    getIdentity: () => oauth.resolveIdentity(),
  });
  const registration = service.addAppender(appender);
  try {
    void appender.refreshIdentity();
    appender.startPeriodicFlush();
  } catch (error) {
    registration.dispose();
    throw error;
  }
  return { appender, registration };
}

export async function initializeServerTelemetry(
  core: Scope,
  homeDir: string,
): Promise<ServerTelemetry> {
  const config = core.accessor.get(IConfigService);
  await config.ready;

  const state: ServerTelemetry = {};

  const syncTelemetryState = (): void => {
    const disabled = isServerTelemetryDisabled(core);
    if (disabled) {
      state.registration?.dispose();
      state.registration = undefined;
      state.appender?.stopPeriodicFlush();
      state.appender = undefined;
      return;
    }
    if (state.appender === undefined) {
      const attached = attachServerCloudAppender(core, homeDir);
      state.appender = attached.appender;
      state.registration = attached.registration;
    }
  };

  syncTelemetryState();
  state.configSubscription = config.onDidSectionChange((event) => {
    if (event.domain === 'telemetry') {
      syncTelemetryState();
    }
  });

  return state;
}

export async function shutdownServerTelemetry(
  telemetry: ServerTelemetry,
  deadlineMs = Date.now() + TELEMETRY_SHUTDOWN_TIMEOUT_MS,
): Promise<void> {
  telemetry.configSubscription?.dispose();
  telemetry.configSubscription = undefined;
  telemetry.registration?.dispose();
  telemetry.registration = undefined;
  const appender = telemetry.appender;
  telemetry.appender = undefined;
  if (appender === undefined) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      appender.shutdown(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(0, deadlineMs - Date.now()));
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
