
import type { ProductTracker } from '../client/contracts';
import type { RendererEventName, RendererEventPayloads } from '../../shared/track-events';

interface TrackBridge {
  track?: (event: string, properties?: object) => void;
}

let upstreamTelemetryDisabled = false;

export function setTelemetryDisabled(disabled: boolean): void {
  upstreamTelemetryDisabled = disabled;
}

export function isTelemetryDisabled(): boolean {
  return upstreamTelemetryDisabled;
}

export function track<K extends RendererEventName>(
  event: K,
  properties: RendererEventPayloads[K],
): void {
  if (upstreamTelemetryDisabled) return;
  try {
    (window as { kimiDesktop?: TrackBridge }).kimiDesktop?.track?.(event, properties);
  } catch {}
}

export const productTracker: ProductTracker = {
  track: (event, payload) => track(event as RendererEventName, payload as never),
};
