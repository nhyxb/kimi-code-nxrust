import { vi, type Mock } from 'vitest';

import type { TauriEvent, TauriRuntime, UnlistenFn } from '../../bridge/tauriRuntime';

const SETTLE_TICKS = 12;

export interface FakeSubscription {
  readonly event: string;
  readonly handler: (event: TauriEvent<never>) => void;
  readonly unlisten: Mock<UnlistenFn>;
}

export interface FakeTauriRuntime extends TauriRuntime {
  readonly invoke: Mock<TauriRuntime['invoke']>;
  readonly listen: Mock<TauriRuntime['listen']>;
  readonly subscriptions: FakeSubscription[];
  emit(event: string, payload?: unknown): void;
  settle(): Promise<void>;
}

export function createFakeTauriRuntime(): FakeTauriRuntime {
  const subscriptions: FakeSubscription[] = [];
  let nextEventId = 1;

  const invoke = vi.fn<TauriRuntime['invoke']>(async () => undefined as never);
  const listen = vi.fn<TauriRuntime['listen']>((event, handler) => {
    const unlisten = vi.fn<UnlistenFn>();
    subscriptions.push({ event, handler, unlisten });
    return Promise.resolve(unlisten);
  });

  return {
    invoke,
    listen,
    subscriptions,
    emit(event, payload) {
      for (const subscription of subscriptions) {
        if (subscription.event !== event) continue;
        subscription.handler({ event, id: nextEventId, payload } as TauriEvent<never>);
        nextEventId += 1;
      }
    },
    async settle() {
      for (let tick = 0; tick < SETTLE_TICKS; tick += 1) await Promise.resolve();
    },
  };
}

export function subscriptionTo(runtime: FakeTauriRuntime, event: string): FakeSubscription {
  const found = runtime.subscriptions.filter((subscription) => subscription.event === event);
  if (found.length !== 1) {
    throw new Error(`expected exactly one subscription to ${event}, found ${found.length}`);
  }
  return found[0] as FakeSubscription;
}
