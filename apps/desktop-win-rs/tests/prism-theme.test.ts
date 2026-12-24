// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BUILTIN_PACK_BUNDLE,
  DEFAULT_BUILTIN_PACK_SUMMARY,
  DEFAULT_PRISM_THEME_CONFIG,
  type PrismDesktopExtension,
  type PrismThemeConfig,
  type PrismThemePatch,
} from '../bridge/prismBridge';
import { AmbientStageController } from '../theme/ambientStage';
import { PrismAtelierPanel } from '../theme/atelierPanel';
import {
  BackendCompanionStateMachine,
  TASK_COMPLETE_HOLD_MS,
  type CompanionBackendState,
} from '../theme/backendStateTracker';
import { applyPrismThemeToDocument, resolveEffectiveTheme } from '../theme/bootstrap';
import { KimiCompanionStage } from '../theme/companionStage';
import { SonataAudioEngine } from '../theme/sonataAudio';
import {
  hasActiveRunInDocument,
  STREAMING_HOLD_MS,
  STREAMING_LEAVE_MS,
  TitlebarChromeController,
} from '../theme/titlebarChrome';

const currentDir = dirname(fileURLToPath(import.meta.url));
const themeCssPath = resolve(currentDir, '../theme/prism-sonata.css');

function createMockPrismExtension(
  windowControlImpl: PrismDesktopExtension['windowControl'] = vi.fn(async () => false),
): PrismDesktopExtension {
  return {
    getThemeConfig: vi.fn(async () => ({ ...DEFAULT_PRISM_THEME_CONFIG })),
    updateThemeConfig: vi.fn(async (patch: PrismThemePatch) => ({
      ...DEFAULT_PRISM_THEME_CONFIG,
      ...patch,
    })),
    onThemeUpdated: vi.fn(() => () => {}),
    onToggleAtelier: vi.fn(() => () => {}),
    listThemePacks: vi.fn(async () => [{ ...DEFAULT_BUILTIN_PACK_SUMMARY }]),
    loadThemePackBundle: vi.fn(async () => ({ ...DEFAULT_BUILTIN_PACK_BUNDLE })),
    importThemePack: vi.fn(async () => ({ canceled: true })),
    exportThemePack: vi.fn(async () => ({ canceled: true })),
    deleteThemePack: vi.fn(async () => false),
    openThemePacksDir: vi.fn(async () => ({ ok: true })),
    onThemePackReloaded: vi.fn(() => () => {}),
    onThemePacksChanged: vi.fn(() => () => {}),
    windowControl: windowControlImpl,
    getRuntimeConfig: vi.fn(async () => ({
      serverOrigin: 'http://127.0.0.1:58627',
      serverToken: 'tok',
      embeddedServer: true,
      appVersion: '1.8.0',
    })),
    getDisableUpstreamTelemetry: vi.fn(async () => false),
    setDisableUpstreamTelemetry: vi.fn(async (disabled: boolean) => disabled),
    listWslDistros: vi.fn(async () => ({ available: false, distros: [] })),
    setBrowserGlobalOccluded: vi.fn(async () => {}),
  };
}

describe('Prism Sonata theme resolution and DOM application', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-color-scheme');
    document.documentElement.removeAttribute('data-prism-theme');
    document.documentElement.removeAttribute('data-prism-refraction');
    document.documentElement.removeAttribute('data-prism-ambient');
    document.documentElement.removeAttribute('data-prism-backdrop');
    document.documentElement.style.removeProperty('--prism-glass-opacity');
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('resolves explicit variants and auto mode against color scheme and OS preference', () => {
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'classic' }, 'dark', true)).toBe('classic');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'nocturne' }, 'light', false)).toBe('nocturne');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'moonlight' }, 'dark', true)).toBe('moonlight');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'auto' }, 'dark', false)).toBe('nocturne');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'auto' }, 'light', true)).toBe('moonlight');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'auto' }, 'system', true)).toBe('nocturne');
    expect(resolveEffectiveTheme({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'auto' }, 'system', false)).toBe('moonlight');
  });

  it('applies dataset attributes and CSS custom properties to documentElement', () => {
    document.documentElement.dataset['colorScheme'] = 'dark';
    const resolved = applyPrismThemeToDocument(document, {
      ...DEFAULT_PRISM_THEME_CONFIG,
      variant: 'auto',
      backdrop: 'acrylic',
      ambientIntensity: 'vivid',
      prismRefraction: true,
      glassOpacity: 0.78,
    }, true);

    expect(resolved).toBe('nocturne');
    expect(document.documentElement.dataset['prismTheme']).toBe('nocturne');
    expect(document.documentElement.dataset['prismRefraction']).toBe('on');
    expect(document.documentElement.dataset['prismAmbient']).toBe('vivid');
    expect(document.documentElement.dataset['prismCompanion']).toBe('full');
    expect(document.documentElement.dataset['prismBackdrop']).toBe('acrylic');
    expect(document.documentElement.style.getPropertyValue('--prism-glass-opacity')).toBe('0.78');

    const classic = applyPrismThemeToDocument(document, {
      ...DEFAULT_PRISM_THEME_CONFIG,
      variant: 'classic',
      prismRefraction: true,
      ambientIntensity: 'vivid',
    }, true);
    expect(classic).toBe('classic');
    expect(document.documentElement.dataset['prismRefraction']).toBe('off');
    expect(document.documentElement.dataset['prismAmbient']).toBe('off');
    expect(document.documentElement.dataset['prismCompanion']).toBe('off');
  });
});

