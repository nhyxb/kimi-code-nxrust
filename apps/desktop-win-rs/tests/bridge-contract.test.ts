import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseSync } from 'oxc-parser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EMPTY_BROWSER_STATE } from '../../desktop/src/shared/browser';
import { isBrowserDataSnapshot } from '../../desktop/src/shared/browser-data';
import { asBrowserSiteInfo } from '../../desktop/src/shared/browser-sites';
import type { QuitBlockReason, QuitConfirmDetails } from '../../desktop/src/shared/quit-confirm';
import { createBrowserBridge, createDefaultBrowserData } from '../bridge/browserBridge';
import { createKimiDesktopBridge, installKimiDesktopBridge } from '../bridge/index';
import type { PrismDesktopExtension, PrismThemeConfig, RuntimeConfigSnapshot } from '../bridge/prismBridge';
import { DEFAULT_PRISM_THEME_CONFIG, createPrismBridge } from '../bridge/prismBridge';
import { createReleaseBridge } from '../bridge/releaseBridge';
import { createSystemBridge } from '../bridge/systemBridge';
import { invokeTauri, invokeTauriFireAndForget, listenTauriEvent, resolveTauriRuntime, setTauriRuntimeForTest } from '../bridge/tauriRuntime';
import type { UnlistenFn } from '../bridge/tauriRuntime';
import { createWindowBridge } from '../bridge/windowBridge';
import { createFakeTauriRuntime, subscriptionTo, type FakeTauriRuntime } from './support/fakeTauriRuntime';

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const UPSTREAM_BRIDGE_DIR = join(REPO_ROOT, 'apps', 'desktop', 'src', 'main', 'ipc', 'bridge');
const SHELL_BRIDGE_DIR = join(REPO_ROOT, 'apps', 'desktop-win-rs', 'bridge');
const RUST_SOURCE_DIR = join(REPO_ROOT, 'apps', 'desktop-win-rs', 'src-tauri', 'src');
const THIS_TEST = 'apps/desktop-win-rs/tests/bridge-contract.test.ts';

const PARITY = [
  { name: 'windowBridge', factory: 'createWindowBridge', typeName: 'WindowBridge', create: createWindowBridge },
  { name: 'releaseBridge', factory: 'createReleaseBridge', typeName: 'ReleaseBridge', create: createReleaseBridge },
  { name: 'systemBridge', factory: 'createSystemBridge', typeName: 'SystemBridge', create: createSystemBridge },
  { name: 'browserBridge', factory: 'createBrowserBridge', typeName: 'BrowserBridge', create: createBrowserBridge },
] as const;

const RUST_EMITTED_EVENTS = [
  'kimi:shortcut',
  'kimi:menu-action',
  'kimi:fullscreen-changed',
  'kimi:launch-action',
  'kimi:deep-link-auth',
  'kimi:tray-select-session',
  'kimi:screenshot-hotkey',
  'kimi:screenshot-hotkey-result',
  'kimi:terminal-output',
  'kimi:terminal-exit',
  'prism:theme-updated',
  'prism:toggle-atelier',
] as const;

interface AstNode {
  readonly type: string;
  readonly start: number;
  readonly id?: unknown;
  readonly init?: unknown;
  readonly body?: unknown;
  readonly declaration?: unknown;
  readonly declarations?: unknown;
  readonly argument?: unknown;
  readonly properties?: unknown;
  readonly members?: unknown;
  readonly types?: unknown;
  readonly typeAnnotation?: unknown;
  readonly key?: unknown;
  readonly value?: unknown;
  readonly name?: unknown;
  readonly computed?: boolean;
  readonly callee?: unknown;
  readonly arguments?: unknown;
}

interface SourceFile {
  readonly file: string;
  readonly text: string;
}

interface CommandCase {
  readonly member: string;
  readonly args: unknown[];
  readonly command: string;
  readonly payload: unknown;
  readonly shellReply?: unknown;
}

interface FallbackCase {
  readonly bridge: 'window' | 'release' | 'system' | 'browser' | 'prism';
  readonly member: string;
  readonly args: unknown[];
  readonly fallback: unknown;
}

function describeValue(value: unknown): string {
  if (value === null || value === undefined) return String(value);
  if (typeof value === 'object' && typeof (value as AstNode).type === 'string') return `a ${(value as AstNode).type}`;
  return `${typeof value} ${JSON.stringify(value)}`;
}

function asArray(value: unknown, subject: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${subject} is ${describeValue(value)}, not an array`);
  return value;
}

function asNode(value: unknown, type: string, subject: string): AstNode {
  const found = value as AstNode | null | undefined;
  if (found === null || found === undefined || typeof found !== 'object' || found.type !== type) {
    throw new Error(`${subject} is ${describeValue(value)}, not a ${type}; update the extractor in ${THIS_TEST}`);
  }
  return found;
}

function isNamed(value: unknown, name: string): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as AstNode).type === 'Identifier' &&
    (value as AstNode).name === name
  );
}

function parseProgram(file: string, text: string): AstNode {
  const { program, errors } = parseSync(file, text);
  if (errors.length > 0) {
    throw new Error(`${file} does not parse: ${errors.map((error) => error.message).join('; ')}`);
  }
  return program as unknown as AstNode;
}

function exportedDeclarations(program: AstNode): AstNode[] {
  return asArray(program.body, 'the program body').flatMap((statement) => {
    const node = statement as AstNode;
    if (node.type !== 'ExportNamedDeclaration' || node.declaration === null || node.declaration === undefined) {
      return [];
    }
    return [node.declaration as AstNode];
  });
}

function theOnlyExport(program: AstNode, type: string, name: string, file: string): AstNode {
  const found = exportedDeclarations(program).filter((node) => {
    if (node.type !== type) return false;
    if (type === 'VariableDeclaration') {
      return asArray(node.declarations, `declarations in ${file}`).some((d) =>
        isNamed((d as AstNode).id, name),
      );
    }
    return isNamed(node.id, name);
  });
  if (found.length !== 1) {
    throw new Error(
      `expected exactly one exported ${type} named ${name} in ${file}, found ${found.length}; update the extractor in ${THIS_TEST}`,
    );
  }
  return found[0] as AstNode;
}

function keyName(key: unknown, subject: string): string {
  const node = key as AstNode;
  if (node?.type === 'Identifier') return node.name as string;
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  throw new Error(`${subject} has ${describeValue(key)} as its key; update the extractor in ${THIS_TEST}`);
}

function memberKeys(object: unknown, subject: string): string[] {
  const literal = asNode(object, 'ObjectExpression', subject);
  return asArray(literal.properties, `the members of ${subject}`).map((member, index) => {
    const property = asNode(member, 'Property', `member ${index + 1} of ${subject}`);
    if (property.computed === true) {
      throw new Error(`member ${index + 1} of ${subject} uses a computed key; it cannot be compared with upstream`);
    }
    return keyName(property.key, `member ${index + 1} of ${subject}`);
  });
}

function findUpstreamMembers(text: string, constName: string, file: string): string[] {
  const declaration = theOnlyExport(parseProgram(file, text), 'VariableDeclaration', constName, file);
  const declarators = asArray(declaration.declarations, `the declarations of ${constName}`).filter((declarator) =>
    isNamed((declarator as AstNode).id, constName),
  );
  if (declarators.length !== 1) {
    throw new Error(`expected exactly one declarator named ${constName} in ${file}, found ${declarators.length}`);
  }
  return memberKeys((declarators[0] as AstNode).init, `upstream ${constName}`);
}

function findFactoryMembers(text: string, functionName: string, file: string): string[] {
  const factory = theOnlyExport(parseProgram(file, text), 'FunctionDeclaration', functionName, file);
  const returned = asArray((factory.body as AstNode).body, `the body of ${functionName}`)
    .map((statement) => statement as AstNode)
    .filter((statement) => statement.type === 'ReturnStatement')
    .map((statement) => statement.argument)
    .filter((argument) => argument !== null && argument !== undefined);
  if (returned.length !== 1) {
    throw new Error(
      `expected exactly one returned value in ${functionName} (${file}), found ${returned.length}; update the extractor in ${THIS_TEST}`,
    );
  }
  return memberKeys(returned[0], `the object returned by ${functionName}`);
}

function findInlineTypeMembers(text: string, typeName: string, file: string): string[] {
  const alias = theOnlyExport(parseProgram(file, text), 'TSTypeAliasDeclaration', typeName, file);
  const annotation = alias.typeAnnotation as AstNode;
  const literals =
    annotation.type === 'TSTypeLiteral'
      ? [annotation]
      : annotation.type === 'TSIntersectionType'
        ? asArray(annotation.types, `the members of ${typeName}`).map((member) => member as AstNode)
        : [];
  return literals
    .filter((literal) => literal.type === 'TSTypeLiteral')
    .flatMap((literal) => asArray(literal.members, `the literal members of ${typeName}`))
    .map((member, index) => {
      const signature = member as AstNode;
      if ((signature.type !== 'TSPropertySignature' && signature.type !== 'TSMethodSignature') || signature.computed === true) {
        throw new Error(`member ${index + 1} of ${typeName} is ${describeValue(member)}; update the extractor in ${THIS_TEST}`);
      }
      return keyName(signature.key, `member ${index + 1} of ${typeName}`);
    });
}

function collectAstNodes(root: unknown, matches: (node: AstNode) => boolean): AstNode[] {
  const found: AstNode[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const node = value as AstNode;
    if (typeof node.type === 'string' && matches(node)) found.push(node);
    for (const child of Object.values(value)) visit(child);
  };
  visit(root);
  return found;
}

const INVOKE_HELPERS = new Set(['invokeTauri', 'invokeTauriFireAndForget']);

function findInvokedCommands(text: string, file: string): string[] {
  return collectAstNodes(parseProgram(file, text), (node) => node.type === 'CallExpression')
    .filter((node) => {
      const callee = node.callee as AstNode | null | undefined;
      return (
        callee !== null &&
        callee !== undefined &&
        typeof callee === 'object' &&
        callee.type === 'Identifier' &&
        INVOKE_HELPERS.has(callee.name as string)
      );
    })
    .map((node, index) => {
      const [command] = asArray(node.arguments, `the arguments of command call ${index + 1} in ${file}`);
      const literal = command as AstNode | undefined;
      if (literal?.type !== 'Literal' || typeof literal.value !== 'string') {
        throw new Error(`command call ${index + 1} in ${file} does not name its command with a string literal`);
      }
      return literal.value;
    });
}

function listRustSources(directory: string = RUST_SOURCE_DIR): SourceFile[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listRustSources(path);
    return entry.isFile() && entry.name.endsWith('.rs')
      ? [{ file: path, text: readFileSync(path, 'utf8') }]
      : [];
  });
}

function findRegisteredCommands(sources: SourceFile[]): Set<string> {
  const commands = new Set<string>();
  for (const { file, text } of sources) {
    for (const [index, match] of [...text.matchAll(/generate_handler!\[([\s\S]*?)\]/g)].entries()) {
      for (const entry of (match[1] ?? '').split(',')) {
        const name = entry.trim().split('::').at(-1)?.trim() ?? '';
        if (name === '') continue;
        if (!/^[a-z][a-z0-9_]*$/.test(name)) {
          throw new Error(`cannot read the entry "${entry.trim()}" in generate_handler! #${index + 1} of ${file}`);
        }
        commands.add(name);
      }
    }
  }
  return commands;
}

