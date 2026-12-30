import { ref } from 'vue';
import type {
  AppAgentProfileDetail,
  AppAgentProfileInput,
  AppAgentProfileSummary,
  AppAgentProfileUpdateInput,
} from '../../core/api';
import { getClientApi } from '../../client/client';

export function useAgentProfiles() {
  const agents = ref<AppAgentProfileSummary[]>([]);
  const loading = ref(false);
  const loaded = ref(false);
  const error = ref<string | null>(null);
  const busy = ref<Record<string, boolean>>({});

  function setBusy(name: string, busyNow: boolean): void {
    if (busyNow) busy.value = { ...busy.value, [name]: true };
    else {
      const next = { ...busy.value };
      delete next[name];
      busy.value = next;
    }
  }

  async function refresh(): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const api = getClientApi();
      const result = await api.listAgentProfiles();
      agents.value = result.agents;
      loaded.value = true;
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function loadDetail(name: string): Promise<AppAgentProfileDetail | null> {
    setBusy(name, true);
    try {
      const api = getClientApi();
      const detail = await api.getAgentProfile(name);
      return detail;
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
      return null;
    } finally {
      setBusy(name, false);
    }
  }

  async function setEnabled(name: string, enabled: boolean): Promise<boolean> {
    const detail = await loadDetail(name);
    if (detail === null) return false;
    setBusy(name, true);
    try {
      const api = getClientApi();
      const result = await api.updateAgentProfile(name, toUpdateInput(detail, { enabled }));
      const updated = result.agent;
      agents.value = agents.value.map((agent) =>
        agent.name === name
          ? {
              ...agent,
              enabled: updated.enabled,
            }
          : agent,
      );
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
      return false;
    } finally {
      setBusy(name, false);
    }
  }

  async function remove(name: string): Promise<boolean> {
    const detail = await loadDetail(name);
    if (detail === null) return false;
    setBusy(name, true);
    try {
      const api = getClientApi();
      await api.deleteAgentProfile(name, detail.etag);
      agents.value = agents.value.filter((agent) => agent.name !== name);
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
      return false;
    } finally {
      setBusy(name, false);
    }
  }

  async function create(input: AppAgentProfileInput): Promise<AppAgentProfileDetail | null> {
    try {
      const api = getClientApi();
      const result = await api.createAgentProfile(input);
      await refresh();
      const created = result.agent;
      return created;
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
      return null;
    }
  }

  async function update(
    name: string,
    input: AppAgentProfileUpdateInput,
  ): Promise<AppAgentProfileDetail | null> {
    try {
      const api = getClientApi();
      const result = await api.updateAgentProfile(name, input);
      await refresh();
      return result.agent;
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
      return null;
    }
  }

  return {
    agents,
    loading,
    loaded,
    error,
    busy,
    refresh,
    loadDetail,
    setEnabled,
    remove,
    create,
    update,
  };
}

export function toUpdateInput(
  detail: AppAgentProfileDetail,
  patch: Partial<AppAgentProfileUpdateInput> = {},
): AppAgentProfileUpdateInput {
  return {
    description: detail.description,
    prompt: detail.prompt,
    etag: detail.etag,
    ...(detail.color === undefined ? {} : { color: detail.color }),
    ...(detail.model === undefined ? {} : { model: detail.model }),
    ...(detail.effort === undefined ? {} : { effort: detail.effort }),
    tools: detail.tools,
    injectAgentsMd: detail.injectAgentsMd,
    enabled: detail.enabled,
    ...patch,
  };
}

export const SUBAGENT_COLORS = [
  'orange',
  'red',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
] as const;

export const SUBAGENT_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'Bash',
  'Edit',
  'Write',
  'WebSearch',
  'FetchURL',
  'TodoList',
] as const;