describe('PrismAtelierPanel interactions', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('mounts, toggles, closes on Escape, and emits theme patches for all controls', () => {
    const patches: PrismThemePatch[] = [];
    const audio = new SonataAudioEngine();
    const initial: PrismThemeConfig = { ...DEFAULT_PRISM_THEME_CONFIG };
    const panel = new PrismAtelierPanel(initial, {
      onPatch: (patch) => patches.push(patch),
      audio,
    });

    panel.mount(document.body);
    const aside = document.body.querySelector<HTMLElement>('.prism-atelier');
    expect(aside).not.toBeNull();
    expect(aside?.hidden).toBe(true);

    panel.toggle();
    expect(aside?.hidden).toBe(false);
    expect(aside?.classList.contains('is-open')).toBe(true);

    aside?.querySelector<HTMLButtonElement>('[data-variant="moonlight"]')?.click();
    aside?.querySelector<HTMLButtonElement>('[data-companion="welcome-only"]')?.click();
    aside?.querySelector<HTMLButtonElement>('[data-backdrop="acrylic"]')?.click();
    aside?.querySelector<HTMLButtonElement>('[data-ambient="vivid"]')?.click();

    const slider = aside?.querySelector<HTMLInputElement>('.prism-range');
    if (slider) {
      slider.value = '72';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    }

    const refractionToggle = aside?.querySelector<HTMLInputElement>('[data-toggle="prismRefraction"]');
    if (refractionToggle) {
      refractionToggle.checked = false;
      refractionToggle.dispatchEvent(new Event('change', { bubbles: true }));
    }

    expect(patches).toEqual([
      { variant: 'moonlight' },
      { companionMode: 'welcome-only' },
      { backdrop: 'acrylic' },
      { ambientIntensity: 'vivid' },
      { glassOpacity: 0.72 },
      { prismRefraction: false },
    ]);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(aside?.hidden).toBe(true);

    panel.destroy();
    expect(document.body.querySelector('.prism-atelier')).toBeNull();
  });
});

