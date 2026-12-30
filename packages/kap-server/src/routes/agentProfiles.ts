import {
  IUserAgentProfileManagementService,
  UserAgentProfileError,
  type Scope,
  type UserAgentProfileDetail,
  type UserAgentProfileSummary,
} from '@moonshot-ai/agent-core-v2';

import { errEnvelope, okEnvelope } from '../envelope';
import { defineRoute } from '../middleware/defineRoute';
import { ErrorCode } from '../protocol/error-codes';
import {
  agentProfileMutationResultSchema,
  agentProfileParamsSchema,
  createAgentProfileRequestSchema,
  deleteAgentProfileQuerySchema,
  deleteAgentProfileResultSchema,
  getAgentProfileResponseSchema,
  listAgentProfilesResponseSchema,
  refreshAgentProfilesResultSchema,
  updateAgentProfileRequestSchema,
} from '../protocol/rest-agent-profile';

type AgentProfileRouteHandler = (
  req: { id: string; params?: unknown; body?: unknown; query?: unknown },
  reply: { send(payload: unknown): unknown },
) => Promise<void> | void;

type AgentProfileRouteOptions = { preHandler?: unknown[]; schema?: Record<string, unknown> };

interface AgentProfilesRouteHost {
  get(path: string, options: AgentProfileRouteOptions, handler: AgentProfileRouteHandler): unknown;
  post(path: string, options: AgentProfileRouteOptions, handler: AgentProfileRouteHandler): unknown;
  put(path: string, options: AgentProfileRouteOptions, handler: AgentProfileRouteHandler): unknown;
  delete(path: string, options: AgentProfileRouteOptions, handler: AgentProfileRouteHandler): unknown;
}

const domainErrors = {
  [ErrorCode.VALIDATION_FAILED]: {},
  [ErrorCode.AGENT_PROFILE_NOT_FOUND]: {},
  [ErrorCode.AGENT_PROFILE_ALREADY_EXISTS]: {},
  [ErrorCode.AGENT_PROFILE_STALE]: {},
};

export function registerAgentProfilesRoutes(app: AgentProfilesRouteHost, core: Scope): void {
  const listRoute = defineRoute(
    {
      method: 'GET',
      path: '/agent-profiles',
      success: { data: listAgentProfilesResponseSchema },
      errors: {},
      description: 'List user-level custom agent profiles (subagents) from the user agent directory',
      tags: ['agent-profiles'],
      operationId: 'listAgentProfiles',
    },
    async (req, reply) => {
      const result = await core.accessor.get(IUserAgentProfileManagementService).list();
      reply.send(
        okEnvelope(
          {
            root: result.root,
            agents: result.agents.map(toWireSummary),
            skipped: result.skipped.map((entry) => ({ path: entry.path, reason: entry.reason })),
          },
          req.id,
        ),
      );
    },
  );
  app.get(listRoute.path, listRoute.options, listRoute.handler as AgentProfileRouteHandler);

  const refreshRoute = defineRoute(
    {
      method: 'POST',
      path: '/agent-profiles:refresh',
      success: { data: refreshAgentProfilesResultSchema },
      errors: {},
      description: 'Reload user-level agent profiles across loaded workspaces',
      tags: ['agent-profiles'],
      operationId: 'refreshAgentProfiles',
    },
    async (req, reply) => {
      const result = await core.accessor.get(IUserAgentProfileManagementService).refresh();
      reply.send(
        okEnvelope(
          {
            refreshed: true as const,
            ...(result.refreshError === undefined ? {} : { refresh_error: result.refreshError }),
          },
          req.id,
        ),
      );
    },
  );
  app.post(refreshRoute.path, refreshRoute.options, refreshRoute.handler as AgentProfileRouteHandler);

  const createRoute = defineRoute(
    {
      method: 'POST',
      path: '/agent-profiles',
      body: createAgentProfileRequestSchema,
      success: { data: agentProfileMutationResultSchema },
      errors: domainErrors,
      description: 'Create a user-level custom agent profile',
      tags: ['agent-profiles'],
      operationId: 'createAgentProfile',
    },
    async (req, reply) => {
      try {
        const result = await core.accessor.get(IUserAgentProfileManagementService).create(toInput(req.body));
        reply.send(
          okEnvelope(
            {
              agent: toWireDetail(result.agent),
              ...(result.refreshError === undefined ? {} : { refresh_error: result.refreshError }),
            },
            req.id,
          ),
        );
      } catch (error) {
        if (sendMappedError(reply, req.id, error)) return;
        throw error;
      }
    },
  );
  app.post(createRoute.path, createRoute.options, createRoute.handler as AgentProfileRouteHandler);

  const getRoute = defineRoute(
    {
      method: 'GET',
      path: '/agent-profiles/{name}',
      params: agentProfileParamsSchema,
      success: { data: getAgentProfileResponseSchema },
      errors: domainErrors,
      description: 'Get a user-level custom agent profile for editing',
      tags: ['agent-profiles'],
      operationId: 'getAgentProfile',
    },
    async (req, reply) => {
      try {
        const agent = await core.accessor
          .get(IUserAgentProfileManagementService)
          .getProfile(readString((req.params as { name: string }).name));
        reply.send(okEnvelope({ agent: toWireDetail(agent) }, req.id));
      } catch (error) {
        if (sendMappedError(reply, req.id, error)) return;
        throw error;
      }
    },
  );
  app.get(getRoute.path, getRoute.options, getRoute.handler as AgentProfileRouteHandler);

  const updateRoute = defineRoute(
    {
      method: 'PUT',
      path: '/agent-profiles/{name}',
      params: agentProfileParamsSchema,
      body: updateAgentProfileRequestSchema,
      success: { data: agentProfileMutationResultSchema },
      errors: domainErrors,
      description: 'Update or rename a user-level custom agent profile',
      tags: ['agent-profiles'],
      operationId: 'updateAgentProfile',
    },
    async (req, reply) => {
      try {
        const body = req.body as Record<string, unknown>;
        const result = await core.accessor
          .get(IUserAgentProfileManagementService)
          .update(readString((req.params as { name: string }).name), {
            newName: optionalString(body['new_name']),
            description: readString(body['description']),
            prompt: readString(body['prompt']),
            etag: readString(body['etag']),
            ...(body['color'] === undefined ? {} : { color: body['color'] as never }),
            ...(body['model'] === undefined ? {} : { model: body['model'] as never }),
            ...(body['effort'] === undefined ? {} : { effort: body['effort'] as never }),
            ...(body['tools'] === undefined ? {} : { tools: body['tools'] as never }),
            ...(body['inject_agents_md'] === undefined
              ? {}
              : { injectAgentsMd: body['inject_agents_md'] as boolean }),
            ...(body['enabled'] === undefined ? {} : { enabled: body['enabled'] as boolean }),
          });
        reply.send(
          okEnvelope(
            {
              agent: toWireDetail(result.agent),
              ...(result.refreshError === undefined ? {} : { refresh_error: result.refreshError }),
            },
            req.id,
          ),
        );
      } catch (error) {
        if (sendMappedError(reply, req.id, error)) return;
        throw error;
      }
    },
  );
  app.put(updateRoute.path, updateRoute.options, updateRoute.handler as AgentProfileRouteHandler);

  const deleteRoute = defineRoute(
    {
      method: 'DELETE',
      path: '/agent-profiles/{name}',
      params: agentProfileParamsSchema,
      querystring: deleteAgentProfileQuerySchema,
      success: { data: deleteAgentProfileResultSchema },
      errors: domainErrors,
      description: 'Delete a user-level custom agent profile',
      tags: ['agent-profiles'],
      operationId: 'deleteAgentProfile',
    },
    async (req, reply) => {
      try {
        const result = await core.accessor
          .get(IUserAgentProfileManagementService)
          .delete(
            readString((req.params as { name: string }).name),
            readString((req.query as { etag: string }).etag),
          );
        reply.send(
          okEnvelope(
            {
              deleted: true as const,
              ...(result.refreshError === undefined ? {} : { refresh_error: result.refreshError }),
            },
            req.id,
          ),
        );
      } catch (error) {
        if (sendMappedError(reply, req.id, error)) return;
        throw error;
      }
    },
  );
  app.delete(deleteRoute.path, deleteRoute.options, deleteRoute.handler as AgentProfileRouteHandler);
}

