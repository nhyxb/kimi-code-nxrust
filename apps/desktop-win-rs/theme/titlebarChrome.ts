import type { PrismDesktopExtension, PrismThemeConfig } from '../bridge/prismBridge';
import type { SonataAudioEngine } from './sonataAudio';
import type { ThemePackAssetOverrides } from './themePackRuntime';
import avatarUrl from './assets/kimi-girl-avatar.png';
import badgeUrl from './assets/prism-k-badge.png';

const PIANO_KEYS = [
  { idx: 0, black: false, note: 'C5' },
  { idx: 1, black: true, note: 'D5' },
  { idx: 2, black: false, note: 'E5' },
  { idx: 3, black: true, note: 'G5' },
  { idx: 4, black: false, note: 'A5' },
  { idx: 5, black: true, note: 'B5' },
  { idx: 6, black: false, note: 'D6' },
] as const;

export const ACTIVE_RUN_SELECTOR =
  '.composer-card .stop, .composer-card .send.is-starting, .working-indicator:not(.idle), .think.streaming, .turn-fold.streaming';

const TITLEBAR_NON_DRAG_SELECTOR =
  'button, a, input, select, textarea, [role="button"], .custom-titlebar-brand, .custom-menubar, .custom-sidebar-toggle, .custom-history-nav, .custom-update, .prism-win-chrome';

const DRAG_THRESHOLD_PX = 4;
export const STREAMING_HOLD_MS = 1800;
export const STREAMING_LEAVE_MS = 650;

export function hasActiveRunInDocument(doc: Document): boolean {
  return doc.querySelector(ACTIVE_RUN_SELECTOR) !== null;
}

export class TitlebarChromeController {
  private container: HTMLDivElement | null = null;
  private rhythmBar: HTMLDivElement | null = null;
  private triggerIcon: HTMLImageElement | null = null;
  private maxBtn: HTMLButtonElement | null = null;
  private streamingHoldTimer: number | null = null;
  private streamingLeaveTimer: number | null = null;
  private streamingActive = false;
  private runningPinned = false;
  private onStreamingEndCallback: (() => void) | null = null;
  private dragBound = false;
  private mouseDownHandler: ((ev: MouseEvent) => void) | null = null;
  private cancelPendingDrag: (() => void) | null = null;
  private readonly prism: PrismDesktopExtension;
  private readonly audio: SonataAudioEngine;
  private readonly onToggleAtelier: () => void;
  private assetOverrides: ThemePackAssetOverrides = {};
  private lastConfig: PrismThemeConfig | null = null;

  constructor(
    prism: PrismDesktopExtension,
    audio: SonataAudioEngine,
    onToggleAtelier: () => void,
  ) {
    this.prism = prism;
    this.audio = audio;
    this.onToggleAtelier = onToggleAtelier;
  }

