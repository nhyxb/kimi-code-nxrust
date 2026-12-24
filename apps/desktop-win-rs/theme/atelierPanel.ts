import {
  BUILTIN_THEME_PACK_ID,
  DEFAULT_BUILTIN_PACK_SUMMARY,
  type AmbientIntensity,
  type CompanionMode,
  type PrismThemeConfig,
  type PrismThemePatch,
  type PrismVariant,
  type ThemePackSummary,
  type WindowsBackdrop,
} from '../bridge/prismBridge';
import type { SonataAudioEngine } from './sonataAudio';
import type { ThemePackAssetOverrides } from './themePackRuntime';
import avatarUrl from './assets/kimi-girl-avatar.png';
import emblemUrl from './assets/prism-crest-emblem.png';

export interface AtelierHandlers {
  onPatch: (patch: PrismThemePatch) => void;
  audio: SonataAudioEngine;
  onSelectPack?: (packId: string) => void | Promise<void>;
  onImportPack?: () => Promise<string | null>;
  onExportPack?: (packId: string) => Promise<string | null>;
  onDeletePack?: (packId: string) => Promise<string | null>;
  onOpenPacksDir?: () => Promise<void>;
  onReloadPack?: () => Promise<string | null>;
  onOpenChange?: (open: boolean) => void;
}

const VARIANT_OPTIONS: readonly { id: PrismVariant; label: string; sub: string }[] = [
  { id: 'auto', label: '跟随明暗', sub: 'Auto' },
  { id: 'nocturne', label: '夜曲 Nocturne', sub: 'Midnight' },
  { id: 'moonlight', label: '月光 Moonlight', sub: 'Ivory' },
  { id: 'classic', label: '原版 Classic', sub: 'Upstream' },
];

const BACKDROP_OPTIONS: readonly { id: WindowsBackdrop; label: string }[] = [
  { id: 'mica', label: 'Mica' },
  { id: 'mica-alt', label: 'Mica Alt' },
  { id: 'acrylic', label: 'Acrylic' },
  { id: 'solid', label: 'Solid' },
];

const AMBIENT_OPTIONS: readonly { id: AmbientIntensity; label: string }[] = [
  { id: 'off', label: '关闭' },
  { id: 'subtle', label: '静谧' },
  { id: 'vivid', label: '华彩' },
];

