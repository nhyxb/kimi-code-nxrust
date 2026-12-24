import type { PrismThemeConfig } from '../bridge/prismBridge';
import type { CompanionBackendState } from './backendStateTracker';
import type { ThemePackAssetOverrides } from './themePackRuntime';
import type { SonataAudioEngine } from './sonataAudio';
import chibiPeekUrl from './assets/kimi-girl-chibi-peek.png';
import stateThinkingUrl from './assets/kimi-girl-state-thinking.png';
import stateStreamingUrl from './assets/kimi-girl-state-streaming.png';
import stateApprovalUrl from './assets/kimi-girl-state-approval.png';
import stateErrorUrl from './assets/kimi-girl-state-error.png';
import stateCompleteUrl from './assets/kimi-girl-state-complete.png';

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

const THINKING_WHISPER = '正在凝神推演星轨…';
const APPROVAL_WHISPER = '有一项操作在等你批准，我会带你去审批卡 ♪';
const ERROR_WHISPER = '刚才那一步有点小磕绊… 点我一下，我们一起继续 ♪';
const COMPLETE_WHISPER = '完成啦！星轨收束，为你奏一枚和弦 ♪';

const STATE_LABELS: Record<CompanionBackendState, string | null> = {
  idle: null,
  thinking: '思考中',
  streaming: '输出中',
  'awaiting-approval': '待审批',
  'command-error': '命令报错',
  'task-complete': '已完成',
};

export class KimiCompanionStage {
  private root: HTMLDivElement | null = null;
  private bubbleEl: HTMLDivElement | null = null;
  private btnEl: HTMLButtonElement | null = null;
  private imgEl: HTMLImageElement | null = null;
  private statusEl: HTMLSpanElement | null = null;
  private hideBubbleTimer: number | null = null;
  private leaveRingTimer: number | null = null;
  private streaming = false;
  private state: CompanionBackendState = 'idle';
  private detail: string | undefined;
  private assets: ThemePackAssetOverrides = {};
  private whisperIndex = 0;
  private readonly audio: SonataAudioEngine;
  private readonly onOpenAtelier: () => void;
  private readonly onAcknowledge: (() => void) | null;

  constructor(audio: SonataAudioEngine, onOpenAtelier: () => void, onAcknowledge?: () => void) {
    this.audio = audio;
    this.onOpenAtelier = onOpenAtelier;
    this.onAcknowledge = onAcknowledge ?? null;
  }