  mount(parent: HTMLElement): void {
    if (this.container !== null) return;

    const chrome = document.createElement('div');
    chrome.className = 'prism-win-chrome';
    chrome.innerHTML = `
      <div class="prism-piano-rhythm" role="group" aria-label="Sonata Rhythm Keys">
        ${PIANO_KEYS.map(
          (k) =>
            `<button type="button" class="prism-piano-key ${k.black ? 'is-black' : 'is-white'}" data-key="${k.idx}" title="Prism Sonata · ${k.note}"></button>`,
        ).join('')}
      </div>
      <button type="button" class="prism-atelier-trigger" title="Prism Sonata 主题工坊 (Alt+Shift+T)" aria-label="Prism Sonata Atelier">
        <img class="prism-atelier-trigger-icon" src="${avatarUrl}" alt="" />
        <span class="prism-atelier-trigger-dot"></span>
      </button>
      <div class="prism-win-controls" role="group" aria-label="Window Controls">
        <button type="button" class="prism-win-btn" data-win-action="minimize" aria-label="Minimize">
          <svg viewBox="0 0 12 12" width="11" height="11"><path d="M2 6h8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
        </button>
        <button type="button" class="prism-win-btn prism-win-btn-max" data-win-action="toggle-maximize" aria-label="Maximize">
          <svg viewBox="0 0 12 12" width="11" height="11"><rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.15"/></svg>
        </button>
        <button type="button" class="prism-win-btn prism-win-btn-close" data-win-action="close" aria-label="Close">
          <svg viewBox="0 0 12 12" width="11" height="11"><path d="M2.5 2.5l7 7m0-7l-7 7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg>
        </button>
      </div>
    `;

    parent.appendChild(chrome);
    this.container = chrome;
    this.rhythmBar = chrome.querySelector('.prism-piano-rhythm');
    this.triggerIcon = chrome.querySelector('.prism-atelier-trigger-icon');
    this.maxBtn = chrome.querySelector('.prism-win-btn-max');

    chrome.querySelectorAll<HTMLButtonElement>('.prism-piano-key').forEach((btn) => {
      btn.addEventListener('click', () => {
        const keyIdx = Number(btn.dataset['key'] ?? '0');
        btn.classList.add('is-lit');
        window.setTimeout(() => btn.classList.remove('is-lit'), 320);
        this.audio.playKey(keyIdx, true);
      });
    });

    chrome.querySelector('.prism-atelier-trigger')?.addEventListener('click', () => {
      this.onToggleAtelier();
    });

    chrome.querySelectorAll<HTMLButtonElement>('[data-win-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset['winAction'] as 'minimize' | 'toggle-maximize' | 'close';
        void this.prism.windowControl(action).then((maximized) => {
          this.updateMaximizedVisual(maximized);
        });
      });
    });

    this.bindTitlebarDrag();
    void this.prism.windowControl('is-maximized').then((maximized) => {
      this.updateMaximizedVisual(maximized);
    });
  }

  applyConfig(config: PrismThemeConfig): void {
    this.lastConfig = config;
    if (this.rhythmBar !== null) {
      this.rhythmBar.hidden = !config.pianoRhythm || config.variant === 'classic';
    }
    this.updateTriggerIcon();
  }

  applyAssets(overrides: ThemePackAssetOverrides): void {
    this.assetOverrides = overrides;
    this.updateTriggerIcon();
  }

  private updateTriggerIcon(): void {
    if (this.triggerIcon === null) return;
    const useBadge =
      this.lastConfig !== null &&
      (this.lastConfig.variant === 'classic' || this.lastConfig.companionMode === 'off');
    this.triggerIcon.src = useBadge
      ? this.assetOverrides.badge ?? badgeUrl
      : this.assetOverrides.avatar ?? avatarUrl;
  }

  lightRhythmKey(): void {
    if (this.rhythmBar === null || this.rhythmBar.hidden) return;
    const keys = this.rhythmBar.querySelectorAll<HTMLButtonElement>('.prism-piano-key');
    const pick = keys[Math.floor(Math.random() * keys.length)];
    if (pick !== undefined) {
      pick.classList.add('is-lit');
      window.setTimeout(() => pick.classList.remove('is-lit'), 380);
    }
  }

  setRunningState(running: boolean, onStreamingEnd?: () => void): void {
    if (onStreamingEnd !== undefined) {
      this.onStreamingEndCallback = onStreamingEnd;
    }
    this.runningPinned = running;
    if (running) {
      this.activateStreaming();
      return;
    }
    if (this.streamingActive) {
      this.scheduleStreamingDeactivate(STREAMING_HOLD_MS);
    }
  }

  pulseRhythmKey(onStreamingEnd?: () => void): void {
    this.lightRhythmKey();
    if (onStreamingEnd !== undefined) {
      this.onStreamingEndCallback = onStreamingEnd;
    }
    this.activateStreaming();
    if (!this.runningPinned) {
      this.scheduleStreamingDeactivate(STREAMING_HOLD_MS);
    }
  }

  destroy(): void {
    this.cancelPendingDrag?.();
    this.cancelPendingDrag = null;
    if (this.mouseDownHandler !== null) {
      document.removeEventListener('mousedown', this.mouseDownHandler);
      this.mouseDownHandler = null;
      this.dragBound = false;
    }
    if (this.streamingHoldTimer !== null) {
      window.clearTimeout(this.streamingHoldTimer);
      this.streamingHoldTimer = null;
    }
    if (this.streamingLeaveTimer !== null) {
      window.clearTimeout(this.streamingLeaveTimer);
      this.streamingLeaveTimer = null;
    }
    this.streamingActive = false;
    this.runningPinned = false;
    this.onStreamingEndCallback = null;
    document.documentElement.classList.remove('prism-streaming-active', 'prism-streaming-leaving');
    this.container?.remove();
    this.container = null;
    this.rhythmBar = null;
    this.triggerIcon = null;
    this.maxBtn = null;
  }

  private activateStreaming(): void {
    if (this.streamingHoldTimer !== null) {
      window.clearTimeout(this.streamingHoldTimer);
      this.streamingHoldTimer = null;
    }
    if (this.streamingLeaveTimer !== null) {
      window.clearTimeout(this.streamingLeaveTimer);
      this.streamingLeaveTimer = null;
    }
    document.documentElement.classList.remove('prism-streaming-leaving');
    if (!this.streamingActive) {
      this.streamingActive = true;
    }
    document.documentElement.classList.add('prism-streaming-active');
  }

  private scheduleStreamingDeactivate(delayMs: number): void {
    if (this.streamingHoldTimer !== null) {
      window.clearTimeout(this.streamingHoldTimer);
    }
    this.streamingHoldTimer = window.setTimeout(() => {
      this.streamingHoldTimer = null;
      if (this.runningPinned) return;
      this.deactivateStreaming();
    }, delayMs);
  }

  private deactivateStreaming(): void {
    if (!this.streamingActive) return;
    this.streamingActive = false;
    document.documentElement.classList.remove('prism-streaming-active');
    document.documentElement.classList.add('prism-streaming-leaving');
    this.onStreamingEndCallback?.();
    if (this.streamingLeaveTimer !== null) {
      window.clearTimeout(this.streamingLeaveTimer);
    }
    this.streamingLeaveTimer = window.setTimeout(() => {
      document.documentElement.classList.remove('prism-streaming-leaving');
      this.streamingLeaveTimer = null;
    }, STREAMING_LEAVE_MS);
  }

  private updateMaximizedVisual(maximized: boolean): void {
    if (this.maxBtn === null) return;
    this.maxBtn.dataset['maximized'] = maximized ? 'true' : 'false';
    this.maxBtn.innerHTML = maximized
      ? '<svg viewBox="0 0 12 12" width="11" height="11"><path d="M3.6 3.6V2.2h6.2v6.2H8.4M2.2 3.8h6v6h-6z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>'
      : '<svg viewBox="0 0 12 12" width="11" height="11"><rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.15"/></svg>';
  }

  private bindTitlebarDrag(): void {
    if (this.dragBound) return;
    this.dragBound = true;

    this.mouseDownHandler = (ev: MouseEvent) => {
      if (ev.button !== 0 || ev.detail !== 1) return;
      const target = ev.target instanceof Element ? ev.target : null;
      if (target === null) return;
      const titlebar = target.closest('header.custom-titlebar');
      if (titlebar === null) return;
      if (target.closest(TITLEBAR_NON_DRAG_SELECTOR) !== null) {
        return;
      }

      this.cancelPendingDrag?.();
      const startX = ev.clientX;
      const startY = ev.clientY;

      const cleanup = (): void => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', cleanup);
        window.removeEventListener('blur', cleanup);
        if (this.cancelPendingDrag === cleanup) {
          this.cancelPendingDrag = null;
        }
      };

      const onMouseMove = (moveEv: MouseEvent): void => {
        if ((moveEv.buttons & 1) === 0) {
          cleanup();
          return;
        }
        const dx = moveEv.clientX - startX;
        const dy = moveEv.clientY - startY;
        if (Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
          cleanup();
          void this.prism.windowControl('start-dragging');
        }
      };

      this.cancelPendingDrag = cleanup;
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', cleanup);
      window.addEventListener('blur', cleanup);
    };

    document.addEventListener('mousedown', this.mouseDownHandler);
  }
}
