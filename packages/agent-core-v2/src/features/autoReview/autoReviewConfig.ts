import { z } from 'zod';

export const AUTO_REVIEW_INHERIT_MODEL = 'inherit';

export const AutoReviewConfigSchema = z.object({
  enabled: z.boolean().optional(),
  inheritCurrentModel: z.boolean().optional(),
  model: z.string().min(1).optional(),
  effort: z.string().min(1).optional(),
  timeoutMs: z.number().int().min(1000).max(120000).optional(),
});

export type AutoReviewConfig = z.infer<typeof AutoReviewConfigSchema>;