const COMPANION_OPTIONS: readonly { id: CompanionMode; label: string }[] = [
  { id: 'full', label: '完整陪伴' },
  { id: 'welcome-only', label: '仅迎宾' },
  { id: 'off', label: '极简器物' },
];

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class PrismAtelierPanel {
  private root: HTMLElement | null = null;
  private open = false;
  private config: PrismThemeConfig;
  private packs: ThemePackSummary[] = [{ ...DEFAULT_BUILTIN_PACK_SUMMARY }];
  private assets: ThemePackAssetOverrides = {};
  private statusNotice = '';
  private statusNoticeTimer: number | null = null;
  private readonly handlers: AtelierHandlers;
  private keydownHandler: ((ev: KeyboardEvent) => void) | null = null;
  private outsideHandler: ((ev: MouseEvent) => void) | null = null;

  constructor(initial: PrismThemeConfig, handlers: AtelierHandlers) {
    this.config = initial;
    this.handlers = handlers;
  }

  mount(parent: HTMLElement): void {
    if (this.root !== null) return;
    const panel = document.createElement('aside');
    panel.className = 'prism-atelier';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Prism Sonata Theme Atelier');
    panel.hidden = true;
    parent.appendChild(panel);
    this.root = panel;
    this.render();

    this.keydownHandler = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && this.open) {
        this.setOpen(false);
      }
      if (ev.altKey && ev.shiftKey && ev.key.toLowerCase() === 't') {
        ev.preventDefault();
        this.toggle();
      }
    };
    this.outsideHandler = (ev: MouseEvent) => {
      if (!this.open || this.root === null) return;
      const target = ev.target as HTMLElement | null;
      if (target === null) return;
      if (
        this.root.contains(target) ||
        target.closest('.prism-atelier-trigger') !== null ||
        target.closest('.prism-companion') !== null
      ) {
        return;
      }
      this.setOpen(false);
    };
    window.addEventListener('keydown', this.keydownHandler);
    document.addEventListener('mousedown', this.outsideHandler);
  }

  updateConfig(config: PrismThemeConfig): void {
    this.config = config;
    this.render();
  }

  updatePacks(packs: ThemePackSummary[]): void {
    this.packs = packs.length > 0 ? packs : [{ ...DEFAULT_BUILTIN_PACK_SUMMARY }];
    this.render();
  }

  applyAssets(assets: ThemePackAssetOverrides): void {
    this.assets = assets;
    this.render();
  }

  showNotice(message: string, durationMs = 3600): void {
    this.statusNotice = message;
    if (this.statusNoticeTimer !== null) {
      window.clearTimeout(this.statusNoticeTimer);
    }
    this.render();
    if (message.length > 0 && durationMs > 0) {
      this.statusNoticeTimer = window.setTimeout(() => {
        this.statusNotice = '';
        this.statusNoticeTimer = null;
        this.render();
      }, durationMs);
    }
  }

  toggle(): void {
    this.setOpen(!this.open);
  }

  setOpen(next: boolean): void {
    this.open = next;
    if (this.root !== null) {
      this.root.hidden = !next;
      this.root.classList.toggle('is-open', next);
    }
    this.handlers.onOpenChange?.(next);
    if (next) {
      this.handlers.audio.playSoftTick();
    }
  }

  destroy(): void {
    if (this.statusNoticeTimer !== null) {
      window.clearTimeout(this.statusNoticeTimer);
      this.statusNoticeTimer = null;
    }
    if (this.keydownHandler !== null) {
      window.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    if (this.outsideHandler !== null) {
      document.removeEventListener('mousedown', this.outsideHandler);
      this.outsideHandler = null;
    }
    this.root?.remove();
    this.root = null;
  }

  private render(): void {
    const panel = this.root;
    if (panel === null) return;

    const opacityPct = Math.round(this.config.glassOpacity * 100);
    const activePack =
      this.packs.find((p) => p.id === this.config.activePackId) ??
      this.packs[0] ??
      DEFAULT_BUILTIN_PACK_SUMMARY;
    const heroImg =
      this.config.companionMode === 'off'
        ? this.assets.emblem ?? emblemUrl
        : this.assets.avatar ?? avatarUrl;

    panel.innerHTML = `
      <div class="prism-atelier-hero">
        <div class="prism-atelier-portrait-frame">
          <img class="prism-atelier-emblem" src="${heroImg}" alt="" />
        </div>
        <div class="prism-atelier-hero-copy">
          <div class="prism-atelier-kicker">KIMI CODE · WIN-RS</div>
          <div class="prism-atelier-title">${escapeHtml(activePack.name)}</div>
          <div class="prism-atelier-subtitle">v${escapeHtml(activePack.version)} · 热加载主题包工坊</div>
        </div>
        <button class="prism-atelier-close" type="button" aria-label="Close">×</button>
      </div>
      <div class="prism-atelier-spectrum-rule"></div>
      <div class="prism-atelier-body">
        <section class="prism-atelier-group">
          <div class="prism-atelier-label-row">
            <span class="prism-atelier-label">主题包 · 热加载 / 导入导出</span>
            <span class="prism-atelier-val">${this.packs.length} 个主题包</span>
          </div>
          <div class="prism-pack-list" role="listbox" aria-label="Theme packs">
            ${this.packs
              .map((pack) => {
                const isActive = pack.id === this.config.activePackId;
                const badge =
                  pack.source === 'override'
                    ? '覆写热载'
                    : pack.source === 'user'
                      ? '自定义'
                      : '内置';
                const canDelete = pack.source === 'user' || pack.source === 'override';
                const deleteLabel = pack.source === 'override' ? '还原内置' : '删除';
                return `
                  <div class="prism-pack-item ${isActive ? 'is-active' : ''}" data-pack-id="${escapeHtml(pack.id)}">
                    <button type="button" class="prism-pack-select" data-select-pack="${escapeHtml(pack.id)}">
                      <span class="prism-pack-head">
                        <span class="prism-pack-name">${escapeHtml(pack.name)}</span>
                        <span class="prism-pack-badge">${badge}</span>
                      </span>
                      <span class="prism-pack-meta">v${escapeHtml(pack.version)} · ${escapeHtml(pack.author || 'Custom')}</span>
                    </button>
                    ${
                      canDelete
                        ? `<button type="button" class="prism-pack-del" data-delete-pack="${escapeHtml(pack.id)}" title="${deleteLabel}">${deleteLabel}</button>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('')}
          </div>
          <div class="prism-pack-actions">
            <button type="button" class="prism-pack-btn" data-pack-action="import">导入主题包</button>
            <button type="button" class="prism-pack-btn" data-pack-action="export">导出当前包</button>
            <button type="button" class="prism-pack-btn" data-pack-action="open-dir" title="在资源管理器打开主题目录，编辑文件即时热重载">主题目录</button>
            <button type="button" class="prism-pack-btn" data-pack-action="reload" title="手动重新加载当前主题包">重载</button>
          </div>
          ${
            this.statusNotice
              ? `<div class="prism-pack-notice" role="status">${escapeHtml(this.statusNotice)}</div>`
              : ''
          }
        </section>

        <section class="prism-atelier-group">
          <div class="prism-atelier-label">乐章模式 · Movement</div>
          <div class="prism-atelier-grid">
            ${VARIANT_OPTIONS.map(
              (opt) => `
              <button type="button" class="prism-chip ${this.config.variant === opt.id ? 'is-active' : ''}" data-variant="${opt.id}">
                <span class="prism-chip-title">${opt.label}</span>
                <span class="prism-chip-sub">${opt.sub}</span>
              </button>`,
            ).join('')}
          </div>
        </section>

        <section class="prism-atelier-group">
          <div class="prism-atelier-label">Kimi 娘陪伴融入</div>
          <div class="prism-atelier-segmented">
            ${COMPANION_OPTIONS.map(
              (opt) => `
              <button type="button" class="prism-seg-btn ${this.config.companionMode === opt.id ? 'is-active' : ''}" data-companion="${opt.id}">
                ${opt.label}
              </button>`,
            ).join('')}
          </div>
        </section>

        <section class="prism-atelier-group">
          <div class="prism-atelier-label">Win11 DWM 窗口材质</div>
          <div class="prism-atelier-segmented">
            ${BACKDROP_OPTIONS.map(
              (opt) => `
              <button type="button" class="prism-seg-btn ${this.config.backdrop === opt.id ? 'is-active' : ''}" data-backdrop="${opt.id}">
                ${opt.label}
              </button>`,
            ).join('')}
          </div>
        </section>

        <section class="prism-atelier-group">
          <div class="prism-atelier-label">星月五线谱氛围舞台</div>
          <div class="prism-atelier-segmented">
            ${AMBIENT_OPTIONS.map(
              (opt) => `
              <button type="button" class="prism-seg-btn ${this.config.ambientIntensity === opt.id ? 'is-active' : ''}" data-ambient="${opt.id}">
                ${opt.label}
              </button>`,
            ).join('')}
          </div>
        </section>

        <section class="prism-atelier-group">
          <div class="prism-atelier-label-row">
            <span class="prism-atelier-label">面板玻璃不透明度</span>
            <span class="prism-atelier-val">${opacityPct}%</span>
          </div>
          <input class="prism-range" type="range" min="55" max="100" step="1" value="${opacityPct}" />
        </section>

        <section class="prism-atelier-toggles">
          <label class="prism-toggle-row">
            <span>棱镜光谱折射光束</span>
            <input type="checkbox" data-toggle="prismRefraction" ${this.config.prismRefraction ? 'checked' : ''} />
          </label>
          <label class="prism-toggle-row">
            <span>钢琴琴键韵律器</span>
            <input type="checkbox" data-toggle="pianoRhythm" ${this.config.pianoRhythm ? 'checked' : ''} />
          </label>
          <label class="prism-toggle-row">
            <span>奏鸣曲泛音轻音效</span>
            <span class="prism-toggle-right">
              <button type="button" class="prism-audition-btn">试听 ♪</button>
              <input type="checkbox" data-toggle="sonataAudio" ${this.config.sonataAudio ? 'checked' : ''} />
            </span>
          </label>
        </section>

        <div class="prism-atelier-footer">
          <span>快捷键 Alt + Shift + T</span>
          <span>Theme Pack v1 · Hot Reload</span>
        </div>
      </div>
    `;

    panel.querySelector('.prism-atelier-close')?.addEventListener('click', () => this.setOpen(false));

    panel.querySelectorAll<HTMLButtonElement>('[data-select-pack]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const packId = btn.dataset['selectPack'] ?? BUILTIN_THEME_PACK_ID;
        if (this.handlers.onSelectPack) {
          void this.handlers.onSelectPack(packId);
        } else {
          this.handlers.onPatch({ activePackId: packId });
        }
        this.handlers.audio.playChord();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-delete-pack]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const packId = btn.dataset['deletePack'];
        if (!packId || !this.handlers.onDeletePack) return;
        void this.handlers.onDeletePack(packId).then((msg) => {
          if (msg) this.showNotice(msg);
        });
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-pack-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset['packAction'];
        if (action === 'import' && this.handlers.onImportPack) {
          void this.handlers.onImportPack().then((msg) => {
            if (msg) this.showNotice(msg);
          });
        } else if (action === 'export' && this.handlers.onExportPack) {
          void this.handlers.onExportPack(this.config.activePackId).then((msg) => {
            if (msg) this.showNotice(msg);
          });
        } else if (action === 'open-dir' && this.handlers.onOpenPacksDir) {
          void this.handlers.onOpenPacksDir();
          this.showNotice('已打开主题目录，修改文件后自动热加载生效');
        } else if (action === 'reload' && this.handlers.onReloadPack) {
          void this.handlers.onReloadPack().then((msg) => {
            if (msg) this.showNotice(msg);
          });
        }
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-variant]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const variant = btn.dataset['variant'] as PrismVariant;
        this.handlers.onPatch({ variant });
        this.handlers.audio.playChord();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-companion]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const companionMode = btn.dataset['companion'] as CompanionMode;
        this.handlers.onPatch({ companionMode });
        this.handlers.audio.playSoftTick();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-backdrop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const backdrop = btn.dataset['backdrop'] as WindowsBackdrop;
        this.handlers.onPatch({ backdrop });
        this.handlers.audio.playSoftTick();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-ambient]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ambientIntensity = btn.dataset['ambient'] as AmbientIntensity;
        this.handlers.onPatch({ ambientIntensity });
        this.handlers.audio.playSoftTick();
      });
    });

    const slider = panel.querySelector<HTMLInputElement>('.prism-range');
    const valLabel = panel.querySelector<HTMLSpanElement>('.prism-atelier-val');
    slider?.addEventListener('input', () => {
      const pct = Number(slider.value);
      if (valLabel !== null) valLabel.textContent = `${pct}%`;
      this.handlers.onPatch({ glassOpacity: pct / 100 });
    });

    panel.querySelectorAll<HTMLInputElement>('[data-toggle]').forEach((input) => {
      input.addEventListener('change', () => {
        const key = input.dataset['toggle'] as 'prismRefraction' | 'pianoRhythm' | 'sonataAudio';
        this.handlers.onPatch({ [key]: input.checked });
        if (key === 'sonataAudio' && input.checked) {
          this.handlers.audio.playChord(true);
        } else {
          this.handlers.audio.playSoftTick();
        }
      });
    });

    panel.querySelector('.prism-audition-btn')?.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.handlers.audio.playChord(true);
    });
  }
}