function toInput(body: unknown): {
  name: string;
  description: string;
  prompt: string;
  color?: never;
  model?: never;
  effort?: never;
  tools?: never;
  injectAgentsMd?: boolean;
  enabled?: boolean;
} {
  const raw = body as Record<string, unknown>;
  return {
    name: readString(raw['name']),
    description: readString(raw['description']),
    prompt: readString(raw['prompt']),
    ...(raw['color'] === undefined ? {} : { color: raw['color'] as never }),
    ...(raw['model'] === undefined ? {} : { model: raw['model'] as never }),
    ...(raw['effort'] === undefined ? {} : { effort: raw['effort'] as never }),
    ...(raw['tools'] === undefined ? {} : { tools: raw['tools'] as never }),
    ...(raw['inject_agents_md'] === undefined
      ? {}
      : { injectAgentsMd: raw['inject_agents_md'] as boolean }),
    ...(raw['enabled'] === undefined ? {} : { enabled: raw['enabled'] as boolean }),
  };
}

function toWireSummary(agent: UserAgentProfileSummary): {
  name: string;
  description: string;
  path: string;
  color?: UserAgentProfileSummary['color'];
  model?: string;
  effort?: string;
  tools: readonly string[] | null;
  inject_agents_md: boolean;
  enabled: boolean;
} {
  return {
    name: agent.name,
    description: agent.description,
    path: agent.path,
    ...(agent.color === undefined ? {} : { color: agent.color }),
    ...(agent.model === undefined ? {} : { model: agent.model }),
    ...(agent.effort === undefined ? {} : { effort: agent.effort }),
    tools: agent.tools,
    inject_agents_md: agent.injectAgentsMd,
    enabled: agent.enabled,
  };
}

function toWireDetail(agent: UserAgentProfileDetail) {
  return { ...toWireSummary(agent), prompt: agent.prompt, etag: agent.etag };
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function sendMappedError(
  reply: { send(payload: unknown): unknown },
  requestId: string,
  error: unknown,
): boolean {
  if (!(error instanceof UserAgentProfileError)) return false;
  const code =
    error.kind === 'not_found'
      ? ErrorCode.AGENT_PROFILE_NOT_FOUND
      : error.kind === 'already_exists'
        ? ErrorCode.AGENT_PROFILE_ALREADY_EXISTS
        : error.kind === 'stale'
          ? ErrorCode.AGENT_PROFILE_STALE
          : ErrorCode.VALIDATION_FAILED;
  reply.send(errEnvelope(code, error.message, requestId));
  return true;
}
