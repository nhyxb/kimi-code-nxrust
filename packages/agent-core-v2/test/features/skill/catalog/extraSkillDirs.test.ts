import { delimiter } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { IBootstrapService } from '#/app/bootstrap/bootstrap';
import type { IConfigService } from '#/app/config/config';
import {
  ENV_EXTRA_SKILL_DIRS,
  resolveExtraSkillDirs,
} from '#/features/skill/catalog/configSection';

function configOf(dirs: readonly string[]): Pick<IConfigService, 'get'> {
  return {
    get: <T>(domain: string): T =>
      (domain === 'extraSkillDirs' ? [...dirs] : undefined) as T,
  };
}

function bootstrapOf(env: Record<string, string | undefined>): Pick<IBootstrapService, 'getEnv'> {
  return {
    getEnv: (name: string) => env[name],
  };
}

describe('resolveExtraSkillDirs', () => {
  it('merges configured extra skill dirs with bundled dirs from the environment', () => {
    const envDirs = ['/bundled/skills', '/shared/skills'];
    expect(
      resolveExtraSkillDirs(
        configOf(['/configured/skills', '/shared/skills']),
        bootstrapOf({ [ENV_EXTRA_SKILL_DIRS]: envDirs.join(delimiter) }),
      ),
    ).toEqual(['/configured/skills', '/shared/skills', '/bundled/skills']);
  });

  it('ignores blank entries and missing env values', () => {
    expect(resolveExtraSkillDirs(configOf([]), bootstrapOf({}))).toEqual([]);
    expect(
      resolveExtraSkillDirs(
        configOf([]),
        bootstrapOf({ [ENV_EXTRA_SKILL_DIRS]: ` ${delimiter} /only \n ${delimiter}` }),
      ),
    ).toEqual(['/only']);
  });
});
