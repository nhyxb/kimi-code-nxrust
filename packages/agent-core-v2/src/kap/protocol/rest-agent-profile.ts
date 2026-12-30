import { z } from 'zod';

export const agentProfileNameSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const agentProfileParamsSchema = z.object({
  name: agentProfileNameSchema,
});

export const AGENT_PROFILE_COLORS = [
  'orange',
  'red',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'gray',
] as const;

export type AgentProfileColor = (typeof AGENT_PROFILE_COLORS)[number];

export const agentProfileColorSchema = z.enum(AGENT_PROFILE_COLORS);

export const agentProfileSummarySchema = z.object({
  name: z.string(),
  description: z.string(),
  path: z.string(),
  color: agentProfileColorSchema.optional(),
  model: z.string().optional(),
  effort: z.string().optional(),
  tools: z.array(z.string()).nullable(),
  inject_agents_md: z.boolean(),
  enabled: z.boolean(),
});

export const agentProfileDetailSchema = agentProfileSummarySchema.extend({
  prompt: z.string(),
  etag: z.string(),
});

export const skippedAgentProfileSchema = z.object({
  path: z.string(),
  reason: z.string(),
});

export const listAgentProfilesResponseSchema = z.object({
  root: z.string(),
  agents: z.array(agentProfileSummarySchema),
  skipped: z.array(skippedAgentProfileSchema),
});

export const getAgentProfileResponseSchema = z.object({
  agent: agentProfileDetailSchema,
});

const agentProfileFieldsSchema = z.object({
  color: agentProfileColorSchema.nullable().optional(),
  model: z.string().min(1).nullable().optional(),
  effort: z.string().min(1).nullable().optional(),
  tools: z.array(z.string().min(1)).nullable().optional(),
  inject_agents_md: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export const createAgentProfileRequestSchema = agentProfileFieldsSchema
  .extend({
    name: agentProfileNameSchema,
    description: z.string().min(1),
    prompt: z.string().min(1),
  })
  .strict();

export const updateAgentProfileRequestSchema = agentProfileFieldsSchema
  .extend({
    new_name: agentProfileNameSchema.optional(),
    description: z.string().min(1),
    prompt: z.string().min(1),
    etag: z.string().min(1),
  })
  .strict();

export const deleteAgentProfileQuerySchema = z.object({
  etag: z.string().min(1),
});

export const agentProfileMutationResultSchema = z.object({
  agent: agentProfileDetailSchema,
  refresh_error: z.string().optional(),
});

export const deleteAgentProfileResultSchema = z.object({
  deleted: z.literal(true),
  refresh_error: z.string().optional(),
});

export const refreshAgentProfilesResultSchema = z.object({
  refreshed: z.literal(true),
  refresh_error: z.string().optional(),
});
