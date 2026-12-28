import { z } from 'zod';

export * from '@moonshot-ai/agent-core-v2/protocol/rest-hosts';

export const wslDistroSchema = z.object({
  name: z.string(),
  state: z.string(),
  version: z.number(),
  is_default: z.boolean(),
});
export type WslDistroResponse = z.infer<typeof wslDistroSchema>;

export const wslDistrosResponseSchema = z.object({
  available: z.boolean(),
  distros: z.array(wslDistroSchema),
  error: z.string().optional(),
});
export type WslDistrosResponse = z.infer<typeof wslDistrosResponseSchema>;
