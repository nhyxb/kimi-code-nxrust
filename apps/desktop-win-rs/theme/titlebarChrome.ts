import type { PrismDesktopExtension, PrismThemeConfig } from '../bridge/prismBridge';
import type { SonataAudioEngine } from './sonataAudio';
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

export class TitlebarChromeController {
  private container: HTMLDivElement | null = null;
  private rhythmBar: HTMLDivElement | null = null;
  private triggerIcon: HTMLImageElement | null = null;
  private maxBtn: HTMLButtonElement | null = null;
  private rhythmPulseTimer: number | null = null;
  private dragBound = false;
  private readonly prism: PrismDesktopExtension;
  private readonly audio: SonataAudioEngine;
  private readonly onToggleAtelier: () => void;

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
    if (this.rhythmBar !== null) {
      this.rhythmBar.hidden = !config.pianoRhythm || config.variant === 'classic';
    }
    if (this.triggerIcon !== null) {
      this.triggerIcon.src =
        config.variant === 'classic' || config.companionMode === 'off' ? badgeUrl : avatarUrl;
    }
  }

  pulseRhythmKey(onStreamingEnd?: () => void): void {
    if (this.rhythmBar !== null && !this.rhythmBar.hidden) {
      const keys = this.rhythmBar.querySelectorAll<HTMLButtonElement>('.prism-piano-key');
      const pick = keys[Math.floor(Math.random() * keys.length)];
      if (pick !== undefined) {
        pick.classList.add('is-lit');
        window.setTimeout(() => pick.classList.remove('is-lit'), 380);
      }
    }
    if (this.rhythmPulseTimer !== null) {
      window.clearTimeout(this.rhythmPulseTimer);
    }
    document.documentElement.classList.add('prism-streaming-active');
    this.rhythmPulseTimer = window.setTimeout(() => {
      document.documentElement.classList.remove('prism-streaming-active');
      this.rhythmPulseTimer = null;
      onStreamingEnd?.();
    }, 900);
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

    document.addEventListener('mousedown', (ev: MouseEvent) => {
      if (ev.button !== 0) return;
      const target = ev.target as HTMLElement | null;
      if (target === null) return;
      const titlebar = target.closest('.custom-titlebar');
      if (titlebar === null) return;
      if (
        target.closest(
          'button, a, input, select, textarea, [role="button"], .custom-menubar, .custom-sidebar-toggle, .custom-update, .prism-win-chrome',
        ) !== null
      ) {
        return;
      }
      if (ev.detail === 2) {
        void this.prism.windowControl('toggle-maximize').then((maximized) => {
          this.updateMaximizedVisual(maximized);
        });
        return;
      }
      void this.prism.windowControl('start-dragging');
    });
  }
}