describe('TitlebarChromeController, AmbientStageController, and SonataAudioEngine', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    document.documentElement.classList.remove(
      'custom-titlebar',
      'prism-streaming-active',
      'prism-streaming-leaving',
    );
  });

  it('dispatches window controls, atelier toggle, and piano rhythm visibility', async () => {
    const windowControl = vi.fn(async (action: string) => action === 'toggle-maximize');
    const prism = createMockPrismExtension(windowControl);
    const audio = new SonataAudioEngine();
    const onToggleAtelier = vi.fn();
    const chrome = new TitlebarChromeController(prism, audio, onToggleAtelier);

    chrome.mount(document.body);
    const root = document.body.querySelector('.prism-win-chrome');
    expect(root).not.toBeNull();

    root?.querySelector<HTMLButtonElement>('[data-win-action="minimize"]')?.click();
    root?.querySelector<HTMLButtonElement>('[data-win-action="toggle-maximize"]')?.click();
    root?.querySelector<HTMLButtonElement>('[data-win-action="close"]')?.click();
    root?.querySelector<HTMLButtonElement>('.prism-atelier-trigger')?.click();

    await Promise.resolve();
    expect(windowControl).toHaveBeenCalledWith('minimize');
    expect(windowControl).toHaveBeenCalledWith('toggle-maximize');
    expect(windowControl).toHaveBeenCalledWith('close');
    expect(onToggleAtelier).toHaveBeenCalledTimes(1);

    const rhythmBar = root?.querySelector<HTMLElement>('.prism-piano-rhythm');
    expect(rhythmBar?.hidden).toBe(false);

    chrome.pulseRhythmKey();
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);

    chrome.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, pianoRhythm: false });
    expect(rhythmBar?.hidden).toBe(true);

    chrome.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, variant: 'classic', pianoRhythm: true });
    expect(rhythmBar?.hidden).toBe(true);

    chrome.destroy();
  });

  it('never intercepts sidebar single-clicks and never maximizes on double-click', () => {
    document.documentElement.classList.add('custom-titlebar');
    document.body.innerHTML = `
      <div class="app custom-titlebar">
        <header class="custom-titlebar">
          <div class="custom-titlebar-safe">
            <div class="custom-titlebar-brand">Kimi Code</div>
          </div>
        </header>
        <aside class="side custom-titlebar">
          <div class="gh"><span class="gh-name">Project A</span></div>
          <div class="se"><span class="t">Session 1</span></div>
        </aside>
      </div>
    `;

    const windowControl = vi.fn(async () => false);
    const prism = createMockPrismExtension(windowControl);
    const chrome = new TitlebarChromeController(prism, new SonataAudioEngine(), vi.fn());
    chrome.mount(document.body);
    windowControl.mockClear();

    const sidebarSession = document.querySelector<HTMLElement>('.se')!;
    const sidebarGroup = document.querySelector<HTMLElement>('.gh')!;
    const titlebarHeader = document.querySelector<HTMLElement>('header.custom-titlebar')!;
    const titlebarBrand = document.querySelector<HTMLElement>('.custom-titlebar-brand')!;

    let clicked = 0;
    sidebarSession.addEventListener('click', () => {
      clicked += 1;
    });

    sidebarSession.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: 20, clientY: 120 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 40, clientY: 140 }));
    sidebarSession.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, detail: 1 }));
    sidebarSession.click();
    expect(clicked).toBe(1);
    expect(windowControl).not.toHaveBeenCalled();

    sidebarGroup.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 2 }));
    titlebarHeader.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 2 }));
    titlebarHeader.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0, detail: 2 }));
    expect(windowControl).not.toHaveBeenCalled();

    titlebarHeader.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: 400, clientY: 16 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, detail: 1 }));
    expect(windowControl).not.toHaveBeenCalled();

    titlebarBrand.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: 30, clientY: 16 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 60, clientY: 16 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    expect(windowControl).not.toHaveBeenCalled();

    titlebarHeader.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, detail: 1, clientX: 400, clientY: 16 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: 410, clientY: 18 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    expect(windowControl).toHaveBeenCalledWith('start-dragging');

    chrome.destroy();
  });

  it('keeps rainbow streaming active smoothly across pauses and transitions cleanly on exit', () => {
    vi.useFakeTimers();

    document.body.innerHTML = `<div class="a-msg">Old message</div><div class="working-indicator idle"></div>`;
    expect(hasActiveRunInDocument(document)).toBe(false);

    document.body.innerHTML = `<div class="composer-card"><button class="stop"></button></div>`;
    expect(hasActiveRunInDocument(document)).toBe(true);

    document.body.innerHTML = `<div class="working-indicator"></div>`;
    expect(hasActiveRunInDocument(document)).toBe(true);

    document.body.innerHTML = `<div class="think streaming"></div>`;
    expect(hasActiveRunInDocument(document)).toBe(true);

    document.body.innerHTML = '';
    const prism = createMockPrismExtension();
    const audio = new SonataAudioEngine();
    const chrome = new TitlebarChromeController(prism, audio, vi.fn());
    const companion = new KimiCompanionStage(audio, vi.fn());
    chrome.mount(document.body);
    companion.mount(document.body);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'full' }, 'nocturne');

    const compEl = document.body.querySelector<HTMLElement>('.prism-companion')!;

    companion.notifyStreaming();
    chrome.setRunningState(true, () => companion.clearStreaming());
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);
    expect(compEl.classList.contains('is-streaming')).toBe(true);

    vi.advanceTimersByTime(10_000);
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);
    expect(compEl.classList.contains('is-streaming')).toBe(true);

    chrome.setRunningState(false);
    vi.advanceTimersByTime(STREAMING_HOLD_MS - 300);
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);
    chrome.setRunningState(true);
    vi.advanceTimersByTime(5_000);
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(true);

    chrome.setRunningState(false);
    vi.advanceTimersByTime(STREAMING_HOLD_MS);
    expect(document.documentElement.classList.contains('prism-streaming-active')).toBe(false);
    expect(document.documentElement.classList.contains('prism-streaming-leaving')).toBe(true);
    expect(compEl.classList.contains('is-streaming')).toBe(false);
    expect(compEl.classList.contains('is-leaving')).toBe(true);

    vi.advanceTimersByTime(STREAMING_LEAVE_MS);
    expect(document.documentElement.classList.contains('prism-streaming-leaving')).toBe(false);
    expect(compEl.classList.contains('is-leaving')).toBe(false);

    chrome.destroy();
    companion.destroy();
  });

  it('safely handles SonataAudioEngine and AmbientStageController in jsdom', () => {
    const audio = new SonataAudioEngine();
    expect(audio.isEnabled()).toBe(false);
    expect(() => audio.playKey(0)).not.toThrow();
    expect(() => audio.playSoftTick()).not.toThrow();
    audio.setEnabled(true);
    expect(audio.isEnabled()).toBe(true);
    expect(() => audio.playKey(2, true)).not.toThrow();
    expect(() => audio.playChord(true)).not.toThrow();

    const stage = new AmbientStageController();
    stage.mount(document.body);
    const stageEl = document.body.querySelector<HTMLElement>('.prism-ambient-stage');
    expect(stageEl).not.toBeNull();
    stage.setState(false, 'vivid');
    expect(stageEl?.dataset['intensity']).toBe('off');
    stage.destroy();
    expect(document.body.querySelector('.prism-ambient-stage')).toBeNull();

    const onOpenAtelier = vi.fn();
    const companion = new KimiCompanionStage(audio, onOpenAtelier);
    companion.mount(document.body);
    const compEl = document.body.querySelector<HTMLElement>('.prism-companion');
    expect(compEl).not.toBeNull();
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'full' }, 'nocturne');
    expect(compEl?.hidden).toBe(false);
    compEl?.querySelector<HTMLButtonElement>('.prism-companion-btn')?.click();
    const bubble = compEl?.querySelector<HTMLElement>('.prism-companion-bubble');
    expect(bubble?.hidden).toBe(false);
    expect((bubble?.textContent ?? '').length).toBeGreaterThan(0);
    companion.notifyStreaming();
    expect(compEl?.classList.contains('is-streaming')).toBe(true);
    companion.clearStreaming();
    expect(compEl?.classList.contains('is-streaming')).toBe(false);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'welcome-only' }, 'nocturne');
    expect(compEl?.hidden).toBe(true);
    companion.destroy();
    expect(document.body.querySelector('.prism-companion')).toBeNull();
  });
});

