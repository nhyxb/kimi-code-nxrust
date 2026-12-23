import type { PrismThemeConfig } from '../bridge/prismBridge';
import type { SonataAudioEngine } from './sonataAudio';
import chibiPeekUrl from './assets/kimi-girl-chibi-peek.png';

const IDLE_WHISPERS = [
  '今晚的星轨也很适合写代码 ♪',
  '把灵感穿过三棱镜，就能看见清晰的结构。',
  'Alt + Shift + T 可随时呼出棱镜奏鸣曲工坊。',
  '敲下回车，让星月与长笛陪你完成这一段提交。',
  '想听一段月光泛音吗？点一点右上角的琴键吧 ♪',
] as const;

const STREAMING_WHISPERS = [
  '星轨演奏中… 正在折射回答 ♪',
  '长笛起音，正在编织代码与思路…',
  'Prism Sonata · 灵感折射中…',
] as const;

export class KimiCompanionStage {
  private root: HTMLDivElement | null = null;
  private bubbleEl: HTMLDivElement | null = null;
  private btnEl: HTMLButtonElement | null = null;
  private hideBubbleTimer: number | null = null;
  private leaveRingTimer: number | null = null;
  private streaming = false;
  private whisperIndex = 0;
  private readonly audio: SonataAudioEngine;
  private readonly onOpenAtelier: () => void;

  constructor(audio: SonataAudioEngine, onOpenAtelier: () => void) {
    this.audio = audio;
    this.onOpenAtelier = onOpenAtelier;
  }

  mount(parent: HTMLElement): void {
    if (this.root !== null) return;
    const root = document.createElement('div');
    root.className = 'prism-companion';
    root.innerHTML = `
      <div class="prism-companion-bubble" role="status" aria-live="polite" hidden></div>
      <button type="button" class="prism-companion-btn" title="Kimi 娘 · 单击互动 / 双击打开主题工坊" aria-label="Kimi Companion">
        <span class="prism-companion-ring" aria-hidden="true"></span>
        <img class="prism-companion-img" src="${chibiPeekUrl}" alt="" />
        <span class="prism-companion-note" aria-hidden="true">♪</span>
      </button>
    `;

    parent.appendChild(root);
    this.root = root;
    this.bubbleEl = root.querySelector('.prism-companion-bubble');
    this.btnEl = root.querySelector('.prism-companion-btn');

    this.btnEl?.addEventListener('click', () => {
      this.playInteraction();
    });

    this.btnEl?.addEventListener('dblclick', (ev) => {
      ev.preventDefault();
      this.onOpenAtelier();
    });

    this.btnEl?.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      this.onOpenAtelier();
    });
  }

  applyConfig(config: PrismThemeConfig, resolvedTheme: 'nocturne' | 'moonlight' | 'classic'): void {
    if (this.root === null) return;
    const visible = resolvedTheme !== 'classic' && config.companionMode === 'full';
    this.root.hidden = !visible;
  }

  notifyStreaming(): void {
    if (this.root === null || this.root.hidden) return;
    if (this.leaveRingTimer !== null) {
      window.clearTimeout(this.leaveRingTimer);
      this.leaveRingTimer = null;
    }
    this.root.classList.remove('is-leaving');
    const wasStreaming = this.streaming;
    this.streaming = true;
    this.root.classList.add('is-streaming');
    if (!wasStreaming && this.bubbleEl !== null && this.bubbleEl.hidden) {
      const msg = STREAMING_WHISPERS[this.whisperIndex % STREAMING_WHISPERS.length];
      if (msg !== undefined) {
        this.showBubble(msg, 2200);
      }
    }
  }

  clearStreaming(): void {
    if (this.root === null) return;
    if (!this.streaming && !this.root.classList.contains('is-streaming')) return;
    this.streaming = false;
    this.root.classList.remove('is-streaming');
    this.root.classList.add('is-leaving');
    if (this.leaveRingTimer !== null) {
      window.clearTimeout(this.leaveRingTimer);
    }
    this.leaveRingTimer = window.setTimeout(() => {
      this.root?.classList.remove('is-leaving');
      this.leaveRingTimer = null;
    }, 650);
  }

  destroy(): void {
    if (this.hideBubbleTimer !== null) {
      window.clearTimeout(this.hideBubbleTimer);
      this.hideBubbleTimer = null;
    }
    if (this.leaveRingTimer !== null) {
      window.clearTimeout(this.leaveRingTimer);
      this.leaveRingTimer = null;
    }
    this.streaming = false;
    this.root?.remove();
    this.root = null;
    this.bubbleEl = null;
    this.btnEl = null;
  }

  private playInteraction(): void {
    if (this.btnEl !== null) {
      this.btnEl.classList.remove('is-hopping');
      this.btnEl.getBoundingClientRect();
      this.btnEl.classList.add('is-hopping');
      window.setTimeout(() => this.btnEl?.classList.remove('is-hopping'), 460);
    }
    const line = IDLE_WHISPERS[this.whisperIndex % IDLE_WHISPERS.length] ?? IDLE_WHISPERS[0];
    this.whisperIndex += 1;
    this.showBubble(line, 3600);
    this.audio.playKey(this.whisperIndex % 7, true);
  }

  private showBubble(text: string, durationMs: number): void {
    if (this.bubbleEl === null) return;
    this.bubbleEl.textContent = text;
    this.bubbleEl.hidden = false;
    this.bubbleEl.classList.add('is-visible');
    if (this.hideBubbleTimer !== null) {
      window.clearTimeout(this.hideBubbleTimer);
    }
    this.hideBubbleTimer = window.setTimeout(() => {
      if (this.bubbleEl !== null) {
        this.bubbleEl.classList.remove('is-visible');
        this.bubbleEl.hidden = true;
      }
      this.hideBubbleTimer = null;
    }, durationMs);
  }
}
