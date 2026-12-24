import { startKimiClient, useKimiWebClient as realClient } from '../../../src/renderer/client/client/useKimiWebClient';
import { initClientApi } from '../../../src/renderer/client/client';
import { sessionsStore, workspacesStore, hostsStore, sessionViewsStore } from '../../../src/renderer/client/stores';
export * from '../../../src/renderer/client/client/index';

startKimiClient();

const benign = { items: [], sessions: [], hasMore: false, nextPageToken: null, total: 0, trusted: true, configPath: '', exists: false, hosts: [], available: false, distros: [], workspaces: [] };
initClientApi(new Proxy({}, {
  get: (_target, prop) => {
    if (prop === 'then') return undefined;
    return () => Promise.resolve(benign);
  },
}));

export function seedWorkspaces(count) {
  const list = Array.from({ length: count }, (_, i) => ({
    id: `ws-${i}`,
    root: `C:\\work\\project-${i}`,
    name: `project-${i}`,
    kind: 'managed',
    additionalDirs: [],
    sessionCount: 0,
  }));
  workspacesStore().$patch({ workspaces: list });
}

export function seedSessions(count, perWorkspace) {
  const now = Date.now();
  const sessions = Array.from({ length: count }, (_, i) => ({
    id: `sess-${i}`,
    title: `Session ${i} — fix the failing renderer test`,
    createdAt: new Date(now - (count - i) * 3600_000).toISOString(),
    updatedAt: new Date(now - (count - i) * 1800_000).toISOString(),
    busy: i % 97 === 0,
    mainTurnActive: i % 97 === 0,
    pendingInteraction: i % 53 === 0 ? 'approval' : 'none',
    archived: false,
    lastPrompt: `Fix bug number ${i}`,
    cwd: `C:\\work\\project-${i % perWorkspace}`,
    model: 'kimi',
    usage: { inputTokens: 1000 + i, outputTokens: 2000 + i },
    messageCount: 4 + (i % 9),
    workspaceId: `ws-${i % perWorkspace}`,
  }));
  sessionsStore().setSessions(sessions);
  hostsStore().$patch({ byId: {} });
  sessionViewsStore().ensureSessionTimeClock();
}

export function useKimiWebClient() {
  return realClient();
}