  mount(parent: HTMLElement): void {
    if (this.root !== null) return;
    const root = document.createElement('div');
    root.className = 'prism-companion';
    root.dataset['companionState'] = this.state;
    root.innerHTML = `
      <div class="prism-companion-bubble" role="status" aria-live="polite" hidden></div>
      <span class="prism-companion-status" hidden></span>
      <button type="button" class="prism-companion-btn" title="Kimi 娘 · 单击互动 / 双击打开主题工坊" aria-label="Kimi Companion">
        <span class="prism-companion-ring" aria-hidden="true"></span>
        <img class="prism-companion-img" alt="" />
        <span class="prism-companion-note" aria-hidden="true">♪</span>
      </button>
    `;

    parent.appendChild(root);
    this.root = root;
    this.bubbleEl = root.querySelector('.prism-companion-bubble');
    this.statusEl = root.querySelector('.prism-companion-status');
    this.imgEl = root.querySelector('.prism-companion-img');
    this.btnEl = root.querySelector('.prism-companion-btn');
    if (this.imgEl !== null) {
      this.imgEl.src = this.assetForState(this.state);
    }

    this.btnEl?.addEventListener('click', () => {
      this.handleClick();
    });

    this.btnEl?.addEventListener('dblclick', (ev) => {
      ev.preventDefault();
      this.onOpenAtelier();
    });

    this.btnEl?.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      this.onOpenAtelier();
    });

    this.applyStateVisuals();
  }

  applyConfig(config: PrismThemeConfig, resolvedTheme: 'nocturne' | 'moonlight' | 'classic'): void {
    if (this.root === null) return;
    const visible = resolvedTheme !== 'classic' && config.companionMode === 'full';
    this.root.hidden = !visible;
  }

  applyAssets(overrides: ThemePackAssetOverrides): void {
    this.assets = overrides;
    if (this.imgEl !== null) {
      this.imgEl.src = this.assetForState(this.state);
    }
  }

  setBackendState(state: CompanionBackendState, detail?: string): void {
    const changed = this.state !== state;
    this.state = state;
    this.detail = detail;
    this.streaming = state === 'streaming';
    if (this.root === null) return;

    this.applyStateVisuals();
    if (!changed) return;

    if (this.root.hidden) return;

    this.playStateCue(state);
    this.announceState(state);
  }

  notifyStreaming(): void {
    if (this.root === null || this.root.hidden) return;
    if (this.leaveRingTimer !== null) {
      window.clearTimeout(this.leaveRingTimer);
      this.leaveRingTimer = null;
    }
    this.root.classList.remove('is-leaving');
    this.setBackendState('streaming');
  }

  clearStreaming(): void {
    if (this.root === null) return;
    if (!this.streaming && !this.root.classList.contains('is-streaming') && this.state !== 'streaming') return;
    this.streaming = false;
    this.setBackendState('idle');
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
    this.state = 'idle';
    this.detail = undefined;
    this.root?.remove();
    this.root = null;
    this.bubbleEl = null;
    this.btnEl = null;
    this.imgEl = null;
    this.statusEl = null;
  }

  private assetForState(state: CompanionBackendState): string {
    switch (state) {
      case 'thinking':
        return this.assets.companionThinking ?? stateThinkingUrl;
      case 'streaming':
        return this.assets.companionStreaming ?? stateStreamingUrl;
      case 'awaiting-approval':
        return this.assets.companionApproval ?? stateApprovalUrl;
      case 'command-error':
        return this.assets.companionError ?? stateErrorUrl;
      case 'task-complete':
        return this.assets.companionComplete ?? stateCompleteUrl;
      case 'idle':
      default:
        return this.assets.companionIdle ?? chibiPeekUrl;
    }
  }

  private applyStateVisuals(): void {
    if (this.root === null) return;
    this.root.dataset['companionState'] = this.state;
    this.root.classList.toggle('is-streaming', this.state === 'streaming');
    if (this.detail === undefined) {
      this.root.removeAttribute('data-companion-detail');
    } else {
      this.root.dataset['companionDetail'] = this.detail;
    }
    if (this.imgEl !== null) {
      this.imgEl.src = this.assetForState(this.state);
    }
    if (this.statusEl !== null) {
      const label = STATE_LABELS[this.state];
      if (label === null) {
        this.statusEl.hidden = true;
        this.statusEl.textContent = '';
        this.statusEl.removeAttribute('title');
      } else {
        this.statusEl.hidden = false;
        this.statusEl.textContent = label;
        this.statusEl.dataset['state'] = this.state;
        if (this.detail !== undefined) this.statusEl.title = this.detail;
        else this.statusEl.removeAttribute('title');
      }
    }
  }

  private playStateCue(state: CompanionBackendState): void {
    switch (state) {
      case 'thinking':
        this.audio.playSoftTick();
        break;
      case 'streaming':
        this.audio.playKey(3);
        break;
      case 'awaiting-approval':
        this.audio.playKey(5);
        break;
      case 'command-error':
        this.audio.playKey(1);
        break;
      case 'task-complete':
        this.audio.playChord();
        break;
      case 'idle':
      default:
        break;
    }
  }

  private announceState(state: CompanionBackendState): void {
    if (this.bubbleEl === null || !this.bubbleEl.hidden) return;
    switch (state) {
      case 'thinking':
        this.showBubble(THINKING_WHISPER, 2000);
        break;
      case 'streaming': {
        const msg = STREAMING_WHISPERS[this.whisperIndex % STREAMING_WHISPERS.length];
        if (msg !== undefined) this.showBubble(msg, 2200);
        break;
      }
      case 'awaiting-approval':
        this.showBubble(APPROVAL_WHISPER, 4200);
        break;
      case 'command-error':
        this.showBubble(ERROR_WHISPER, 4200);
        break;
      case 'task-complete':
        this.showBubble(COMPLETE_WHISPER, 3600);
        break;
      case 'idle':
      default:
        break;
    }
  }

  private handleClick(): void {
    if (this.state === 'awaiting-approval') {
      this.hop();
      this.revealApprovalCard();
      this.showBubble(APPROVAL_WHISPER, 4200);
      this.audio.playKey(5, true);
      return;
    }
    if (this.state === 'command-error') {
      this.hop();
      this.showBubble(ERROR_WHISPER, 4200);
      this.audio.playKey(1, true);
      this.onAcknowledge?.();
      this.setBackendState('idle');
      return;
    }
    this.playInteraction();
  }

  private revealApprovalCard(): void {
    if (typeof document === 'undefined') return;
    const card = document.querySelector<HTMLElement>('.approval-card, [data-approval-card]');
    if (card === null) return;
    try {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {}
    card.classList.add('is-companion-focus');
    window.setTimeout(() => card.classList.remove('is-companion-focus'), 1600);
  }

  private hop(): void {
    if (this.btnEl !== null) {
      this.btnEl.classList.remove('is-hopping');
      this.btnEl.getBoundingClientRect();
      this.btnEl.classList.add('is-hopping');
      window.setTimeout(() => this.btnEl?.classList.remove('is-hopping'), 460);
    }
  }

  private playInteraction(): void {
    this.hop();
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
