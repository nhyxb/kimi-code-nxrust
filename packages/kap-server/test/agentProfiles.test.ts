import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { removeDirectory } from '@moonshot-ai/testkit/fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type RunningServer, startServer } from '../src/start';
import { authedFetch } from './helpers/auth';
import { TEST_HOST_IDENTITY } from './helpers/hostIdentity';

interface Envelope<T> {
  code: number;
  msg: string;
  data: T;
  request_id: string;
}

interface AgentProfileWire {
  name: string;
  description: string;
  path: string;
  color?: string;
  model?: string;
  effort?: string;
  tools: string[] | null;
  inject_agents_md: boolean;
  enabled: boolean;
  prompt?: string;
  etag?: string;
}

describe('/api/v1/agent-profiles', () => {
  let server: RunningServer | undefined;
  let home: string | undefined;
  let base: string;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), 'kimi-kap-server-agent-profiles-'));
    server = await startServer({
      hostIdentity: TEST_HOST_IDENTITY,
      host: '127.0.0.1',
      port: 0,
      homeDir: home,
      logLevel: 'silent',
    });
    base = `http://127.0.0.1:${server.port}`;
  });

  afterAll(async () => {
    if (server !== undefined) {
      await server.close();
      server = undefined;
    }
    if (home !== undefined) {
      await removeDirectory(home);
      home = undefined;
    }
  });

  async function request<T>(
    path: string,
    init?: { method?: string; body?: unknown },
  ): Promise<Envelope<T>> {
    const res = await authedFetch(server as RunningServer, base, path, {
      method: init?.method ?? 'GET',
      ...(init?.body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }),
    });
    return (await res.json()) as Envelope<T>;
  }

  it('lists an empty user agent directory first', async () => {
    const list = await request<{ root: string; agents: AgentProfileWire[]; skipped: unknown[] }>(
      '/api/v1/agent-profiles',
    );
    expect(list.code).toBe(0);
    expect(list.data.agents).toEqual([]);
    expect(list.data.root).toContain('agents');
  });

  it('creates, reads, updates and deletes a user agent profile', async () => {
    const created = await request<{ agent: AgentProfileWire }>('/api/v1/agent-profiles', {
      method: 'POST',
      body: {
        name: 'acceptance-planner',
        description: '把需求整理成可验证的验收项',
        prompt: '你负责定义完成条件。',
        color: 'orange',
        tools: ['Read', 'Grep', 'Glob'],
        inject_agents_md: true,
        enabled: true,
      },
    });
    expect(created.code).toBe(0);
    expect(created.data.agent).toMatchObject({
      name: 'acceptance-planner',
      description: '把需求整理成可验证的验收项',
      color: 'orange',
      tools: ['Read', 'Grep', 'Glob'],
      inject_agents_md: true,
      enabled: true,
      prompt: '你负责定义完成条件。',
    });
    const fileText = await readFile(created.data.agent.path, 'utf-8');
    expect(fileText).toContain('name: acceptance-planner');
    expect(fileText).toContain('color: orange');

    const detail = await request<{ agent: AgentProfileWire }>(
      '/api/v1/agent-profiles/acceptance-planner',
    );
    expect(detail.code).toBe(0);
    expect(detail.data.agent.etag).toBe(created.data.agent.etag);

    const updated = await request<{ agent: AgentProfileWire }>(
      '/api/v1/agent-profiles/acceptance-planner',
      {
        method: 'PUT',
        body: {
          description: '整理验收项并覆盖边界情况',
          prompt: '你负责定义完成条件，并指出边界。',
          model: 'deepseek-v4.1-flash',
          effort: 'low',
          etag: created.data.agent.etag,
        },
      },
    );
    expect(updated.code).toBe(0);
    expect(updated.data.agent).toMatchObject({
      description: '整理验收项并覆盖边界情况',
      model: 'deepseek-v4.1-flash',
      effort: 'low',
      tools: ['Read', 'Grep', 'Glob'],
    });

    const stale = await request<{ agent: AgentProfileWire }>(
      '/api/v1/agent-profiles/acceptance-planner',
      {
        method: 'PUT',
        body: {
          description: '过期保存',
          prompt: '过期保存',
          etag: created.data.agent.etag,
        },
      },
    );
    expect(stale.code).toBe(40949);

    const deleted = await request<{ deleted: true }>(
      `/api/v1/agent-profiles/acceptance-planner?etag=${encodeURIComponent(updated.data.agent.etag ?? '')}`,
      { method: 'DELETE' },
    );
    expect(deleted.code).toBe(0);
    expect(deleted.data.deleted).toBe(true);

    const missing = await request<{ agent: AgentProfileWire }>(
      '/api/v1/agent-profiles/acceptance-planner',
    );
    expect(missing.code).toBe(40424);
  });

  it('rejects invalid payloads and duplicate names', async () => {
    const invalid = await request<{ agent: AgentProfileWire }>('/api/v1/agent-profiles', {
      method: 'POST',
      body: { name: 'Bad Name', description: 'x', prompt: 'y' },
    });
    expect(invalid.code).toBe(40001);

    const first = await request<{ agent: AgentProfileWire }>('/api/v1/agent-profiles', {
      method: 'POST',
      body: { name: 'dup-agent', description: 'd', prompt: 'p' },
    });
    expect(first.code).toBe(0);
    const second = await request<{ agent: AgentProfileWire }>('/api/v1/agent-profiles', {
      method: 'POST',
      body: { name: 'dup-agent', description: 'd', prompt: 'p' },
    });
    expect(second.code).toBe(40948);
  });

  it('skips invalid agent files without failing the listing', async () => {
    if (home === undefined) throw new Error('home not set');
    await writeFile(join(home, 'agents', 'broken-agent.md'), '---\nname: bad name\n---\nbody\n', 'utf-8');
    const list = await request<{ root: string; agents: AgentProfileWire[]; skipped: { path: string }[] }>(
      '/api/v1/agent-profiles',
    );
    expect(list.code).toBe(0);
    expect(list.data.skipped.some((entry) => entry.path.endsWith('broken-agent.md'))).toBe(true);
  });
});
