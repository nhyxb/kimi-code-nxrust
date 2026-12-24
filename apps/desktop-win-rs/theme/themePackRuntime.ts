import type { ThemePackBundle } from '../bridge/prismBridge';
import type { ResolvedPrismTheme } from './bootstrap';

const PACK_STYLE_ATTR = 'data-prism-pack-override';

export interface ThemePackAssetOverrides {
  avatar?: string;
  welcome?: string;
  emblem?: string;
  badge?: string;
  companionIdle?: string;
  companionThinking?: string;
  companionStreaming?: string;
  companionApproval?: string;
  companionError?: string;
  companionComplete?: string;
}

export class ThemePackRuntime {
  private appliedTokenKeys = new Set<string>();
  private currentBundle: ThemePackBundle | null = null;

  get bundle(): ThemePackBundle | null {
    return this.currentBundle;
  }

  get assetOverrides(): ThemePackAssetOverrides {
    const assets = this.currentBundle?.assets;
    if (!assets) return {};
    return {
      avatar: assets['avatar'],
      welcome: assets['welcome'],
      emblem: assets['emblem'],
      badge: assets['badge'],
      companionIdle: assets['companionIdle'],
      companionThinking: assets['companionThinking'],
      companionStreaming: assets['companionStreaming'],
      companionApproval: assets['companionApproval'],
      companionError: assets['companionError'],
      companionComplete: assets['companionComplete'],
    };
  }

  apply(doc: Document, bundle: ThemePackBundle | null, resolved: ResolvedPrismTheme): void {
    this.currentBundle = bundle;
    const root = doc.documentElement;

    for (const key of this.appliedTokenKeys) {
      root.style.removeProperty(key);
    }
    this.appliedTokenKeys.clear();

    const styleEl = this.ensureStyleElement(doc);

    if (bundle === null || resolved === 'classic') {
      root.removeAttribute('data-prism-pack');
      styleEl.textContent = '';
      root.style.removeProperty('--prism-welcome-image-override');
      root.style.removeProperty('--prism-emblem-image-override');
      return;
    }

    root.dataset['prismPack'] = bundle.summary.id;
    styleEl.textContent = bundle.isBuiltinDefault ? '' : bundle.cssText;

    const palette = resolved === 'moonlight' ? bundle.tokens.light : bundle.tokens.dark;
    for (const [key, value] of Object.entries(palette)) {
      if (!key.startsWith('--')) continue;
      root.style.setProperty(key, value);
      this.appliedTokenKeys.add(key);
    }

    const welcomeUrl = bundle.assets['welcome'];
    if (welcomeUrl) {
      root.style.setProperty('--prism-welcome-image-override', `url("${welcomeUrl}")`);
      this.appliedTokenKeys.add('--prism-welcome-image-override');
    } else {
      root.style.removeProperty('--prism-welcome-image-override');
    }

    const emblemUrl = bundle.assets['emblem'];
    if (emblemUrl) {
      root.style.setProperty('--prism-emblem-image-override', `url("${emblemUrl}")`);
      this.appliedTokenKeys.add('--prism-emblem-image-override');
    } else {
      root.style.removeProperty('--prism-emblem-image-override');
    }
  }

  destroy(doc: Document): void {
    const root = doc.documentElement;
    for (const key of this.appliedTokenKeys) {
      root.style.removeProperty(key);
    }
    this.appliedTokenKeys.clear();
    root.removeAttribute('data-prism-pack');
    doc.head?.querySelector(`style[${PACK_STYLE_ATTR}]`)?.remove();
    this.currentBundle = null;
  }

  private ensureStyleElement(doc: Document): HTMLStyleElement {
    const existing = doc.head?.querySelector<HTMLStyleElement>(`style[${PACK_STYLE_ATTR}]`);
    if (existing) return existing;
    const style = doc.createElement('style');
    style.setAttribute(PACK_STYLE_ATTR, 'true');
    (doc.head ?? doc.documentElement).appendChild(style);
    return style;
  }
}
