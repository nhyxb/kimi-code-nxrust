import { createHash, randomUUID } from 'node:crypto';

import { dump } from 'js-yaml';
import { dirname, join } from 'pathe';

import { Service } from '#/_base/di/service';
import { ILogService } from '#/_base/log/log';
import { parseFrontmatter } from '#/_base/text/frontmatter';
import { IBuiltinAgentProfileLoader } from '#/app/agentProfileCatalog/builtinAgentProfileLoader';
import { IBootstrapService } from '#/app/bootstrap/bootstrap';
import { IHostFileSystem } from '#/os/interface/hostFileSystem';
import { IProjectInstanceManager } from '#/project/projectInstance/projectInstanceManager';
import { parseAgentFileText } from '#/project/projectAgentProfileLoader/internal/agentFile';
import { discoverAgentFiles } from '#/project/projectAgentProfileLoader/internal/agentFileDiscovery';
import { userAgentRoots } from '#/project/projectAgentProfileLoader/internal/agentRoots';
import type { AgentFileDefinition } from '#/project/projectAgentProfileLoader/internal/types';

import {
  IUserAgentProfileManagementService,
  UserAgentProfileError,
  type UserAgentProfileDetail,
  type UserAgentProfileInput,
  type UserAgentProfileList,
  type UserAgentProfileMutationResult,
  type UserAgentProfileRefreshResult,
  type UserAgentProfileSummary,
  type UserAgentProfileUpdateInput,
} from './userAgentProfileManagement';

const AGENT_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

interface StoredAgentProfile {
  readonly definition: AgentFileDefinition;
  readonly text: string;
  readonly frontmatter: Record<string, unknown>;
}

