import { delimiter } from 'node:path';

import { z } from 'zod';

import { parseBooleanEnv } from '#/_base/utils/env';
import type { IBootstrapService } from '#/app/bootstrap/bootstrap';
import {
  type ConfigStripEnv,
  type EnvBindings,
  envBindings,
  type IConfigService,
} from '#/app/config/config';
import { registerConfigSection } from '#/app/config/configSectionContributions';

export const EXTRA_SKILL_DIRS_SECTION = 'extraSkillDirs';
export const ExtraSkillDirsConfigSchema = z.array(z.string()).optional();
export type ExtraSkillDirsConfig = z.infer<typeof ExtraSkillDirsConfigSchema>;

export const ENV_EXTRA_SKILL_DIRS = 'KIMI_CODE_EXTRA_SKILL_DIRS';

export function resolveExtraSkillDirs(
  config: Pick<IConfigService, 'get'>,
  bootstrap: Pick<IBootstrapService, 'getEnv'>,
): readonly string[] {
  const configured = config.get<ExtraSkillDirsConfig>(EXTRA_SKILL_DIRS_SECTION) ?? [];
  const fromEnv = (bootstrap.getEnv(ENV_EXTRA_SKILL_DIRS) ?? '')
    .split(delimiter)
    .map((dir) => dir.trim())
    .filter((dir) => dir.length > 0);
  return [...new Set([...configured, ...fromEnv])];
}

registerConfigSection(EXTRA_SKILL_DIRS_SECTION, ExtraSkillDirsConfigSchema, {
  defaultValue: [],
});

export const MERGE_ALL_AVAILABLE_SKILLS_SECTION = 'mergeAllAvailableSkills';
export const MergeAllAvailableSkillsConfigSchema = z.boolean().optional();
export type MergeAllAvailableSkillsConfig = z.infer<typeof MergeAllAvailableSkillsConfigSchema>;

registerConfigSection(MERGE_ALL_AVAILABLE_SKILLS_SECTION, MergeAllAvailableSkillsConfigSchema, {
  defaultValue: true,
});

export const SKILLS_SECTION = 'skills';

export const SkillConfigEntrySchema = z
  .object({
    name: z.string().min(1).optional(),
    path: z.string().min(1).optional(),
    enabled: z.boolean(),
  })
  .refine((entry) => (entry.name === undefined) !== (entry.path === undefined), {
    error: 'exactly one of "name" or "path" must be provided',
  });

export const SkillsConfigSchema = z
  .object({
    config: z.array(SkillConfigEntrySchema).optional(),
  })
  .optional();

export type SkillConfigEntry = z.infer<typeof SkillConfigEntrySchema>;
export type SkillsConfig = z.infer<typeof SkillsConfigSchema>;

registerConfigSection(SKILLS_SECTION, SkillsConfigSchema, {
  defaultValue: {},
});

export const BUILTIN_PRODUCT_SKILLS_SECTION = 'builtinProductSkills';
export const BuiltinProductSkillsConfigSchema = z.boolean().optional();
export type BuiltinProductSkillsConfig = z.infer<typeof BuiltinProductSkillsConfigSchema>;

export const BUILTIN_PRODUCT_SKILLS_ENV = 'KIMI_CODE_BUILTIN_PRODUCT_SKILLS';

export const builtinProductSkillsEnvBindings: EnvBindings<BuiltinProductSkillsConfig> =
  envBindings(BuiltinProductSkillsConfigSchema, {
    env: BUILTIN_PRODUCT_SKILLS_ENV,
    parse: parseBooleanEnv,
  });

export const stripBuiltinProductSkillsEnv: ConfigStripEnv<BuiltinProductSkillsConfig> = (
  value,
  raw,
  getEnv,
) => {
  if (getEnv === undefined) return value;
  if (parseBooleanEnv(getEnv(BUILTIN_PRODUCT_SKILLS_ENV)) === undefined) return value;
  return typeof raw === 'boolean' ? raw : undefined;
};

registerConfigSection(BUILTIN_PRODUCT_SKILLS_SECTION, BuiltinProductSkillsConfigSchema, {
  defaultValue: true,
  env: builtinProductSkillsEnvBindings,
  stripEnv: stripBuiltinProductSkillsEnv,
});

export function builtinProductSkillsEnabled(config: IConfigService): boolean {
  return config.get<BuiltinProductSkillsConfig>(BUILTIN_PRODUCT_SKILLS_SECTION) !== false;
}