describe('BackendCompanionStateMachine', () => {
  const startTurn = (machine: BackendCompanionStateMachine): void => {
    machine.consume({ type: 'turn.started', turn: { turn_id: 't1', status: 'running' } });
  };

  it('moves thinking → streaming → task-complete and releases the hold back to idle', () => {
    const machine = new BackendCompanionStateMachine();
    expect(machine.currentState).toBe('idle');
    expect(machine.hasObservedFrames()).toBe(false);

    startTurn(machine);
    expect(machine.currentState).toBe('thinking');
    expect(machine.hasObservedFrames()).toBe(true);

    machine.consume({ type: 'item.started', item: { type: 'assistant_message', item_id: 'i1', text: '你好' } });
    expect(machine.currentState).toBe('streaming');

    machine.consume({ type: 'item.delta', item_id: 'i1', field: 'text', delta: '世界' });
    expect(machine.currentState).toBe('streaming');

    machine.consume({
      type: 'turn.ended',
      turn: { turn_id: 't1', status: 'ended', outcome: 'completed', ended_at: '2026-01-01T00:00:01Z' },
    });
    expect(machine.currentState).toBe('task-complete');

    expect(machine.expireComplete(Date.now() + TASK_COMPLETE_HOLD_MS - 1)).toBe(false);
    expect(machine.currentState).toBe('task-complete');

    expect(machine.expireComplete(Date.now() + TASK_COMPLETE_HOLD_MS + 1)).toBe(true);
    expect(machine.currentState).toBe('idle');
  });

  it('derives thinking from reasoning items and deltas', () => {
    const machine = new BackendCompanionStateMachine();
    startTurn(machine);
    machine.consume({ type: 'item.started', item: { type: 'reasoning', item_id: 'r1', text: '' } });
    expect(machine.currentState).toBe('thinking');

    machine.consume({ type: 'item.started', item: { type: 'assistant_message', item_id: 'a1', text: 'hi' } });
    expect(machine.currentState).toBe('streaming');

    machine.consume({ type: 'item.delta', item_id: 'r1', field: 'text', delta: '思考' });
    expect(machine.currentState).toBe('thinking');
  });

  it('does not complete the task on an intermediate step update and recovers from a retried step failure', () => {
    const machine = new BackendCompanionStateMachine();
    startTurn(machine);
    machine.consume({ type: 'item.started', item: { type: 'assistant_message', item_id: 'a1', text: 'partial' } });
    machine.consume({
      type: 'turn.updated',
      turn_id: 't1',
      step: { index: 0, status: 'ended', outcome: 'completed' },
    });
    expect(machine.currentState).toBe('streaming');

    machine.consume({
      type: 'turn.updated',
      turn_id: 't1',
      step: { index: 1, status: 'ended', outcome: 'failed' },
    });
    expect(machine.currentState).toBe('streaming');

    machine.consume({
      type: 'turn.updated',
      turn_id: 't1',
      step: { index: 2, status: 'ended', outcome: 'completed' },
    });
    expect(machine.currentState).toBe('streaming');

    machine.consume({
      type: 'turn.ended',
      turn: { turn_id: 't1', status: 'ended', outcome: 'completed' },
    });
    expect(machine.currentState).toBe('task-complete');
  });

  it('keeps turn-level failures sticky but clears them when the turn completes normally', () => {
    const machine = new BackendCompanionStateMachine();
    startTurn(machine);
    machine.consume({
      type: 'turn.ended',
      turn: { turn_id: 't1', status: 'ended', end_reason: 'error' },
    });
    expect(machine.currentState).toBe('command-error');

    const recovered = new BackendCompanionStateMachine();
    startTurn(recovered);
    recovered.consume({ type: 'notice', level: 'error', title: 'transient' });
    expect(recovered.currentState).toBe('command-error');
    recovered.consume({
      type: 'turn.ended',
      turn: { turn_id: 't1', status: 'ended', outcome: 'completed' },
    });
    expect(recovered.currentState).toBe('task-complete');
  });

  it('prioritises awaiting-approval above streaming and errors, and clears when resolved', () => {
    const machine = new BackendCompanionStateMachine();
    startTurn(machine);
    machine.consume({ type: 'item.delta', item_id: 'a1', field: 'text', delta: 'ok' });
    expect(machine.currentState).toBe('streaming');

    machine.consume({
      type: 'interaction',
      interaction_id: 'ap1',
      kind: 'approval',
      status: 'pending',
      request: { tool_name: 'Bash' },
    });
    expect(machine.currentState).toBe('awaiting-approval');
    expect(machine.currentDetail).toBe('Bash');

    machine.consume({ type: 'item.updated', item_id: 'tool1', set: { type: 'tool_call', error: 'boom' } });
    expect(machine.currentState).toBe('awaiting-approval');

    machine.consume({ type: 'interaction', interaction_id: 'ap1', kind: 'approval', status: 'ended' });
    expect(machine.currentState).toBe('command-error');
    expect(machine.currentDetail).toBe('boom');

    machine.dismiss();
    expect(machine.currentState).toBe('idle');
  });

  it('keeps awaiting-approval until every pending approval resolves', () => {
    const machine = new BackendCompanionStateMachine();
    machine.consume({ type: 'interaction', interaction_id: 'ap1', kind: 'approval', status: 'pending' });
    machine.consume({ type: 'interaction', interaction_id: 'ap2', kind: 'approval', status: 'pending' });
    expect(machine.currentState).toBe('awaiting-approval');

    machine.consume({ type: 'interaction', interaction_id: 'ap1', kind: 'approval', status: 'ended' });
    expect(machine.currentState).toBe('awaiting-approval');

    machine.consume({ type: 'interaction', interaction_id: 'ap2', kind: 'approval', status: 'ended' });
    expect(machine.currentState).not.toBe('awaiting-approval');
  });

  it('resolves pending approvals whose tool item and interaction ids differ', () => {
    const machine = new BackendCompanionStateMachine();
    startTurn(machine);
    machine.consume({
      type: 'item.started',
      item: {
        type: 'tool_call',
        item_id: 'tool1',
        interaction_id: 'ap1',
        name: 'Bash',
        stage: 'awaiting_approval',
      },
    });
    expect(machine.currentState).toBe('awaiting-approval');

    machine.consume({ type: 'interaction', interaction_id: 'ap1', kind: 'approval', status: 'ended' });
    expect(machine.currentState).not.toBe('awaiting-approval');

    const executingMachine = new BackendCompanionStateMachine();
    executingMachine.consume({
      type: 'item.started',
      item: {
        type: 'tool_call',
        item_id: 'tool1',
        interaction_id: 'ap1',
        name: 'Bash',
        stage: 'awaiting_approval',
      },
    });
    executingMachine.consume({ type: 'item.updated', item_id: 'tool1', set: { stage: 'executing' } });
    expect(executingMachine.currentState).not.toBe('awaiting-approval');

    const endedMachine = new BackendCompanionStateMachine();
    endedMachine.consume({
      type: 'item.started',
      item: { type: 'tool_call', item_id: 'tool1', name: 'Bash', stage: 'awaiting_approval' },
    });
    endedMachine.consume({
      type: 'item.ended',
      item: { type: 'tool_call', item_id: 'tool1', name: 'Bash', stage: 'executing' },
    });
    expect(endedMachine.currentState).not.toBe('awaiting-approval');

    const removedMachine = new BackendCompanionStateMachine();
    removedMachine.consume({
      type: 'item.started',
      item: { type: 'tool_call', item_id: 'tool1', name: 'Bash', stage: 'awaiting_approval' },
    });
    removedMachine.consume({ type: 'item.removed', item_id: 'tool1' });
    expect(removedMachine.currentState).not.toBe('awaiting-approval');
  });

  it('detects awaiting approval from tool_call stage and session snapshots', () => {
    const toolMachine = new BackendCompanionStateMachine();
    toolMachine.consume({
      type: 'item.started',
      item: { type: 'tool_call', item_id: 'tool1', name: 'Bash', stage: 'awaiting_approval' },
    });
    expect(toolMachine.currentState).toBe('awaiting-approval');

    const sessionMachine = new BackendCompanionStateMachine();
    sessionMachine.onSessionChanged('s1');
    sessionMachine.consume({
      type: 'session',
      change: 'updated',
      session: { id: 's1', pending_interaction: 'approval', activity: 'turn' },
    });
    expect(sessionMachine.currentState).toBe('awaiting-approval');

    sessionMachine.consume({
      type: 'session',
      change: 'updated',
      session: { id: 's1', pending_interaction: 'none', activity: 'turn' },
    });
    expect(sessionMachine.currentState).not.toBe('awaiting-approval');
  });

  it('clears stale approvals when a new turn starts', () => {
    const machine = new BackendCompanionStateMachine();
    machine.consume({
      type: 'item.started',
      item: { type: 'tool_call', item_id: 'tool1', name: 'Bash', stage: 'awaiting_approval' },
    });
    expect(machine.currentState).toBe('awaiting-approval');
    startTurn(machine);
    expect(machine.currentState).toBe('thinking');
  });

  it('raises command-error from every failure source and stays sticky until the next turn', () => {
    const sources: Array<Record<string, unknown>> = [
      { type: 'item.started', item: { type: 'tool_call', item_id: 't', name: 'Bash', error: 'exit 1' } },
      { type: 'task', task_id: 'task1', status: 'ended', outcome: 'failed', error: 'killed' },
      { type: 'task', task_id: 'task1', status: 'ended', outcome: 'timed_out' },
      { type: 'turn.ended', turn: { turn_id: 't1', status: 'ended', end_reason: 'error' } },
      { type: 'turn.updated', turn_end_reason: 'blocked' },
      { type: 'notice', level: 'error', title: '网络中断' },
      {
        type: 'session',
        change: 'updated',
        session: { id: 's1', last_turn_outcome: 'failed', activity: 'idle' },
      },
    ];

    for (const frame of sources) {
      const machine = new BackendCompanionStateMachine();
      machine.onSessionChanged('s1');
      startTurn(machine);
      machine.consume(frame);
      expect(machine.currentState, JSON.stringify(frame)).toBe('command-error');
      machine.consume({ type: 'item.delta', item_id: 'a1', field: 'text', delta: 'more' });
      expect(machine.currentState).toBe('command-error');
      startTurn(machine);
      expect(machine.currentState).toBe('thinking');
    }
  });

  it('only counts companion-relevant frames as observed backend state', () => {
    const machine = new BackendCompanionStateMachine();
    machine.consume({ type: 'ping' });
    machine.consume({ type: 'pong' });
    machine.consume({ type: 'response', request_id: 'c_1', code: 0 });
    machine.consume({ type: 'task.list', tasks: [] });
    machine.consume({ type: 'queue', inputs: [] });
    expect(machine.hasObservedFrames()).toBe(false);
    expect(machine.currentState).toBe('idle');

    machine.consume({ type: 'agent', session_id: 's1', status: 'running' });
    expect(machine.hasObservedFrames()).toBe(true);
  });

  it('never latches on an initial idle or ended agent snapshot', () => {
    const idleMachine = new BackendCompanionStateMachine();
    idleMachine.consume({ type: 'agent', session_id: 's1', status: 'idle' });
    expect(idleMachine.currentState).toBe('idle');
    expect(idleMachine.sessionId).toBe('s1');

    const endedMachine = new BackendCompanionStateMachine();
    endedMachine.consume({ type: 'agent', session_id: 's1', status: 'ended' });
    expect(endedMachine.currentState).toBe('idle');

    const runningThenIdle = new BackendCompanionStateMachine();
    runningThenIdle.consume({ type: 'agent', session_id: 's1', status: 'running' });
    runningThenIdle.consume({ type: 'agent', session_id: 's1', status: 'idle' });
    expect(runningThenIdle.currentState).toBe('task-complete');
  });

  it('does not latch global session broadcasts while no session is followed', () => {
    const machine = new BackendCompanionStateMachine();
    machine.consume({
      type: 'session',
      change: 'updated',
      session: { id: 's9', last_turn_outcome: 'failed', activity: 'idle' },
    });
    expect(machine.sessionId).toBeNull();
    expect(machine.currentState).toBe('idle');

    machine.onSessionChanged('s1');
    machine.consume({
      type: 'session',
      change: 'updated',
      session: { id: 's9', last_turn_outcome: 'failed', activity: 'idle' },
    });
    expect(machine.currentState).toBe('idle');
  });

  it('deduplicates a dismissed session failure until the outcome changes', () => {
    const machine = new BackendCompanionStateMachine();
    machine.onSessionChanged('s1');
    const failedSnapshot = {
      type: 'session',
      change: 'updated',
      session: {
        id: 's1',
        last_turn_outcome: 'failed',
        activity: 'idle',
        updated_at: '2026-01-01T00:00:00Z',
      },
    };

    machine.consume(failedSnapshot);
    expect(machine.currentState).toBe('command-error');

    machine.dismiss();
    expect(machine.currentState).toBe('idle');

    machine.consume(failedSnapshot);
    expect(machine.currentState).toBe('idle');

    machine.consume({
      type: 'session',
      change: 'updated',
      session: {
        id: 's1',
        last_turn_outcome: 'failed',
        activity: 'idle',
        updated_at: '2026-01-01T00:05:00Z',
      },
    });
    expect(machine.currentState).toBe('command-error');
  });

  it('completes when the agent goes idle or a task completes, but never over pending approval', () => {
    const agentMachine = new BackendCompanionStateMachine();
    agentMachine.consume({ type: 'agent', session_id: 's1', status: 'running' });
    expect(agentMachine.currentState).toBe('thinking');
    agentMachine.consume({ type: 'agent', session_id: 's1', status: 'idle' });
    expect(agentMachine.currentState).toBe('task-complete');

    const taskMachine = new BackendCompanionStateMachine();
    taskMachine.consume({ type: 'task', task_id: 'task1', status: 'running' });
    expect(taskMachine.currentState).toBe('thinking');
    taskMachine.consume({ type: 'task', task_id: 'task1', status: 'ended', outcome: 'completed' });
    expect(taskMachine.currentState).toBe('task-complete');

    const approvalMachine = new BackendCompanionStateMachine();
    startTurn(approvalMachine);
    approvalMachine.consume({
      type: 'interaction',
      interaction_id: 'ap1',
      kind: 'approval',
      status: 'pending',
    });
    approvalMachine.consume({ type: 'agent', status: 'idle' });
    expect(approvalMachine.currentState).toBe('awaiting-approval');
    expect(approvalMachine.expireComplete(Date.now() + TASK_COMPLETE_HOLD_MS * 2)).toBe(false);
  });

  it('ignores frames from other sessions and resets on session switch', () => {
    const machine = new BackendCompanionStateMachine();
    machine.onSessionChanged('s1');
    startTurn(machine);
    machine.consume({ type: 'interaction', session_id: 's2', interaction_id: 'x', kind: 'approval', status: 'pending' });
    expect(machine.currentState).toBe('thinking');

    machine.consume({ type: 'interaction', session_id: 's1', interaction_id: 'x', kind: 'approval', status: 'pending' });
    expect(machine.currentState).toBe('awaiting-approval');

    machine.onSessionChanged('s2');
    expect(machine.currentState).toBe('idle');
  });

  it('drives the companion widget with state art, badge text and data attributes', () => {
    const audio = new SonataAudioEngine();
    audio.setEnabled(true);
    const companion = new KimiCompanionStage(audio, vi.fn());
    companion.mount(document.body);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'full' }, 'nocturne');

    const root = document.body.querySelector<HTMLElement>('.prism-companion')!;
    const img = root.querySelector<HTMLImageElement>('.prism-companion-img')!;
    const status = root.querySelector<HTMLElement>('.prism-companion-status')!;

    const expectations: Array<[CompanionBackendState, string, string, string]> = [
      ['thinking', '思考中', 'thinking', 'kimi-girl-state-thinking.png'],
      ['streaming', '输出中', 'streaming', 'kimi-girl-state-streaming.png'],
      ['awaiting-approval', '待审批', 'awaiting-approval', 'kimi-girl-state-approval.png'],
      ['command-error', '命令报错', 'command-error', 'kimi-girl-state-error.png'],
      ['task-complete', '已完成', 'task-complete', 'kimi-girl-state-complete.png'],
    ];

    for (const [state, label, attr, file] of expectations) {
      companion.setBackendState(state);
      expect(root.dataset['companionState']).toBe(attr);
      expect(status.textContent).toBe(label);
      expect(status.hidden).toBe(false);
      expect(img.getAttribute('src')).toContain(file);
    }

    companion.setBackendState('idle');
    expect(root.dataset['companionState']).toBe('idle');
    expect(status.hidden).toBe(true);
    expect(img.getAttribute('src')).toContain('kimi-girl-chibi-peek.png');
    companion.destroy();
  });

  it('honours theme pack overrides for every companion state', () => {
    const companion = new KimiCompanionStage(new SonataAudioEngine(), vi.fn());
    companion.mount(document.body);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'full' }, 'nocturne');
    const img = document.body.querySelector<HTMLImageElement>('.prism-companion-img')!;

    const overrides = {
      companionIdle: 'pack/idle.png',
      companionThinking: 'pack/thinking.png',
      companionStreaming: 'pack/streaming.png',
      companionApproval: 'pack/approval.png',
      companionError: 'pack/error.png',
      companionComplete: 'pack/complete.png',
    };
    companion.applyAssets(overrides);
    expect(img.getAttribute('src')).toBe('pack/idle.png');

    const cases: Array<[CompanionBackendState, string]> = [
      ['thinking', 'pack/thinking.png'],
      ['streaming', 'pack/streaming.png'],
      ['awaiting-approval', 'pack/approval.png'],
      ['command-error', 'pack/error.png'],
      ['task-complete', 'pack/complete.png'],
      ['idle', 'pack/idle.png'],
    ];
    for (const [state, expected] of cases) {
      companion.setBackendState(state);
      expect(img.getAttribute('src')).toBe(expected);
    }
    companion.destroy();
  });

  it('scrolls to visible approval cards and calms her down after a command error', () => {
    const onAcknowledge = vi.fn();
    const companion = new KimiCompanionStage(new SonataAudioEngine(), vi.fn(), onAcknowledge);
    companion.mount(document.body);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'full' }, 'nocturne');

    const approvalCard = document.createElement('div');
    approvalCard.className = 'approval-card';
    const scrollIntoView = vi.fn();
    approvalCard.scrollIntoView = scrollIntoView;
    document.body.appendChild(approvalCard);

    const root = document.body.querySelector<HTMLElement>('.prism-companion')!;
    const bubble = root.querySelector<HTMLElement>('.prism-companion-bubble')!;
    const button = root.querySelector<HTMLButtonElement>('.prism-companion-btn')!;

    companion.setBackendState('awaiting-approval', 'Bash');
    button.click();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(bubble.textContent).toContain('审批');
    expect(root.dataset['companionDetail']).toBe('Bash');

    companion.setBackendState('command-error', 'exit 1');
    button.click();
    expect(onAcknowledge).toHaveBeenCalledTimes(1);
    expect(root.dataset['companionState']).toBe('idle');
    expect(bubble.textContent).toContain('继续');

    approvalCard.remove();
    companion.destroy();
  });
  it('plays no audio and shows no whisper while the widget is hidden', () => {
    const audio = new SonataAudioEngine();
    audio.setEnabled(true);
    const playKey = vi.spyOn(audio, 'playKey');
    const playChord = vi.spyOn(audio, 'playChord');
    const playTick = vi.spyOn(audio, 'playSoftTick');

    const companion = new KimiCompanionStage(audio, vi.fn());
    companion.mount(document.body);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'welcome-only' }, 'nocturne');
    const root = document.body.querySelector<HTMLElement>('.prism-companion')!;
    const bubble = root.querySelector<HTMLElement>('.prism-companion-bubble')!;
    expect(root.hidden).toBe(true);

    companion.setBackendState('thinking');
    companion.setBackendState('awaiting-approval');
    companion.setBackendState('command-error');
    companion.setBackendState('task-complete');

    expect(playKey).not.toHaveBeenCalled();
    expect(playChord).not.toHaveBeenCalled();
    expect(playTick).not.toHaveBeenCalled();
    expect(bubble.hidden).toBe(true);
    expect(root.dataset['companionState']).toBe('task-complete');
    companion.destroy();
  });

  it('assigns theme-pack image sources as DOM properties, never as markup', () => {
    const companion = new KimiCompanionStage(new SonataAudioEngine(), vi.fn());
    companion.mount(document.body);
    companion.applyConfig({ ...DEFAULT_PRISM_THEME_CONFIG, companionMode: 'full' }, 'nocturne');
    const root = document.body.querySelector<HTMLElement>('.prism-companion')!;

    const payload = '"><img src="x" onerror="alert(1)"><';
    companion.applyAssets({ companionIdle: payload, companionThinking: payload });
    companion.setBackendState('thinking');

    expect(root.querySelectorAll('img').length).toBe(1);
    const img = root.querySelector<HTMLImageElement>('.prism-companion-img')!;
    expect(img.getAttribute('onerror')).toBeNull();
    expect(img.getAttribute('src')).toContain('onerror=');
    companion.destroy();
  });
});