function memberDrift(upstream: string[], shell: string[]): { missing: string[]; extra: string[] } {
  return {
    missing: upstream.filter((member) => !shell.includes(member)),
    extra: shell.filter((member) => !upstream.includes(member)),
  };
}

function callMember(target: object, member: string, ...args: unknown[]): unknown {
  const callable = (target as unknown as Record<string, unknown>)[member];
  if (typeof callable !== 'function') throw new Error(`${member} is not a bridge member`);
  return (callable as (...params: unknown[]) => unknown)(...args);
}

function readBridgeSource(name: string): { file: string; text: string } {
  const file = join(SHELL_BRIDGE_DIR, `${name}.ts`);
  return { file, text: readFileSync(file, 'utf8') };
}

function themeConfig(patch: Partial<PrismThemeConfig> = {}): PrismThemeConfig {
  return { ...DEFAULT_PRISM_THEME_CONFIG, ...patch };
}

describe('static parity with the upstream Electron bridge', () => {
  describe.each(PARITY)('$name', (bridge) => {
    const upstreamFile = join(UPSTREAM_BRIDGE_DIR, `${bridge.name}.ts`);
    const shellFile = join(SHELL_BRIDGE_DIR, `${bridge.name}.ts`);
    const upstreamText = readFileSync(upstreamFile, 'utf8');
    const upstreamMembers = findUpstreamMembers(upstreamText, bridge.name, upstreamFile);
    const shellMembers = findFactoryMembers(readFileSync(shellFile, 'utf8'), bridge.factory, shellFile);

    it('exposes exactly the members upstream exposes', () => {
      expect(upstreamMembers.length, `${upstreamFile} yielded no members`).toBeGreaterThan(0);
      expect(new Set(upstreamMembers).size, 'upstream lists a member twice').toBe(upstreamMembers.length);
      expect(new Set(shellMembers).size, `${bridge.factory} lists a member twice`).toBe(shellMembers.length);
      const drift = memberDrift(upstreamMembers, shellMembers);
      expect(drift.missing, `members upstream exposes that the Rust shell bridge must add`).toEqual([]);
      expect(drift.extra, `members the Rust shell bridge adds without an upstream counterpart`).toEqual([]);
    });

    it('returns its members at runtime in the order it lists them', () => {
      expect(Object.keys(bridge.create())).toEqual(shellMembers);
    });

    it('implements every member the upstream type declares inline', () => {
      const inlineMembers = findInlineTypeMembers(upstreamText, bridge.typeName, upstreamFile);
      expect(inlineMembers.length).toBeGreaterThan(0);
      expect(inlineMembers.filter((member) => !upstreamMembers.includes(member))).toEqual([]);
    });
  });

  it('reports a member added upstream as missing from the Rust shell bridge', () => {
    const upstreamFile = join(UPSTREAM_BRIDGE_DIR, 'windowBridge.ts');
    const anchor = 'export const windowBridge: WindowBridge = {';
    const widened = readFileSync(upstreamFile, 'utf8').replace(anchor, `${anchor} syncProbeMember: true,`);
    expect(widened, 'the probe anchor no longer matches upstream').not.toBe(readFileSync(upstreamFile, 'utf8'));
    const shell = readBridgeSource('windowBridge');
    const drift = memberDrift(findUpstreamMembers(widened, 'windowBridge', upstreamFile), findFactoryMembers(shell.text, 'createWindowBridge', shell.file));
    expect(drift).toEqual({ missing: ['syncProbeMember'], extra: [] });
  });

  it('reports a member added to the Rust shell bridge as lacking an upstream counterpart', () => {
    const shell = readBridgeSource('releaseBridge');
    const anchor = 'return {';
    const widened = shell.text.replace(anchor, `${anchor} shellOnlyMember: async () => undefined,`);
    expect(widened, 'the probe anchor no longer matches the shell bridge').not.toBe(shell.text);
    const upstreamFile = join(UPSTREAM_BRIDGE_DIR, 'releaseBridge.ts');
    const drift = memberDrift(
      findUpstreamMembers(readFileSync(upstreamFile, 'utf8'), 'releaseBridge', upstreamFile),
      findFactoryMembers(widened, 'createReleaseBridge', shell.file),
    );
    expect(drift).toEqual({ missing: [], extra: ['shellOnlyMember'] });
  });
});

describe('static parity: the member extractor', () => {
  it('reads identifier, string and shorthand members in source order', () => {
    const upstream = 'const untouched = {};\nexport const b = { on: () => 1, "quoted": 2, flag };\n';
    expect(findUpstreamMembers(upstream, 'b', 'upstream.ts')).toEqual(['on', 'quoted', 'flag']);
    const shell = 'function helper() {\n  return { nested: true };\n}\nexport function createB(): B {\n  helper();\n  return { x: 1, onMenuAction: (cb) => listen("e", cb) };\n}\n';
    expect(findFactoryMembers(shell, 'createB', 'shell.ts')).toEqual(['x', 'onMenuAction']);
  });

  it('reads the members of a type alias and of an intersection', () => {
    const plain = 'export type B = { on: () => void; "key-ed"?: number };';
    expect(findInlineTypeMembers(plain, 'B', 'plain.ts')).toEqual(['on', 'key-ed']);
    const composed = "import type { Other } from './other';\nexport type B = Other & Omit<More, 'x'> & { first: () => void } & { second: string };";
    expect(findInlineTypeMembers(composed, 'B', 'composed.ts')).toEqual(['first', 'second']);
  });

  it('refuses a spread, which would hide members from the comparison', () => {
    expect(() => findUpstreamMembers('export const b = { on: 1, ...shared };', 'b', 'upstream.ts')).toThrow(
      /member 2 of upstream b is a SpreadElement/,
    );
    expect(() => findFactoryMembers('export function createB(): B {\n  return { ...shared };\n}', 'createB', 'shell.ts')).toThrow(
      /member 1 of the object returned by createB is a SpreadElement/,
    );
  });

  it('refuses computed and numeric keys', () => {
    expect(() => findUpstreamMembers('export const b = { [name]: 1 };', 'b', 'upstream.ts')).toThrow(/computed key/);
    expect(() => findUpstreamMembers('export const b = { 1: "one" };', 'b', 'upstream.ts')).toThrow(/has a Literal as its key/);
  });

  it('refuses an anchor that is missing, renamed, unexported or no longer an object literal', () => {
    expect(() => findUpstreamMembers('export const renamed = { on: 1 };', 'b', 'upstream.ts')).toThrow(
      /expected exactly one exported VariableDeclaration named b in upstream\.ts, found 0/,
    );
    expect(() => findUpstreamMembers('const b = { on: 1 };', 'b', 'upstream.ts')).toThrow(/found 0/);
    expect(() => findUpstreamMembers('export const b = createB();', 'b', 'upstream.ts')).toThrow(/not a ObjectExpression/);
    expect(() => findUpstreamMembers('export const b = { on: 1 };\nexport const b = { off: 2 };', 'b', 'upstream.ts')).toThrow(/found 2/);
    expect(() => findFactoryMembers('export function createB(): B {\n  return createFallback();\n}', 'createB', 'shell.ts')).toThrow(/not a ObjectExpression/);
    expect(() => findFactoryMembers('export function createB(): B {\n  return { a: 1 };\n  return { b: 2 };\n}', 'createB', 'shell.ts')).toThrow(
      /expected exactly one returned value in createB/,
    );
    expect(() => findFactoryMembers('function createB(): B {\n  return {};\n}', 'createB', 'shell.ts')).toThrow(/found 0/);
  });

  it('refuses sources that do not parse', () => {
    expect(() => findUpstreamMembers('export const b = {;', 'b', 'upstream.ts')).toThrow(/upstream\.ts does not parse/);
    expect(() => findInvokedCommands('invokeTauri(', 'shell.ts')).toThrow(/shell\.ts does not parse/);
  });

  it('finds only the first argument of Tauri invoke helpers', () => {
    const shell = [
      "import { invokeTauri, invokeTauriFireAndForget } from './tauriRuntime';",
      'function noise(runtime: { invoke: (cmd: string) => Promise<unknown> }) {',
      "  return runtime.invoke('not_a_command');",
      '}',
      "const sent = invokeTauri('through_state', { id: 1 }, null);",
      "invokeTauriFireAndForget('log_event', { detail: sent });",
    ].join('\n');
    expect(findInvokedCommands(shell, 'shell.ts')).toEqual(['through_state', 'log_event']);
  });
});

describe('static parity with the Rust shell', () => {
  const rustSources = listRustSources();
  const registered = findRegisteredCommands(rustSources);
  const commandFiles = [...PARITY.map((bridge) => bridge.name), 'prismBridge'];

  it('reads the command registry of src-tauri', () => {
    expect(registered.size).toBeGreaterThan(0);
    for (const command of ['window_control', 'capture_screenshot', 'browser_navigate', 'save_runtime_environment']) {
      expect(registered.has(command), `src-tauri registers ${command}`).toBe(true);
    }
  });

  it('names the events the Rust shell emits verbatim', () => {
    const rustText = rustSources.map((source) => source.text).join('\n');
    for (const event of RUST_EMITTED_EVENTS) {
      expect(rustText.includes(`"${event}"`), `src-tauri emits ${event}`).toBe(true);
    }
  });

  it.each(commandFiles)('lets %s invoke only commands that src-tauri answers', (name) => {
    const { file, text } = readBridgeSource(name);
    const invoked = findInvokedCommands(text, file);
    expect(new Set(invoked).size, `${file} invokes no commands`).toBeGreaterThan(0);
    expect(
      invoked.filter((command) => !registered.has(command)),
      `commands ${name} invokes that the Rust shell does not register`,
    ).toEqual([]);
  });
});