export class UserAgentProfileManagementService
  extends Service
  implements IUserAgentProfileManagementService
{
  declare readonly _serviceBrand: undefined;

  private tail: Promise<void> = Promise.resolve();

  constructor(
    @IBootstrapService private readonly bootstrap: IBootstrapService,
    @IHostFileSystem private readonly fs: IHostFileSystem,
    @IBuiltinAgentProfileLoader private readonly builtin: IBuiltinAgentProfileLoader,
    @IProjectInstanceManager private readonly instances: IProjectInstanceManager,
    @ILogService private readonly log: ILogService,
  ) {
    super();
  }

  list(): Promise<UserAgentProfileList> {
    return this.enqueue(() => this.readList());
  }

  getProfile(name: string): Promise<UserAgentProfileDetail> {
    return this.enqueue(async () => (await this.readStored(name)).detail);
  }

  create(input: UserAgentProfileInput): Promise<UserAgentProfileMutationResult> {
    return this.enqueue(async () => {
      const normalized = normalizeInput(input);
      await this.assertNameAvailable(normalized.name);
      const root = await this.root();
      const path = join(root, `${normalized.name}.md`);
      const text = renderAgentFile({}, normalized);
      parseAgentFileText({ path, source: 'user', text });
      await this.fs.mkdir(root, { recursive: true });
      const created = await this.fs.createExclusive(path, Buffer.from(text, 'utf8'));
      if (!created) {
        throw new UserAgentProfileError(
          'already_exists',
          `Agent profile "${normalized.name}" already exists`,
        );
      }
      const agent = (await this.readStored(normalized.name)).detail;
      const { refreshError } = await this.refreshNow();
      return { agent, refreshError };
    });
  }

  update(name: string, input: UserAgentProfileUpdateInput): Promise<UserAgentProfileMutationResult> {
    return this.enqueue(async () => {
      const current = await this.readStored(name);
      this.assertEtag(current.text, input.etag);
      const nextName = input.newName ?? current.definition.name;
      const normalized = normalizeInput({
        name: nextName,
        description: input.description,
        prompt: input.prompt,
        ...(input.color === undefined ? {} : { color: input.color }),
        ...(input.model === undefined ? {} : { model: input.model }),
        ...(input.effort === undefined ? {} : { effort: input.effort }),
        ...(input.tools === undefined ? {} : { tools: input.tools }),
        ...(input.injectAgentsMd === undefined ? {} : { injectAgentsMd: input.injectAgentsMd }),
        ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
      });
      await this.assertNameAvailable(normalized.name, {
        name: current.definition.name,
        override: current.frontmatter['override'] === true,
      });
      const nextText = renderAgentFile(current.frontmatter, normalized);
      const nextPath =
        normalized.name === current.definition.name
          ? current.definition.path
          : join(dirname(current.definition.path), `${normalized.name}.md`);
      parseAgentFileText({ path: nextPath, source: 'user', text: nextText });
      if (nextPath === current.definition.path) {
        await this.replaceText(nextPath, nextText);
      } else {
        const created = await this.fs.createExclusive(nextPath, Buffer.from(nextText, 'utf8'));
        if (!created) {
          throw new UserAgentProfileError(
            'already_exists',
            `Agent profile "${normalized.name}" already exists`,
          );
        }
        try {
          await this.fs.remove(current.definition.path);
        } catch (error) {
          await this.fs.remove(nextPath).catch(() => undefined);
          throw error;
        }
      }
      const agent = (await this.readStored(normalized.name)).detail;
      const { refreshError } = await this.refreshNow();
      return { agent, refreshError };
    });
  }

  delete(name: string, etag: string): Promise<UserAgentProfileRefreshResult> {
    return this.enqueue(async () => {
      const current = await this.readStored(name);
      this.assertEtag(current.text, etag);
      await this.fs.remove(current.definition.path);
      return this.refreshNow();
    });
  }

  refresh(): Promise<UserAgentProfileRefreshResult> {
    return this.enqueue(() => this.refreshNow());
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.tail.catch(() => undefined).then(operation);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async root(): Promise<string> {
    const roots = await userAgentRoots(
      this.fs,
      this.bootstrap.homeDir,
      this.bootstrap.osHomeDir,
      (message, error) => this.log.warn(message, error),
    );
    return roots[0]?.path ?? join(this.bootstrap.homeDir, 'agents');
  }

  private async readList(): Promise<UserAgentProfileList> {
    const root = await this.root();
    const result = await discoverAgentFiles(
      this.fs,
      [{ path: root, source: 'user' }],
      (message, error) => this.log.warn(message, error),
    );
    return {
      root,
      agents: result.agents.map(summaryOf),
      skipped: result.skipped,
    };
  }

  private async readStored(name: string): Promise<StoredAgentProfile & { detail: UserAgentProfileDetail }> {
    assertValidName(name);
    const list = await this.readList();
    const root = list.root;
    const result = await discoverAgentFiles(
      this.fs,
      [{ path: root, source: 'user' }],
      (message, error) => this.log.warn(message, error),
    );
    const definition = result.agents.find((agent) => agent.name === name);
    if (definition === undefined) {
      throw new UserAgentProfileError('not_found', `Agent profile "${name}" was not found`);
    }
    const text = await this.fs.readText(definition.path);
    const parsed = parseFrontmatter(text);
    if (!isRecord(parsed.data)) {
      throw new UserAgentProfileError(
        'validation',
        `Frontmatter in ${definition.path} must be a mapping`,
      );
    }
    return {
      definition,
      text,
      frontmatter: parsed.data,
      detail: {
        ...summaryOf(definition),
        prompt: parsed.body.trim(),
        etag: contentEtag(text),
      },
    };
  }

  private async assertNameAvailable(
    name: string,
    current?: { readonly name: string; readonly override: boolean },
  ): Promise<void> {
    if (current?.name === name) {
      if (this.builtin.get(name) !== undefined && !current.override) {
        throw new UserAgentProfileError(
          'already_exists',
          `Agent profile "${name}" conflicts with a builtin profile`,
        );
      }
      return;
    }
    if (this.builtin.get(name) !== undefined) {
      throw new UserAgentProfileError(
        'already_exists',
        `Agent profile "${name}" conflicts with a builtin profile`,
      );
    }
    const list = await this.readList();
    if (list.agents.some((agent) => agent.name === name)) {
      throw new UserAgentProfileError(
        'already_exists',
        `Agent profile "${name}" already exists`,
      );
    }
  }

  private assertEtag(text: string, expected: string): void {
    if (contentEtag(text) !== expected) {
      throw new UserAgentProfileError(
        'stale',
        'Agent profile changed on disk; reload it before saving',
      );
    }
  }

  private async replaceText(path: string, text: string): Promise<void> {
    const rename = this.fs.rename?.bind(this.fs);
    if (rename === undefined) {
      await this.fs.writeText(path, text);
      return;
    }
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await this.fs.writeText(temporary, text);
      await rename(temporary, path);
    } catch (error) {
      await this.fs.remove(temporary).catch(() => undefined);
      throw error;
    }
  }

  private async refreshNow(): Promise<UserAgentProfileRefreshResult> {
    const instances = this.instances.list();
    if (instances.length === 0) return {};
    const results = await Promise.allSettled(
      instances.map((instance) => instance.program.userAgentProfiles.reload()),
    );
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length === 0) return {};
    for (const failure of failures) {
      this.log.error('agent profile refresh failed', failure.reason);
    }
    return { refreshError: `${failures.length} workspace(s) failed to refresh` };
  }
}