describe('Prism Sonata CSS craft & hygiene', () => {
  const css = readFileSync(themeCssPath, 'utf-8');

  it('defines both Nocturne and Moonlight layers with higher specificity than upstream defaults', () => {
    expect(css).toContain('html:root[data-prism-theme="nocturne"]');
    expect(css).toContain('html:root[data-prism-theme="moonlight"]');
    expect(css).toContain('@property --prism-angle');
    expect(css).toContain('.prism-piano-rhythm');
    expect(css).toContain('.prism-atelier');
    expect(css).toContain('prefers-reduced-motion: reduce');
  });

  it('scopes titlebar chrome strictly to header.custom-titlebar and animates rainbow feedback smoothly', () => {
    expect(css).toContain('header.custom-titlebar');
    expect(css).not.toMatch(/html\[data-prism-theme="nocturne"\]\s+\.custom-titlebar\b/);
    expect(css).toContain('header.custom-titlebar::after');
    expect(css).toContain('.composer-card::after');
    expect(css).toContain('prism-streaming-leaving');
    expect(css).toContain('animation-play-state: paused');
  });

  it('styles all five backend companion states with distinct glows and a status pill', () => {
    for (const state of [
      'thinking',
      'streaming',
      'awaiting-approval',
      'command-error',
      'task-complete',
    ]) {
      expect(css).toContain(`[data-companion-state="${state}"]`);
    }
    expect(css).toContain('.prism-companion-status');
    expect(css).toContain('prism-companion-amber-pulse');
    expect(css).toContain('prism-companion-alert-shake');
    expect(css).toContain('prism-companion-mint-sparkle');
  });

  it('never embeds raw user image paths or banned high-saturation colors', () => {
    expect(css).not.toMatch(/zipzippipe|Pictures/i);
    expect(css).not.toMatch(/#ff3849|#ff9500|#16c456/i);
  });
});
