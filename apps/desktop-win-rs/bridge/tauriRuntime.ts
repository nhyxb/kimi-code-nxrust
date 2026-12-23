export interface TauriEvent<T = unknown> {
  event: string;
  id: number;
  payload: T;
}

export type UnlistenFn = () => void;

export interface TauriRuntime {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  listen: <T = unknown>(event: string, handler: (event: TauriEvent<T>) => void) => Promise<UnlistenFn>;
}

interface GlobalWithTauri {
  __TAURI__?: {
    core?: {
      invoke?: TauriRuntime['invoke'];
    };
    event?: {
      listen?: TauriRuntime['listen'];
    };
  };
}

let customRuntime: TauriRuntime | null = null;

export function setTauriRuntimeForTest(runtime: TauriRuntime | null): void {
  customRuntime = runtime;
}

export function resolveTauriRuntime(): TauriRuntime | null {
  if (customRuntime !== null) return customRuntime;
  const host = (globalThis as GlobalWithTauri).__TAURI__;
  const invoke = host?.core?.invoke;
  const listen = host?.event?.listen;
  if (typeof invoke === 'function' && typeof listen === 'function') {
    return { invoke, listen };
  }
  return null;
}

export async function invokeTauri<T>(
  cmd: string,
  args: Record<string, unknown> | undefined,
  fallback: T,
): Promise<T> {
  const runtime = resolveTauriRuntime();
  if (runtime === null) return fallback;
  try {
    return await runtime.invoke<T>(cmd, args);
  } catch {
    return fallback;
  }
}

export function invokeTauriFireAndForget(cmd: string, args?: Record<string, unknown>): void {
  const runtime = resolveTauriRuntime();
  if (runtime === null) return;
  void runtime.invoke(cmd, args).catch(() => {});
}

export function listenTauriEvent<T>(eventName: string, handler: (payload: T) => void): () => void {
  const runtime = resolveTauriRuntime();
  if (runtime === null) return () => {};
  let disposed = false;
  let unlisten: UnlistenFn | null = null;
  void runtime
    .listen<T>(eventName, (event) => {
      if (!disposed) handler(event.payload);
    })
    .then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    if (unlisten !== null) {
      unlisten();
      unlisten = null;
    }
  };
}