describe('tauri runtime', () => {
  let runtime: FakeTauriRuntime;
  const host = globalThis as unknown as Record<string, unknown>;

  beforeEach(() => {
    runtime = createFakeTauriRuntime();
    setTauriRuntimeForTest(runtime);
  });

  afterEach(() => {
    setTauriRuntimeForTest(null);
    delete host['__TAURI__'];
  });

  it('prefers the runtime installed for tests over the injected Tauri global', () => {
    host['__TAURI__'] = { core: { invoke: vi.fn() }, event: { listen: vi.fn() } };
    expect(resolveTauriRuntime()).toBe(runtime);
  });

  it('adopts the injected Tauri global only when invoke and listen are both functions', () => {
    setTauriRuntimeForTest(null);
    const invoke = vi.fn(async () => undefined as never);
    const listen = vi.fn(async () => (): void => {});
    host['__TAURI__'] = { core: { invoke }, event: { listen } };
    expect(resolveTauriRuntime()?.invoke).toBe(invoke);
    expect(resolveTauriRuntime()?.listen).toBe(listen);
    const partialGlobals = [
      { core: { invoke } },
      { event: { listen } },
      { core: {}, event: { listen } },
      { core: { invoke: 'invoke' }, event: { listen } },
      {},
    ];
    for (const partial of partialGlobals) {
      host['__TAURI__'] = partial;
      expect(resolveTauriRuntime(), JSON.stringify(partial)).toBeNull();
    }
  });

  it('returns the fallback while no runtime is present', async () => {
    setTauriRuntimeForTest(null);
    await expect(invokeTauri('get_vibrancy', undefined, true)).resolves.toBe(true);
  });

  it('returns the fallback when the shell rejects the command', async () => {
    runtime.invoke.mockRejectedValueOnce(new Error('command not found'));
    await expect(invokeTauri('get_vibrancy', undefined, true)).resolves.toBe(true);
  });

  it('forwards fire-and-forget commands and swallows their rejection', async () => {
    runtime.invoke.mockRejectedValueOnce(new Error('channel closed'));
    expect(() => invokeTauriFireAndForget('show_window', { focus: true })).not.toThrow();
    await runtime.settle();
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('show_window', { focus: true });
  });

  it('does nothing without a runtime', () => {
    setTauriRuntimeForTest(null);
    expect(() => invokeTauriFireAndForget('show_window')).not.toThrow();
    const off = listenTauriEvent('kimi:menu-action', vi.fn());
    expect(() => off()).not.toThrow();
  });

  it('serves a bridge that was created before the runtime existed once the runtime arrives', async () => {
    setTauriRuntimeForTest(null);
    const bridge = createWindowBridge();
    await expect(bridge.isFullscreen()).resolves.toBe(false);
    setTauriRuntimeForTest(runtime);
    runtime.invoke.mockResolvedValueOnce(true);
    await expect(bridge.isFullscreen()).resolves.toBe(true);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('is_fullscreen', undefined);
  });

  it('stops delivering after unsubscribing and releases the shell listener once', async () => {
    const handler = vi.fn();
    const off = listenTauriEvent<string>('kimi:menu-action', handler);
    await runtime.settle();
    runtime.emit('kimi:menu-action', 'first');
    off();
    off();
    runtime.emit('kimi:menu-action', 'second');
    expect(handler.mock.calls).toEqual([['first']]);
    expect(subscriptionTo(runtime, 'kimi:menu-action').unlisten).toHaveBeenCalledTimes(1);
  });

  it('releases a listener that finishes registering only after unsubscribing', async () => {
    const unlisten = vi.fn<UnlistenFn>();
    const handler = vi.fn();
    let finishRegistration: (unlisten: UnlistenFn) => void = () => {};
    runtime.listen.mockImplementationOnce(
      (_event, listener) =>
        new Promise<UnlistenFn>((resolve) => {
          finishRegistration = (registered) => {
            resolve(registered);
            listener({ event: 'kimi:menu-action', id: 1, payload: 'too late' });
          };
        }),
    );
    const off = listenTauriEvent('kimi:menu-action', handler);
    off();
    expect(unlisten).not.toHaveBeenCalled();
    finishRegistration(unlisten);
    await runtime.settle();
    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps a subscription inert when the shell cannot register it', async () => {
    runtime.listen.mockRejectedValueOnce(new Error('event system unavailable'));
    const handler = vi.fn();
    const off = listenTauriEvent('kimi:menu-action', handler);
    await runtime.settle();
    expect(() => off()).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('windowBridge', () => {
  let runtime: FakeTauriRuntime;
  let bridge: ReturnType<typeof createWindowBridge>;

  beforeEach(() => {
    runtime = createFakeTauriRuntime();
    setTauriRuntimeForTest(runtime);
    bridge = createWindowBridge();
  });

  afterEach(() => {
    setTauriRuntimeForTest(null);
  });

  it.each(['light', 'dark', 'system'] as const)('forwards the %s theme to the shell', async (scheme) => {
    bridge.setTheme(scheme);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('set_theme', { scheme });
    await runtime.settle();
  });

  it.each(['blue', 'Light', 'DARK', '', 'system ', null, undefined, 7])('ignores the invalid theme %j', async (scheme) => {
    bridge.setTheme(scheme as never);
    await runtime.settle();
    expect(runtime.invoke).not.toHaveBeenCalled();
  });

  it('validates the dock icon choice and the locale the same way', async () => {
    bridge.setDockIconChoice('dark');
    bridge.setDockIconChoice('neon' as never);
    bridge.setLocale('zh');
    bridge.setLocale('fr' as never);
    await runtime.settle();
    expect(runtime.invoke.mock.calls).toEqual([
      ['set_dock_icon_choice', { choice: 'dark' }],
      ['set_locale', { locale: 'zh' }],
    ]);
  });

  it('opens the native Windows menu at the requested position', async () => {
    runtime.invoke.mockResolvedValueOnce({ opened: true });
    await expect(bridge.popupWindowsMenu({ id: 'edit', x: 120, y: 48 })).resolves.toEqual({ opened: true });
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('popup_windows_menu', { id: 'edit', x: 120, y: 48 });
  });

  it('reports the menu as not opened when the shell rejects the request', async () => {
    runtime.invoke.mockRejectedValueOnce(new Error('menu unavailable'));
    await expect(bridge.popupWindowsMenu({ id: 'help', x: 0, y: 0 })).resolves.toEqual({ opened: false });
  });

  it('delivers menu actions until the renderer unsubscribes', async () => {
    const onMenuAction = vi.fn<(id: string) => void>();
    const off = bridge.onMenuAction(onMenuAction);
    expect(runtime.listen).toHaveBeenCalledExactlyOnceWith('kimi:menu-action', expect.any(Function));
    await runtime.settle();
    runtime.emit('kimi:shortcut', 'unrelated');
    runtime.emit('kimi:menu-action', 'toggle-sidebar');
    runtime.emit('kimi:menu-action', 'new-chat');
    expect(onMenuAction.mock.calls).toEqual([['toggle-sidebar'], ['new-chat']]);
    off();
    runtime.emit('kimi:menu-action', 'open-settings');
    expect(onMenuAction).toHaveBeenCalledTimes(2);
    expect(subscriptionTo(runtime, 'kimi:menu-action').unlisten).toHaveBeenCalledTimes(1);
  });

  it('releases a menu action subscription made just before unsubscribing', async () => {
    const onMenuAction = vi.fn();
    const off = bridge.onMenuAction(onMenuAction);
    off();
    await runtime.settle();
    runtime.emit('kimi:menu-action', 'new-chat');
    expect(onMenuAction).not.toHaveBeenCalled();
    expect(subscriptionTo(runtime, 'kimi:menu-action').unlisten).toHaveBeenCalledTimes(1);
  });

  it('delivers tray session picks only for usable session ids', async () => {
    const onTraySelectSession = vi.fn<(sessionId: string) => void>();
    const off = bridge.onTraySelectSession(onTraySelectSession);
    expect(runtime.listen).toHaveBeenCalledExactlyOnceWith('kimi:tray-select-session', expect.any(Function));
    await runtime.settle();
    runtime.emit('kimi:tray-select-session', 'session-1');
    runtime.emit('kimi:tray-select-session', '');
    runtime.emit('kimi:tray-select-session', 42);
    runtime.emit('kimi:tray-select-session', null);
    runtime.emit('kimi:tray-select-session', 'session-2');
    expect(onTraySelectSession.mock.calls).toEqual([['session-1'], ['session-2']]);
    off();
    runtime.emit('kimi:tray-select-session', 'session-3');
    expect(onTraySelectSession).toHaveBeenCalledTimes(2);
    expect(subscriptionTo(runtime, 'kimi:tray-select-session').unlisten).toHaveBeenCalledTimes(1);
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ] as const)('answers a quit prompt with continueSessions %s as %s', async (continueSessions, expected) => {
    await expect(bridge.respondQuitConfirm('quit', 41, continueSessions)).resolves.toBeUndefined();
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('respond_quit_confirm', {
      choice: 'quit',
      requestId: 41,
      continueSessions: expected,
    });
  });

  it('resolves the quit answer even when the shell rejects it', async () => {
    runtime.invoke.mockRejectedValueOnce(new Error('window gone'));
    await expect(bridge.respondQuitConfirm('cancel', 9, false)).resolves.toBeUndefined();
  });

  it('hands the renderer complete quit details and only known block reasons', async () => {
    const onQuitConfirm = vi.fn<(requestId: number, reasons: QuitBlockReason[], details: QuitConfirmDetails) => void>();
    const off = bridge.onQuitConfirm(onQuitConfirm);
    await runtime.settle();
    runtime.emit('kimi:quit-confirm', { requestId: 41 });
    runtime.emit('kimi:quit-confirm', {
      requestId: 42,
      reasons: ['busy', 'unknown-reason', 'remote-control'],
      details: { purpose: 'update', sessionTitles: ['Refactor bridge', 7, 'Fix tray'] },
    });
    runtime.emit('kimi:quit-confirm', { requestId: 'abc', reasons: ['busy'] });
    runtime.emit('kimi:quit-confirm', { requestId: 1.5 });
    expect(onQuitConfirm.mock.calls).toEqual([
      [41, [], { purpose: 'quit', sessionTitles: [] }],
      [42, ['busy', 'remote-control'], { purpose: 'update', sessionTitles: ['Refactor bridge', 'Fix tray'] }],
    ]);
    off();
  });

  it.each([
    ['onShortcut', 'kimi:shortcut', 'screenshot', ['screenshot']],
    ['onMenuAction', 'kimi:menu-action', 'new-chat', ['new-chat']],
    ['onFullscreenChanged', 'kimi:fullscreen-changed', true, [true]],
    ['onFullscreenChanged', 'kimi:fullscreen-changed', 'true', [false]],
    ['onFullscreenChanged', 'kimi:fullscreen-changed', 1, [false]],
    ['onLaunchAction', 'kimi:launch-action', { action: 'open-session', sessionId: 's1' }, [{ action: 'open-session', sessionId: 's1' }]],
    ['onDeepLinkAuth', 'kimi:deep-link-auth', null, []],
  ] as const)('wires %s to the shell event %s', async (member, event, payload, expected) => {
    const handler = vi.fn();
    callMember(bridge, member, handler);
    await runtime.settle();
    runtime.emit('kimi:unrelated', 'noise');
    runtime.emit(event, payload);
    expect(handler.mock.calls).toEqual([expected]);
    expect(subscriptionTo(runtime, event).unlisten).not.toHaveBeenCalled();
  });

  it.each([
    { member: 'setOnboarded', args: [], command: 'set_onboarded', payload: undefined },
    {
      member: 'setTrayAttention',
      args: [{ unread: 1, approvals: 0, questions: 0, items: [], recentItems: [] }],
      command: 'set_tray_attention',
      payload: { attention: { unread: 1, approvals: 0, questions: 0, items: [], recentItems: [] } },
    },
    {
      member: 'setMenuShortcuts',
      args: [{ 'toggle-sidebar': 'CommandOrControl+B', find: null }],
      command: 'set_menu_shortcuts',
      payload: { bindings: { 'toggle-sidebar': 'CommandOrControl+B', find: null } },
    },
    { member: 'setMenuSuspended', args: [true], command: 'set_menu_suspended', payload: { suspended: true } },
    { member: 'setTerminalMenuFocus', args: [false], command: 'set_terminal_menu_focus', payload: { focused: false } },
    { member: 'showWindow', args: [], command: 'show_window', payload: undefined },
    { member: 'hideWindow', args: [], command: 'hide_window', payload: undefined },
    { member: 'showSelectionContextMenu', args: ['selected text'], command: 'show_selection_context_menu', payload: { selectionText: 'selected text' } },
    {
      member: 'setJumpList',
      args: [[{ name: 'api', root: 'C:/work/api' }]],
      command: 'set_jump_list',
      payload: { workspaces: [{ name: 'api', root: 'C:/work/api' }] },
    },
    { member: 'setVibrancy', args: [false], command: 'set_vibrancy', payload: { enabled: false } },
  ] satisfies CommandCase[])('sends $command for $member without waiting', async ({ member, args, command, payload }) => {
    expect(callMember(bridge, member, ...args)).toBeUndefined();
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith(command, payload);
    await runtime.settle();
  });

  it.each([
    { member: 'isFullscreen', args: [], command: 'is_fullscreen', payload: undefined, shellReply: true },
    { member: 'getVibrancy', args: [], command: 'get_vibrancy', payload: undefined, shellReply: false },
    {
      member: 'setGlobalShortcut',
      args: ['screenshot', 'CommandOrControl+Shift+S'],
      command: 'set_global_shortcut',
      payload: { action: 'screenshot', binding: 'CommandOrControl+Shift+S' },
      shellReply: { ok: true },
    },
    { member: 'setGlobalShortcutSuspended', args: [true], command: 'set_global_shortcut_suspended', payload: { suspended: true }, shellReply: true },
    { member: 'setLinuxNativeTitleBar', args: [true], command: 'set_linux_native_titlebar', payload: { enabled: true }, shellReply: { status: 'cancelled' } },
    { member: 'respondQuitConfirm', args: ['cancel', 9, true], command: 'respond_quit_confirm', payload: { choice: 'cancel', requestId: 9, continueSessions: true }, shellReply: undefined },
  ] satisfies CommandCase[])('awaits $command for $member and returns what the shell answered', async ({ member, args, command, payload, shellReply }) => {
    runtime.invoke.mockResolvedValueOnce(shellReply);
    await expect(callMember(bridge, member, ...args)).resolves.toEqual(shellReply);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith(command, payload);
  });
});

describe('systemBridge', () => {
  let runtime: FakeTauriRuntime;
  let bridge: ReturnType<typeof createSystemBridge>;

  beforeEach(() => {
    runtime = createFakeTauriRuntime();
    setTauriRuntimeForTest(runtime);
    bridge = createSystemBridge();
  });

  afterEach(() => {
    setTauriRuntimeForTest(null);
  });

  it('always offers screenshots on the Windows shell', () => {
    expect(bridge.isScreenshotSupported()).toBe(true);
  });

  describe('captureScreenshot', () => {
    it('turns the PNG byte array into a Uint8Array', async () => {
      runtime.invoke.mockResolvedValueOnce({
        status: 'ok',
        pngBytes: [137, 80, 78, 71, 13, 10, 26, 10],
        comment: 'selected region',
        captureId: 'capture-1',
      });
      const result = await bridge.captureScreenshot();
      expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('capture_screenshot', undefined);
      expect(result).toStrictEqual({
        status: 'ok',
        pngBytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        comment: 'selected region',
        captureId: 'capture-1',
      });
    });

    it('fills in an empty comment and capture id', async () => {
      runtime.invoke.mockResolvedValueOnce({ status: 'ok', pngBytes: [] });
      await expect(bridge.captureScreenshot()).resolves.toStrictEqual({
        status: 'ok',
        pngBytes: new Uint8Array(),
        comment: '',
        captureId: '',
      });
    });

    it.each(['completed', 'cancelled', 'denied'] as const)('passes the %s outcome through without bytes', async (status) => {
      runtime.invoke.mockResolvedValueOnce({ status, pngBytes: [1], comment: 'ignored' });
      await expect(bridge.captureScreenshot()).resolves.toStrictEqual({ status });
    });

    it.each([
      [{ status: 'error', reason: 'display is locked', captureId: 'capture-2' }, { status: 'error', reason: 'display is locked', captureId: 'capture-2' }],
      [{ status: 'error' }, { status: 'error', reason: 'capture failed', captureId: undefined }],
      [{ status: 'error', reason: 7, captureId: 'capture-3' }, { status: 'error', reason: 'capture failed', captureId: 'capture-3' }],
      [{ status: 'ok' }, { status: 'error', reason: 'capture failed', captureId: undefined }],
      [{ status: 'ok', pngBytes: 'not-bytes' }, { status: 'error', reason: 'capture failed', captureId: undefined }],
      [{ status: 'paused', reason: 'window obscured' }, { status: 'error', reason: 'window obscured', captureId: undefined }],
    ])('turns the unexpected payload %j into %j', async (payload, expected) => {
      runtime.invoke.mockResolvedValueOnce(payload);
      await expect(bridge.captureScreenshot()).resolves.toStrictEqual(expected);
    });

    it('reports an error result instead of throwing when the shell answers without a payload', async () => {
      runtime.invoke.mockResolvedValueOnce(null);
      const result = await bridge.captureScreenshot();
      expect(result.status).toBe('error');
      expect(result.status === 'error' && typeof result.reason === 'string' && result.reason.length > 0).toBe(true);
    });

    it('reports the missing runtime as an error result', async () => {
      runtime.invoke.mockRejectedValueOnce(new Error('command not found'));
      const result = await bridge.captureScreenshot();
      expect(result.status).toBe('error');
      expect(result).toMatchObject({ status: 'error', reason: 'runtime unavailable' });
    });

    it('hands the hotkey capture to the renderer normalized the same way', async () => {
      const onScreenshotHotkeyResult = vi.fn<(result: Awaited<ReturnType<typeof bridge.captureScreenshot>>) => void>();
      const off = bridge.onScreenshotHotkeyResult(onScreenshotHotkeyResult);
      const onScreenshotHotkey = vi.fn();
      const stopHotkey = bridge.onScreenshotHotkey(onScreenshotHotkey);
      await runtime.settle();
      runtime.emit('kimi:screenshot-hotkey', null);
      runtime.emit('kimi:screenshot-hotkey-result', { status: 'ok', pngBytes: [1, 2, 3] });
      runtime.emit('kimi:screenshot-hotkey-result', { status: 'cancelled' });
      expect(onScreenshotHotkey.mock.calls).toEqual([[]]);
      expect(onScreenshotHotkeyResult.mock.calls).toEqual([
        [{ status: 'ok', pngBytes: new Uint8Array([1, 2, 3]), comment: '', captureId: '' }],
        [{ status: 'cancelled' }],
      ]);
      off();
      stopHotkey();
    });
  });

  describe('collectFeedbackDiagnostics', () => {
    it('turns the archive byte array into an ArrayBuffer matching upstream FeedbackDiagnosticsArchive', async () => {
      runtime.invoke.mockResolvedValueOnce({
        bytes: [80, 75, 5, 6],
        filename: 'kimi-code-diagnostics.zip',
        mimeType: 'application/zip',
        size: 4,
      });
      const archive = await bridge.collectFeedbackDiagnostics();
      expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('collect_feedback_diagnostics', undefined);
      expect(archive.bytes).toBeInstanceOf(ArrayBuffer);
      expect(new Uint8Array(archive.bytes)).toEqual(new Uint8Array([80, 75, 5, 6]));
    });

    it('hands back an empty archive when the shell has nothing to collect', async () => {
      runtime.invoke.mockResolvedValueOnce(null);
      const archive = await bridge.collectFeedbackDiagnostics();
      expect(archive.bytes).toBeInstanceOf(ArrayBuffer);
      expect(archive.bytes.byteLength).toBe(0);
    });

    it('hands the renderer an archive whose bytes it can attach to feedback', async () => {
      runtime.invoke.mockResolvedValueOnce({ bytes: [80, 75, 5, 6], filename: 'kimi-code-diagnostics.zip' });
      const archive = await bridge.collectFeedbackDiagnostics();
      const attachment = new File([archive.bytes], 'diagnostics.zip', { type: 'application/zip' });
      expect(attachment.size).toBe(4);
    });

    it('names the archive with the fileName the renderer attaches', async () => {
      runtime.invoke.mockResolvedValueOnce({ bytes: [80, 75, 5, 6], filename: 'kimi-code-diagnostics.zip', mimeType: 'application/zip', size: 4 });
      const { fileName } = await bridge.collectFeedbackDiagnostics();
      expect(fileName).toBe('kimi-code-diagnostics.zip');
    });
  });

  describe('native terminals', () => {
    it('creates a native terminal through the shell and returns its identity', async () => {
      runtime.invoke.mockResolvedValueOnce({ id: 'term-1', shell: 'pwsh', cwd: 'C:/work' });
      await expect(bridge.createNativeTerminal({ cwd: 'C:/work', cols: 120, rows: 40 })).resolves.toEqual({
        id: 'term-1',
        shell: 'pwsh',
        cwd: 'C:/work',
      });
      expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('create_native_terminal', {
        opts: { cwd: 'C:/work', cols: 120, rows: 40 },
      });
    });

    it('sends an empty option set when the caller gives none', async () => {
      runtime.invoke.mockResolvedValueOnce({ id: 'term-2', shell: 'pwsh', cwd: 'C:/home' });
      await bridge.createNativeTerminal();
      expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('create_native_terminal', { opts: {} });
    });

    it.each([null, new Error('pty exhausted')] as const)('rejects when the shell cannot create the terminal (%j)', async (answer) => {
      if (answer instanceof Error) runtime.invoke.mockRejectedValueOnce(answer);
      else runtime.invoke.mockResolvedValueOnce(answer);
      await expect(bridge.createNativeTerminal()).rejects.toThrow();
    });

    it('feeds, resizes and closes terminals through the shell', async () => {
      bridge.nativeTerminalInput('term-1', 'ls\r');
      bridge.nativeTerminalResize('term-1', 132, 43);
      bridge.closeNativeTerminal('term-1');
      await runtime.settle();
      expect(runtime.invoke.mock.calls).toEqual([
        ['native_terminal_input', { id: 'term-1', data: 'ls\r' }],
        ['native_terminal_resize', { id: 'term-1', cols: 132, rows: 43 }],
        ['close_native_terminal', { id: 'term-1' }],
      ]);
    });

    it('delivers terminal output until the renderer unsubscribes', async () => {
      const onNativeTerminalOutput = vi.fn<(id: string, data: string) => void>();
      const off = bridge.onNativeTerminalOutput(onNativeTerminalOutput);
      expect(runtime.listen).toHaveBeenCalledExactlyOnceWith('kimi:terminal-output', expect.any(Function));
      await runtime.settle();
      runtime.emit('kimi:terminal-exit', { id: 'term-1', exitCode: 0 });
      runtime.emit('kimi:terminal-output', { id: 'term-1', data: '$ ' });
      runtime.emit('kimi:terminal-output', { id: 'term-2', data: 'ps' });
      expect(onNativeTerminalOutput.mock.calls).toEqual([
        ['term-1', '$ '],
        ['term-2', 'ps'],
      ]);
      off();
      runtime.emit('kimi:terminal-output', { id: 'term-1', data: 'ignored' });
      expect(onNativeTerminalOutput).toHaveBeenCalledTimes(2);
      expect(subscriptionTo(runtime, 'kimi:terminal-output').unlisten).toHaveBeenCalledTimes(1);
    });

    it('ignores terminal output that lacks an id or text', async () => {
      const onNativeTerminalOutput = vi.fn<(id: string, data: string) => void>();
      bridge.onNativeTerminalOutput(onNativeTerminalOutput);
      await runtime.settle();
      runtime.emit('kimi:terminal-output', { id: 7, data: 'no id' });
      runtime.emit('kimi:terminal-output', { id: 'term-1', data: 42 });
      runtime.emit('kimi:terminal-output', { data: 'orphan' });
      runtime.emit('kimi:terminal-output', 'term-1');
      expect(onNativeTerminalOutput).not.toHaveBeenCalled();
    });

    it('reports terminal exits with the numeric exit code or null', async () => {
      const onNativeTerminalExit = vi.fn<(id: string, exitCode: number | null) => void>();
      const off = bridge.onNativeTerminalExit(onNativeTerminalExit);
      expect(runtime.listen).toHaveBeenCalledExactlyOnceWith('kimi:terminal-exit', expect.any(Function));
      await runtime.settle();
      runtime.emit('kimi:terminal-exit', { id: 'term-1', exitCode: 130 });
      runtime.emit('kimi:terminal-exit', { id: 'term-2', exitCode: '0' });
      runtime.emit('kimi:terminal-exit', { id: 'term-3' });
      expect(onNativeTerminalExit.mock.calls).toEqual([
        ['term-1', 130],
        ['term-2', null],
        ['term-3', null],
      ]);
      off();
      runtime.emit('kimi:terminal-exit', { id: 'term-4', exitCode: 1 });
      expect(onNativeTerminalExit).toHaveBeenCalledTimes(3);
      expect(subscriptionTo(runtime, 'kimi:terminal-exit').unlisten).toHaveBeenCalledTimes(1);
    });
  });

  it('reads the path that Electron-style file objects carry', () => {
    expect(bridge.getPathForFile(Object.assign(new File(['notes'], 'notes.txt'), { path: 'C:/Users/me/notes.txt' }))).toBe(
      'C:/Users/me/notes.txt',
    );
    expect(bridge.getPathForFile(new File(['notes'], 'notes.txt'))).toBeNull();
    expect(bridge.getPathForFile(Object.assign(new File(['notes'], 'notes.txt'), { path: '' }))).toBeNull();
  });

  it.each([
    {
      member: 'setPreventSystemSleep',
      args: ['prevent-display-sleep'],
      command: 'set_prevent_system_sleep',
      payload: { mode: 'prevent-display-sleep' },
      shellReply: { system: 'prevent-display-sleep', lid: true, lidSupported: true },
    },
    {
      member: 'setPreventLidSleep',
      args: [false],
      command: 'set_prevent_lid_sleep',
      payload: { enabled: false },
      shellReply: { system: 'allow-sleep', lid: false, lidSupported: true },
    },
    { member: 'getPreventSystemSleep', args: [], command: 'get_prevent_system_sleep', payload: undefined, shellReply: true },
    {
      member: 'getPreventSleepState',
      args: [],
      command: 'get_prevent_sleep_state',
      payload: undefined,
      shellReply: { system: 'prevent-app-suspension', lid: false, lidSupported: true },
    },
    { member: 'openExternal', args: ['https://example.com/docs'], command: 'open_external', payload: { url: 'https://example.com/docs' }, shellReply: undefined },
    { member: 'writeClipboardText', args: ['copied'], command: 'write_clipboard_text', payload: { text: 'copied' }, shellReply: true },
    { member: 'updateServerCredential', args: ['token-1'], command: 'update_server_credential', payload: { token: 'token-1' }, shellReply: undefined },
    { member: 'inspectNativeTerminals', args: [['term-1', 'term-2']], command: 'inspect_native_terminals', payload: { ids: ['term-1', 'term-2'] }, shellReply: [] },
    {
      member: 'listOpenInApps',
      args: ['C:/notes.txt'],
      command: 'list_open_in_apps_cmd',
      payload: { filePath: 'C:/notes.txt' },
      shellReply: [{ id: 'vscode', label: 'Visual Studio Code' }],
    },
    {
      member: 'openInApp',
      args: ['vscode', 'C:/notes.txt'],
      command: 'open_in_app_cmd',
      payload: { appId: 'vscode', path: 'C:/notes.txt' },
      shellReply: { ok: true },
    },
    {
      member: 'openRemoteInApp',
      args: [{ appId: 'vscode', host: 'dev@sample-box', path: '/srv/notes.md', line: 3 }],
      command: 'open_remote_in_app',
      payload: { appId: 'vscode', host: 'dev@sample-box', path: '/srv/notes.md', line: 3, isDirectory: null },
      shellReply: { ok: true },
    },
    {
      member: 'saveFile',
      args: [{ defaultName: 'report.txt', bytes: new Uint8Array([1, 2, 3]), mimeType: 'text/plain' }],
      command: 'save_file',
      payload: { defaultName: 'report.txt', bytes: [1, 2, 3], mimeType: 'text/plain' },
      shellReply: { saved: true, fileName: 'report.txt' },
    },
    {
      member: 'showOpenDialog',
      args: [{ title: 'Open workspace', properties: ['openDirectory'] }],
      command: 'show_open_dialog',
      payload: { opts: { title: 'Open workspace', properties: ['openDirectory'] } },
      shellReply: { canceled: false, filePaths: ['C:/work'] },
    },
    {
      member: 'showSaveDialog',
      args: [{ title: 'Export' }],
      command: 'show_save_dialog',
      payload: { opts: { title: 'Export' } },
      shellReply: { canceled: false, filePath: 'C:/out.json' },
    },
    {
      member: 'fetchProviderModels',
      args: [{ url: 'https://api.example.com/models', headers: { Authorization: 'Bearer token' }, timeoutMs: 5000 }],
      command: 'fetch_provider_models',
      payload: { request: { url: 'https://api.example.com/models', headers: { Authorization: 'Bearer token' }, timeoutMs: 5000 } },
      shellReply: { ok: true, status: 200, body: '[]' },
    },
    {
      member: 'log',
      args: ['warn', 'renderer stalled', { view: 'chat' }],
      command: 'renderer_log',
      payload: { level: 'warn', message: 'renderer stalled', detail: { view: 'chat' } },
    },
    { member: 'reportStartupMilestone', args: ['boot-stage', 'server'], command: 'report_startup_milestone', payload: { milestone: 'boot-stage', stage: 'server' } },
    { member: 'reportStartupMilestone', args: ['ui-ready'], command: 'report_startup_milestone', payload: { milestone: 'ui-ready', stage: null } },
    { member: 'track', args: ['chat.sent', { turns: 1 }], command: 'track_event', payload: { event: 'chat.sent', properties: { turns: 1 } } },
    { member: 'track', args: ['chat.sent'], command: 'track_event', payload: { event: 'chat.sent', properties: null } },
  ] satisfies CommandCase[])('sends $command for $member with the payload the shell expects', async ({ member, args, command, payload, shellReply }) => {
    if (shellReply !== undefined) runtime.invoke.mockResolvedValueOnce(shellReply);
    const result = await callMember(bridge, member, ...args);
    expect(result).toEqual(shellReply);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith(command, payload);
    await runtime.settle();
  });
});

describe('releaseBridge', () => {
  let runtime: FakeTauriRuntime;
  let bridge: ReturnType<typeof createReleaseBridge>;

  beforeEach(() => {
    runtime = createFakeTauriRuntime();
    setTauriRuntimeForTest(runtime);
    bridge = createReleaseBridge();
  });

  afterEach(() => {
    setTauriRuntimeForTest(null);
  });

  it('saves the runtime environment and returns the verdict of the shell', async () => {
    const saved = {
      status: 'saved',
      restarting: false,
      state: { available: true, enabled: true, overrides: { KIMI_CODE_BASE_URL: 'http://127.0.0.1:8045' }, appliedEnabled: true, appliedOverrides: {} },
    };
    runtime.invoke.mockResolvedValueOnce(saved);
    const input = { enabled: true, rawJson: '{"KIMI_CODE_BASE_URL":"http://127.0.0.1:8045"}' };
    await expect(bridge.saveRuntimeEnvironment(input)).resolves.toEqual(saved);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('save_runtime_environment', {
      enabled: true,
      rawJson: '{"KIMI_CODE_BASE_URL":"http://127.0.0.1:8045"}',
    });
  });

  it('reports the runtime environment as unavailable when the shell rejects the save', async () => {
    runtime.invoke.mockRejectedValueOnce(new Error('config file is locked'));
    await expect(bridge.saveRuntimeEnvironment({ enabled: false, rawJson: '' })).resolves.toEqual({ status: 'unavailable' });
  });

  it('passes the update status reported by the shell through', async () => {
    const status = { state: 'downloading', version: '1.9.0', percent: 42 };
    runtime.invoke.mockResolvedValueOnce(status);
    await expect(bridge.getUpdateStatus()).resolves.toEqual(status);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('get_update_status', undefined);
  });

  it('reads the remote control restore state', async () => {
    runtime.invoke.mockResolvedValueOnce({ restoreEnabled: true, previousEnabled: false });
    await expect(bridge.getRemoteControlRestoreState()).resolves.toEqual({ restoreEnabled: true, previousEnabled: false });
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('get_remote_control_restore_state', undefined);
  });

  it('writes only the restore fields the caller patched', async () => {
    await expect(bridge.setRemoteControlRestoreState({ previousEnabled: true })).resolves.toBeUndefined();
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('set_remote_control_restore_state', {
      restoreEnabled: undefined,
      previousEnabled: true,
    });
  });

  it.each([
    { member: 'checkForUpdates', args: [], command: 'check_for_updates', payload: undefined, shellReply: { outcome: 'available', version: '1.9.0' } },
    { member: 'getUpdateAutoDownload', args: [], command: 'get_update_auto_download', payload: undefined, shellReply: false },
    { member: 'getCanaryInfo', args: [], command: 'get_canary_info', payload: undefined, shellReply: { enabled: true, isCanaryBuild: true, isRealCanaryBuild: false } },
    { member: 'canaryImportStableSettings', args: [], command: 'canary_import_stable_settings', payload: undefined, shellReply: { status: 'no-stable-data' } },
    {
      member: 'getPrPreviewState',
      args: [],
      command: 'get_pr_preview_state',
      payload: undefined,
      shellReply: { available: true, hostVersion: '1.9.0', active: { pr: 7 }, lastRollback: null, update: null },
    },
    {
      member: 'getRuntimeEnvironmentState',
      args: [],
      command: 'get_runtime_environment_state',
      payload: undefined,
      shellReply: { available: true, enabled: true, overrides: { A: '1' }, appliedEnabled: true, appliedOverrides: { A: '1' } },
    },
    { member: 'downloadUpdate', args: [], command: 'download_update', payload: undefined, shellReply: undefined },
    { member: 'installUpdate', args: [], command: 'install_update', payload: undefined, shellReply: undefined },
    { member: 'setUpdateAutoDownload', args: [true], command: 'set_update_auto_download', payload: { enabled: true }, shellReply: undefined },
  ] satisfies CommandCase[])('answers $member from $command', async ({ member, args, command, payload, shellReply }) => {
    runtime.invoke.mockResolvedValueOnce(shellReply);
    await expect(callMember(bridge, member, ...args)).resolves.toEqual(shellReply);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith(command, payload);
  });

  it('delivers update status events until the renderer unsubscribes', async () => {
    const onUpdateStatus = vi.fn<(status: { state: string }) => void>();
    const off = bridge.onUpdateStatus(onUpdateStatus);
    expect(runtime.listen).toHaveBeenCalledExactlyOnceWith('kimi:update-status', expect.any(Function));
    await runtime.settle();
    runtime.emit('kimi:update-status', { state: 'available', version: '1.9.0' });
    off();
    runtime.emit('kimi:update-status', { state: 'error' });
    expect(onUpdateStatus.mock.calls).toEqual([[{ state: 'available', version: '1.9.0' }]]);
    expect(subscriptionTo(runtime, 'kimi:update-status').unlisten).toHaveBeenCalledTimes(1);
  });

  it('drops a remote control restore notification onto its callback without a payload', async () => {
    const onRemoteControlRestoreFinished = vi.fn();
    const off = bridge.onRemoteControlRestoreFinished(onRemoteControlRestoreFinished);
    await runtime.settle();
    runtime.emit('kimi:remote-control-restore-finished', { ignored: true });
    expect(onRemoteControlRestoreFinished.mock.calls).toEqual([[]]);
    off();
  });
});

describe('browserBridge', () => {
  let runtime: FakeTauriRuntime;
  let bridge: ReturnType<typeof createBrowserBridge>;

  beforeEach(() => {
    runtime = createFakeTauriRuntime();
    setTauriRuntimeForTest(runtime);
    bridge = createBrowserBridge();
  });

  afterEach(() => {
    setTauriRuntimeForTest(null);
  });

  it('does not advertise the native overlay host', () => {
    expect(bridge.browserOverlaySupported).toBe(false);
  });

  it('navigates through the compat browser and returns its new state', async () => {
    const state = { url: 'https://example.com/', title: 'Example', loading: false, canGoBack: true, canGoForward: false };
    runtime.invoke.mockResolvedValueOnce(state);
    await expect(bridge.browserNavigate('browser-1', 'example.com')).resolves.toEqual(state);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('browser_navigate', { browserId: 'browser-1', address: 'example.com' });
  });

  it('answers with an empty state when the shell cannot navigate', async () => {
    runtime.invoke.mockRejectedValueOnce(new Error('webview gone'));
    await expect(bridge.browserNavigate('browser-1', 'example.com')).resolves.toEqual({ ...EMPTY_BROWSER_STATE });
  });

  it('updates a site permission and returns the site record', async () => {
    const site = {
      origin: 'https://example.com',
      lastVisitedAt: 1700000000000,
      permissions: { camera: 'allow' },
      autoplay: 'default',
      sound: 'default',
      cookieCount: 3,
    };
    runtime.invoke.mockResolvedValueOnce(site);
    const result = await bridge.browserSetSitePermission('https://example.com', 'camera', 'allow');
    expect(result).toEqual(site);
    expect(asBrowserSiteInfo(result)).not.toBeNull();
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('browser_set_site_permission', {
      origin: 'https://example.com',
      permission: 'camera',
      setting: 'allow',
    });
  });

  it('answers with a schema-valid default site record when the shell rejects the permission change', async () => {
    runtime.invoke.mockRejectedValueOnce(new Error('site store unavailable'));
    const fallback = await bridge.browserSetSitePermission('https://example.com', 'camera', 'allow');
    expect(fallback).toEqual({
      origin: 'https://example.com',
      lastVisitedAt: 0,
      permissions: {},
      autoplay: 'default',
      sound: 'default',
      cookieCount: 0,
    });
    expect(asBrowserSiteInfo(fallback)).not.toBeNull();
  });

  it('returns schema-valid browser data snapshots and wires settings commands', async () => {
    const expected = {
      ...createDefaultBrowserData(),
      agentDownloads: { path: 'C:\\Users\\demo\\Downloads', custom: false, fallback: false, access: 'granted' as const },
    };

    runtime.invoke.mockResolvedValueOnce(expected);
    const data = await bridge.browserGetData();
    expect(isBrowserDataSnapshot(data)).toBe(true);
    expect(data).toEqual(expected);
    expect(runtime.invoke).toHaveBeenCalledWith('browser_get_data', undefined);

    runtime.invoke.mockResolvedValueOnce(expected);
    await expect(bridge.browserChooseAgentDownloadDirectory()).resolves.toEqual(expected);
    expect(runtime.invoke).toHaveBeenCalledWith('browser_choose_agent_download_directory', undefined);

    runtime.invoke.mockResolvedValueOnce(expected);
    await expect(bridge.browserCheckDownloadsAccess()).resolves.toEqual(expected);
    expect(runtime.invoke).toHaveBeenCalledWith('browser_check_downloads_access', undefined);

    runtime.invoke.mockResolvedValueOnce(expected);
    await expect(bridge.browserClearHistory()).resolves.toEqual(expected);
    expect(runtime.invoke).toHaveBeenCalledWith('browser_clear_history', undefined);
  });

  it('normalizes legacy or malformed browser data payloads into a valid BrowserDataSnapshot', async () => {
    runtime.invoke.mockResolvedValueOnce({
      preferences: {
        allowLocalPages: false,
        agentDownloadDirectory: null,
        agentDownloadsAccess: 'prompt',
      },
      historyCount: 0,
      downloadCount: 0,
      siteCount: 0,
    });
    const normalized = await bridge.browserGetData();
    expect(isBrowserDataSnapshot(normalized)).toBe(true);
    expect(normalized.history).toEqual([]);
    expect(normalized.preferences.userAgentPresets).toEqual([]);
    expect(normalized.preferences.customUserAgent).toBeNull();
    expect(normalized.defaultUserAgent.length).toBeGreaterThan(0);
  });

  it('restores the browser panel sessions saved by the shell', async () => {
    const sessions = [{ sessionId: 's1', tabs: [{ browserId: 'browser-1', title: 'Example' }], activeBrowserId: 'browser-1', visible: true }];
    runtime.invoke.mockResolvedValueOnce(sessions);
    await expect(bridge.browserGetSessions()).resolves.toEqual(sessions);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('browser_get_sessions', undefined);
  });

  it('persists the browser panel sessions', async () => {
    const sessions = [{ sessionId: 's1', tabs: [], activeBrowserId: null, visible: false }];
    await expect(bridge.browserSaveSessions(sessions)).resolves.toBeUndefined();
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('browser_save_sessions', { sessions });
  });

  it('resolves even when the shell cannot persist the browser panel sessions', async () => {
    runtime.invoke.mockRejectedValueOnce(new Error('session store unavailable'));
    await expect(bridge.browserSaveSessions([])).resolves.toBeUndefined();
  });
});

describe('prismBridge', () => {
  let runtime: FakeTauriRuntime;
  let bridge: PrismDesktopExtension;

  beforeEach(() => {
    runtime = createFakeTauriRuntime();
    setTauriRuntimeForTest(runtime);
    bridge = createPrismBridge();
  });

  afterEach(() => {
    setTauriRuntimeForTest(null);
  });

  it('reads the theme the shell persisted', async () => {
    const persisted = themeConfig({ variant: 'nocturne', glassOpacity: 0.64 });
    runtime.invoke.mockResolvedValueOnce(persisted);
    await expect(bridge.getThemeConfig()).resolves.toEqual(persisted);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('get_prism_theme', undefined);
  });

  it('saves a theme patch and returns the config the shell kept', async () => {
    const saved = themeConfig({ variant: 'moonlight', glassOpacity: 0.7 });
    runtime.invoke.mockResolvedValueOnce(saved);
    await expect(bridge.updateThemeConfig({ variant: 'moonlight', glassOpacity: 0.7 })).resolves.toEqual(saved);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('update_prism_theme', {
      patch: { variant: 'moonlight', glassOpacity: 0.7 },
    });
  });

  it.each(['minimize', 'toggle-maximize', 'close', 'is-maximized'] as const)('drives the window with %s', async (action) => {
    runtime.invoke.mockResolvedValueOnce(action === 'is-maximized');
    await expect(bridge.windowControl(action)).resolves.toBe(action === 'is-maximized');
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('window_control', { action });
  });

  it('delivers theme updates until the renderer unsubscribes', async () => {
    const onThemeUpdated = vi.fn<(config: PrismThemeConfig) => void>();
    const off = bridge.onThemeUpdated(onThemeUpdated);
    expect(runtime.listen).toHaveBeenCalledExactlyOnceWith('prism:theme-updated', expect.any(Function));
    await runtime.settle();
    const updated = themeConfig({ variant: 'classic' });
    runtime.emit('prism:theme-updated', updated);
    off();
    runtime.emit('prism:theme-updated', themeConfig({ variant: 'nocturne' }));
    expect(onThemeUpdated.mock.calls).toEqual([[updated]]);
    expect(subscriptionTo(runtime, 'prism:theme-updated').unlisten).toHaveBeenCalledTimes(1);
  });

  it('toggles the atelier without handing the menu payload to the renderer', async () => {
    const onToggleAtelier = vi.fn<() => void>();
    const off = bridge.onToggleAtelier(onToggleAtelier);
    expect(runtime.listen).toHaveBeenCalledExactlyOnceWith('prism:toggle-atelier', expect.any(Function));
    await runtime.settle();
    runtime.emit('prism:toggle-atelier', true);
    expect(onToggleAtelier.mock.calls).toEqual([[]]);
    off();
  });

  it('reads the runtime snapshot of the shell', async () => {
    const snapshot: RuntimeConfigSnapshot = {
      serverOrigin: 'http://127.0.0.1:8045',
      serverToken: 'token-1',
      embeddedServer: true,
      appVersion: '1.9.0',
    };
    runtime.invoke.mockResolvedValueOnce(snapshot);
    await expect(bridge.getRuntimeConfig()).resolves.toEqual(snapshot);
    expect(runtime.invoke).toHaveBeenCalledExactlyOnceWith('get_runtime_config', undefined);
  });
});

describe('composed desktop bridge', () => {
  const host = globalThis as unknown as Record<string, unknown>;

  afterEach(() => {
    delete host['kimiDesktop'];
    delete host['kimiPrism'];
  });

  it('spreads the four bridges without losing or colliding members', () => {
    const expected = PARITY.flatMap((bridge) => Object.keys(bridge.create()));
    expect(new Set(expected).size).toBe(expected.length);
    expect(Object.keys(createKimiDesktopBridge())).toEqual(expected);
  });

  it('installs the desktop and Prism bridges on the host window exactly once', () => {
    const first = installKimiDesktopBridge();
    const second = installKimiDesktopBridge();
    expect(second.desktop).toBe(first.desktop);
    expect(second.prism).toBe(first.prism);
    expect(host['kimiDesktop']).toBe(first.desktop);
    expect(host['kimiPrism']).toBe(first.prism);
  });

  it('keeps the bridges a host already provides', () => {
    const desktop = createKimiDesktopBridge();
    const prism = createPrismBridge();
    host['kimiDesktop'] = desktop;
    host['kimiPrism'] = prism;
    expect(installKimiDesktopBridge()).toEqual({ desktop, prism });
  });
});

describe('without a Tauri runtime', () => {
  beforeEach(() => {
    setTauriRuntimeForTest(null);
  });

  afterEach(() => {
    setTauriRuntimeForTest(null);
  });

  function bridgeFor(kind: FallbackCase['bridge']): object {
    switch (kind) {
      case 'window':
        return createWindowBridge();
      case 'release':
        return createReleaseBridge();
      case 'system':
        return createSystemBridge();
      case 'browser':
        return createBrowserBridge();
      case 'prism':
        return createPrismBridge();
    }
  }

  it.each([
    { bridge: 'window', member: 'sessionLinksSupported', args: [], fallback: true },
    { bridge: 'window', member: 'isFullscreen', args: [], fallback: false },
    { bridge: 'window', member: 'popupWindowsMenu', args: [{ id: 'file', x: 0, y: 0 }], fallback: { opened: false } },
    { bridge: 'window', member: 'setGlobalShortcut', args: ['screenshot', 'CommandOrControl+Shift+S'], fallback: { ok: false, reason: 'conflicted' } },
    { bridge: 'window', member: 'setGlobalShortcutSuspended', args: [true], fallback: false },
    { bridge: 'window', member: 'getVibrancy', args: [], fallback: true },
    { bridge: 'window', member: 'setLinuxNativeTitleBar', args: [true], fallback: { status: 'unavailable' } },
    { bridge: 'window', member: 'setTheme', args: ['dark'], fallback: undefined },
    { bridge: 'window', member: 'setDockIconChoice', args: ['light'], fallback: undefined },
    { bridge: 'window', member: 'setOnboarded', args: [], fallback: undefined },
    { bridge: 'window', member: 'setTrayAttention', args: [{ unread: 0, approvals: 0, questions: 0, items: [], recentItems: [] }], fallback: undefined },
    { bridge: 'window', member: 'setMenuShortcuts', args: [{}], fallback: undefined },
    { bridge: 'window', member: 'setMenuSuspended', args: [true], fallback: undefined },
    { bridge: 'window', member: 'setTerminalMenuFocus', args: [false], fallback: undefined },
    { bridge: 'window', member: 'showWindow', args: [], fallback: undefined },
    { bridge: 'window', member: 'hideWindow', args: [], fallback: undefined },
    { bridge: 'window', member: 'showSelectionContextMenu', args: ['text'], fallback: undefined },
    { bridge: 'window', member: 'setJumpList', args: [[]], fallback: undefined },
    { bridge: 'window', member: 'setVibrancy', args: [true], fallback: undefined },
    { bridge: 'window', member: 'setLocale', args: ['zh'], fallback: undefined },
    { bridge: 'window', member: 'respondQuitConfirm', args: ['cancel', 1], fallback: undefined },
    { bridge: 'system', member: 'isScreenshotSupported', args: [], fallback: true },
    { bridge: 'system', member: 'captureScreenshot', args: [], fallback: { status: 'error', reason: 'runtime unavailable' } },
    { bridge: 'system', member: 'getScreenshotGuidance', args: [], fallback: null },
    { bridge: 'system', member: 'screenshotGuidanceAction', args: ['capture-1', 'accept'], fallback: undefined },
    { bridge: 'system', member: 'cancelScreenshotCapture', args: [], fallback: undefined },
    { bridge: 'system', member: 'setPreventSystemSleep', args: ['prevent-display-sleep'], fallback: { system: 'allow-sleep', lid: false, lidSupported: false } },
    { bridge: 'system', member: 'getPreventSystemSleep', args: [], fallback: false },
    { bridge: 'system', member: 'getPreventSleepState', args: [], fallback: { system: 'allow-sleep', lid: false, lidSupported: false } },
    { bridge: 'system', member: 'setPreventLidSleep', args: [true], fallback: { system: 'allow-sleep', lid: false, lidSupported: false } },
    { bridge: 'system', member: 'inspectNativeTerminals', args: [[]], fallback: [] },
    { bridge: 'system', member: 'writeClipboardText', args: ['text'], fallback: false },
    { bridge: 'system', member: 'openExternal', args: ['https://example.com'], fallback: undefined },
    { bridge: 'system', member: 'updateServerCredential', args: ['token'], fallback: undefined },
    { bridge: 'system', member: 'showOpenDialog', args: [{}], fallback: { canceled: true, filePaths: [] } },
    { bridge: 'system', member: 'showSaveDialog', args: [{}], fallback: { canceled: true, filePath: undefined } },
    { bridge: 'system', member: 'whenServerReachable', args: [], fallback: undefined },
    { bridge: 'system', member: 'saveFile', args: [{ defaultName: 'report.txt', bytes: new Uint8Array([1]) }], fallback: { saved: false } },
    { bridge: 'system', member: 'listOpenInApps', args: [], fallback: [] },
    { bridge: 'system', member: 'openInApp', args: ['vscode', 'C:/file.ts'], fallback: { ok: false, error: 'unavailable' } },
    { bridge: 'system', member: 'openRemoteInApp', args: [{ appId: 'vscode', host: 'dev@box', path: '/srv/a.md' }], fallback: { ok: false, error: 'unavailable' } },
    { bridge: 'system', member: 'fetchProviderModels', args: [{ url: 'https://api.example.com', headers: {}, timeoutMs: 1000 }], fallback: null },
    { bridge: 'system', member: 'log', args: ['info', 'message'], fallback: undefined },
    { bridge: 'system', member: 'reportStartupMilestone', args: ['ui-ready'], fallback: undefined },
    { bridge: 'system', member: 'track', args: ['event'], fallback: undefined },
    { bridge: 'system', member: 'nativeTerminalInput', args: ['term-1', 'text'], fallback: undefined },
    { bridge: 'system', member: 'nativeTerminalResize', args: ['term-1', 80, 24], fallback: undefined },
    { bridge: 'system', member: 'closeNativeTerminal', args: ['term-1'], fallback: undefined },
    { bridge: 'release', member: 'getUpdateStatus', args: [], fallback: { state: 'idle' } },
    { bridge: 'release', member: 'checkForUpdates', args: [], fallback: { outcome: 'unsupported' } },
    { bridge: 'release', member: 'getUpdateAutoDownload', args: [], fallback: true },
    { bridge: 'release', member: 'setUpdateAutoDownload', args: [false], fallback: undefined },
    { bridge: 'release', member: 'downloadUpdate', args: [], fallback: undefined },
    { bridge: 'release', member: 'installUpdate', args: [], fallback: undefined },
    { bridge: 'release', member: 'getRemoteControlRestoreState', args: [], fallback: { restoreEnabled: false, previousEnabled: false } },
    { bridge: 'release', member: 'setRemoteControlRestoreState', args: [{ restoreEnabled: true }], fallback: undefined },
    { bridge: 'release', member: 'getCanaryInfo', args: [], fallback: { enabled: false, isCanaryBuild: false, isRealCanaryBuild: false } },
    { bridge: 'release', member: 'canaryImportStableSettings', args: [], fallback: { status: 'unavailable' } },
    {
      bridge: 'release',
      member: 'getPrPreviewState',
      args: [],
      fallback: { available: false, hostVersion: '1.9.0', active: null, lastRollback: null, update: null },
    },
    { bridge: 'release', member: 'checkPrPreviewUpdate', args: [], fallback: { available: false, hostVersion: '1.9.0', active: null, lastRollback: null, update: null } },
    { bridge: 'release', member: 'startPrPreview', args: ['12'], fallback: { status: 'unavailable' } },
    { bridge: 'release', member: 'openPrPreviewWindow', args: ['12'], fallback: { status: 'unavailable' } },
    { bridge: 'release', member: 'cancelPrPreviewDownload', args: [], fallback: undefined },
    { bridge: 'release', member: 'exitPrPreview', args: [], fallback: { status: 'unavailable' } },
    { bridge: 'release', member: 'dismissPrPreviewRollback', args: [], fallback: undefined },
    {
      bridge: 'release',
      member: 'getRuntimeEnvironmentState',
      args: [],
      fallback: { available: true, enabled: false, overrides: {}, appliedEnabled: false, appliedOverrides: {} },
    },
    { bridge: 'release', member: 'saveRuntimeEnvironment', args: [{ enabled: true, rawJson: '{}' }], fallback: { status: 'unavailable' } },
    { bridge: 'browser', member: 'browserOverlaySupported', args: [], fallback: false },
    { bridge: 'browser', member: 'getBrowserState', args: ['browser-1'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserNavigate', args: ['browser-1', 'example.com'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserBack', args: ['browser-1'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserForward', args: ['browser-1'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserReload', args: ['browser-1'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserZoom', args: ['browser-1', 'in'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserToggleDeviceMode', args: ['browser-1'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserSetDeviceMode', args: ['browser-1', {}], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserSetFocusEmulation', args: ['browser-1', true], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserClearData', args: ['browser-1'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserTabCommand', args: [{ browserId: 'browser-1', action: {} }], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserClone', args: ['browser-1', 'browser-2'], fallback: { ...EMPTY_BROWSER_STATE } },
    { bridge: 'browser', member: 'browserLocalPagesAllowed', args: [], fallback: false },
    { bridge: 'browser', member: 'browserPrint', args: ['browser-1'], fallback: false },
    { bridge: 'browser', member: 'browserCaptureScreenshot', args: ['browser-1'], fallback: false },
    { bridge: 'browser', member: 'browserPickAnnotation', args: ['browser-1', {}], fallback: null },
    { bridge: 'browser', member: 'browserReadAnnotationAsset', args: ['asset-1'], fallback: { data: '', mimeType: 'image/png', name: 'asset-1', size: 0 } },
    { bridge: 'browser', member: 'browserReadReceipt', args: ['s1', 'r1'], fallback: null },
    { bridge: 'browser', member: 'browserShowAnnotation', args: ['a1', 1, true], fallback: { located: false } },
    { bridge: 'browser', member: 'browserGetSites', args: [], fallback: [] },
    {
      bridge: 'browser',
      member: 'browserGetSite',
      args: ['https://example.com'],
      fallback: {
        origin: 'https://example.com',
        lastVisitedAt: 0,
        permissions: {},
        autoplay: 'default',
        sound: 'default',
        cookieCount: 0,
      },
    },
    {
      bridge: 'browser',
      member: 'browserSetSitePermission',
      args: ['https://example.com', 'camera', 'allow'],
      fallback: {
        origin: 'https://example.com',
        lastVisitedAt: 0,
        permissions: {},
        autoplay: 'default',
        sound: 'default',
        cookieCount: 0,
      },
    },
    {
      bridge: 'browser',
      member: 'browserSetSiteAutoplay',
      args: ['https://example.com', 'allow'],
      fallback: {
        origin: 'https://example.com',
        lastVisitedAt: 0,
        permissions: {},
        autoplay: 'default',
        sound: 'default',
        cookieCount: 0,
      },
    },
    {
      bridge: 'browser',
      member: 'browserSetSiteSound',
      args: ['https://example.com', 'on'],
      fallback: {
        origin: 'https://example.com',
        lastVisitedAt: 0,
        permissions: {},
        autoplay: 'default',
        sound: 'default',
        cookieCount: 0,
      },
    },
    {
      bridge: 'browser',
      member: 'browserClearSiteData',
      args: ['https://example.com'],
      fallback: {
        origin: 'https://example.com',
        lastVisitedAt: 0,
        permissions: {},
        autoplay: 'default',
        sound: 'default',
        cookieCount: 0,
      },
    },
    { bridge: 'browser', member: 'browserGetPermissionRequests', args: [], fallback: [] },
    { bridge: 'browser', member: 'browserResolvePermissionRequest', args: [{}], fallback: false },
    { bridge: 'browser', member: 'browserGetPageDialogs', args: [], fallback: [] },
    { bridge: 'browser', member: 'browserAnswerPageDialog', args: [{}], fallback: false },
    { bridge: 'browser', member: 'browserGetSystemPermissionStates', args: [], fallback: [] },
    {
      bridge: 'browser',
      member: 'browserGetData',
      args: [],
      fallback: createDefaultBrowserData(),
    },
    { bridge: 'browser', member: 'browserGetSessions', args: [], fallback: [] },
    { bridge: 'browser', member: 'browserSaveSessions', args: [[]], fallback: undefined },
    { bridge: 'browser', member: 'browserGetDownloads', args: [], fallback: [] },
    { bridge: 'browser', member: 'browserRemoveDownload', args: ['download-1'], fallback: false },
    { bridge: 'browser', member: 'browserOpenDownload', args: ['download-1', 'open'], fallback: false },
    {
      bridge: 'browser',
      member: 'browserClearDownloads',
      args: [],
      fallback: createDefaultBrowserData(),
    },
    { bridge: 'browser', member: 'browserClose', args: ['browser-1'], fallback: undefined },
    { bridge: 'browser', member: 'browserSetBounds', args: ['browser-1', {}], fallback: undefined },
    { bridge: 'browser', member: 'browserSetOccluded', args: ['browser-1', true], fallback: undefined },
    { bridge: 'browser', member: 'browserSetVisible', args: ['browser-1', true], fallback: undefined },
    { bridge: 'browser', member: 'browserFind', args: ['browser-1', 'text', { forward: true, findNext: true }], fallback: undefined },
    { bridge: 'browser', member: 'browserOverlayOpenMenu', args: [{}], fallback: undefined },
    { bridge: 'browser', member: 'browserAutomationUiRespond', args: [{}], fallback: undefined },
    { bridge: 'prism', member: 'getThemeConfig', args: [], fallback: themeConfig() },
    { bridge: 'prism', member: 'updateThemeConfig', args: [{ variant: 'nocturne', glassOpacity: 0.5 }], fallback: themeConfig({ variant: 'nocturne', glassOpacity: 0.5 }) },
    { bridge: 'prism', member: 'windowControl', args: ['minimize'], fallback: false },
    { bridge: 'prism', member: 'getRuntimeConfig', args: [], fallback: { serverOrigin: null, serverToken: null, embeddedServer: true, appVersion: '1.9.0' } },
  ] satisfies FallbackCase[])('$bridge.$member degrades to $fallback', async ({ bridge, member, args, fallback }) => {
    const target = (bridgeFor(bridge) as unknown as Record<string, unknown>)[member];
    const actual = typeof target === 'function' ? await (target as (...input: unknown[]) => unknown)(...args) : target;
    expect(actual).toEqual(fallback);
  });

  it('gives an empty feedback archive', async () => {
    const archive = await createSystemBridge().collectFeedbackDiagnostics();
    expect(archive.bytes).toBeInstanceOf(ArrayBuffer);
    expect(archive.bytes.byteLength).toBe(0);
    expect(archive.fileName).toBe('kimi-code-win-rs-diagnostics.zip');
  });

  it('rejects terminal creation instead of returning a fake terminal', async () => {
    await expect(createSystemBridge().createNativeTerminal()).rejects.toThrow('create_native_terminal unavailable');
  });

  it('hands out harmless unsubscribers for every event subscription', () => {
    const desktop = createKimiDesktopBridge();
    const prism = createPrismBridge();
    const listener = vi.fn();
    const unsubscribers = [
      desktop.onMenuAction(listener),
      desktop.onShortcut(listener),
      desktop.onFullscreenChanged(listener),
      desktop.onTraySelectSession(listener),
      desktop.onLaunchAction(listener),
      desktop.onQuitConfirm(listener),
      desktop.onQuitConfirmCancel(listener),
      desktop.onDeepLinkAuth(listener),
      desktop.onUpdateStatus(listener),
      desktop.onRemoteControlRestoreFinished(listener),
      desktop.onPrPreviewProgress(listener),
      desktop.onPrPreviewState(listener),
      desktop.onFailureToast(listener),
      desktop.onScreenshotGuidance(listener),
      desktop.onScreenshotHotkey(listener),
      desktop.onScreenshotHotkeyResult(listener),
      desktop.onNativeTerminalOutput(listener),
      desktop.onNativeTerminalExit(listener),
      desktop.onBrowserPermissionRequests(listener),
      desktop.onBrowserPageDialogs(listener),
      desktop.onBrowserDownloads(listener),
      desktop.onBrowserControlOwnership(listener),
      desktop.onBrowserOpenLinkRequested(listener),
      desktop.onBrowserCloseRequested(listener),
      desktop.onBrowserAnnotationRequested(listener),
      desktop.onBrowserState(listener),
      desktop.onBrowserAutomationUiRequest(listener),
      desktop.onBrowserOverlayAction(listener),
      desktop.onBrowserOverlayClosed(listener),
      desktop.onBrowserOverlayDialogAction(listener),
      desktop.onBrowserOverlayDialogClosed(listener),
      desktop.onBrowserOverlayHostConfirm(listener),
      prism.onThemeUpdated(listener),
      prism.onToggleAtelier(listener),
    ];
    expect(unsubscribers).toHaveLength(34);
    expect(unsubscribers.every((off) => typeof off === 'function')).toBe(true);
    expect(() => {
      for (const off of unsubscribers) {
        off();
        off();
      }
    }).not.toThrow();
    expect(listener).not.toHaveBeenCalled();
  });
});