function normalizeInput(input: UserAgentProfileInput): UserAgentProfileInput {
  const name = input.name.trim();
  assertValidName(name);
  const description = input.description.trim();
  if (description.length === 0) {
    throw new UserAgentProfileError('validation', 'Agent profile description is required');
  }
  const prompt = input.prompt.trim();
  if (prompt.length === 0) {
    throw new UserAgentProfileError('validation', 'Agent profile prompt is required');
  }
  return {
    name,
    description,
    prompt,
    ...(input.color === undefined ? {} : { color: input.color }),
    ...(input.model === undefined
      ? {}
      : { model: input.model === null ? null : input.model.trim() || null }),
    ...(input.effort === undefined
      ? {}
      : { effort: input.effort === null ? null : input.effort.trim() || null }),
    ...(input.tools === undefined
      ? {}
      : { tools: input.tools === null ? null : input.tools.map((tool) => tool.trim()).filter((tool) => tool.length > 0) }),
    ...(input.injectAgentsMd === undefined ? {} : { injectAgentsMd: input.injectAgentsMd }),
    ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
  };
}

function assertValidName(name: string): void {
  if (!AGENT_NAME_PATTERN.test(name)) {
    throw new UserAgentProfileError(
      'validation',
      `Invalid agent name "${name}": expected kebab-case (e.g. "code-reviewer")`,
    );
  }
}

function summaryOf(definition: AgentFileDefinition): UserAgentProfileSummary {
  return {
    name: definition.name,
    description: definition.description,
    path: definition.path,
    ...(definition.color === undefined ? {} : { color: definition.color }),
    ...(definition.model === undefined ? {} : { model: definition.model }),
    ...(definition.effort === undefined ? {} : { effort: definition.effort }),
    tools: definition.tools === undefined ? null : [...definition.tools],
    injectAgentsMd: definition.injectAgentsMd !== false,
    enabled: definition.enabled !== false,
  };
}

function renderAgentFile(
  frontmatter: Record<string, unknown>,
  input: UserAgentProfileInput,
): string {
  const next: Record<string, unknown> = {
    ...frontmatter,
    name: input.name,
    description: input.description,
  };
  assignOptional(next, 'color', input.color);
  assignOptional(next, 'model', input.model);
  assignOptional(next, 'effort', input.effort);
  if (input.tools !== undefined) {
    if (input.tools === null) delete next['tools'];
    else next['tools'] = [...input.tools];
  }
  if (input.injectAgentsMd !== undefined) next['injectAgentsMd'] = input.injectAgentsMd;
  if (input.enabled !== undefined) next['enabled'] = input.enabled;
  const yaml = dump(next, { lineWidth: -1, noRefs: true });
  return `---\n${yaml}---\n\n${input.prompt}\n`;
}

function assignOptional(
  target: Record<string, unknown>,
  key: string,
  value: string | null | undefined,
): void {
  if (value === undefined) return;
  if (value === null || value === '') {
    delete target[key];
    return;
  }
  target[key] = value;
}

function contentEtag(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
