import { createDecorator, type ServiceIdentifier } from '#/_base/di/instantiation';
import { CoreErrors } from '#/_base/errors/codes';
import { Error2 } from '#/_base/errors/errors';
import type { SkippedAgentFile } from '#/app/agentProfileCatalog/agentProfileContribution';
import type { AgentProfileColor } from '#/kap/protocol/rest-agent-profile';

export interface UserAgentProfileSummary {
  readonly name: string;
  readonly description: string;
  readonly path: string;
  readonly color?: AgentProfileColor;
  readonly model?: string;
  readonly effort?: string;
  readonly tools: readonly string[] | null;
  readonly injectAgentsMd: boolean;
  readonly enabled: boolean;
}

export interface UserAgentProfileDetail extends UserAgentProfileSummary {
  readonly prompt: string;
  readonly etag: string;
}

export interface UserAgentProfileList {
  readonly root: string;
  readonly agents: readonly UserAgentProfileSummary[];
  readonly skipped: readonly SkippedAgentFile[];
}

export interface UserAgentProfileInput {
  readonly name: string;
  readonly description: string;
  readonly prompt: string;
  readonly color?: AgentProfileColor | null;
  readonly model?: string | null;
  readonly effort?: string | null;
  readonly tools?: readonly string[] | null;
  readonly injectAgentsMd?: boolean;
  readonly enabled?: boolean;
}

export interface UserAgentProfileUpdateInput {
  readonly newName?: string;
  readonly description: string;
  readonly prompt: string;
  readonly etag: string;
  readonly color?: AgentProfileColor | null;
  readonly model?: string | null;
  readonly effort?: string | null;
  readonly tools?: readonly string[] | null;
  readonly injectAgentsMd?: boolean;
  readonly enabled?: boolean;
}

export interface UserAgentProfileRefreshResult {
  readonly refreshError?: string;
}

export interface UserAgentProfileMutationResult extends UserAgentProfileRefreshResult {
  readonly agent: UserAgentProfileDetail;
}

export type UserAgentProfileErrorKind = 'not_found' | 'already_exists' | 'stale' | 'validation';

export class UserAgentProfileError extends Error2 {
  constructor(
    readonly kind: UserAgentProfileErrorKind,
    message: string,
  ) {
    super(CoreErrors.codes.VALIDATION_FAILED, message, { name: 'UserAgentProfileError' });
  }
}

export interface IUserAgentProfileManagementService {
  readonly _serviceBrand: undefined;
  list(): Promise<UserAgentProfileList>;
  getProfile(name: string): Promise<UserAgentProfileDetail>;
  create(input: UserAgentProfileInput): Promise<UserAgentProfileMutationResult>;
  update(name: string, input: UserAgentProfileUpdateInput): Promise<UserAgentProfileMutationResult>;
  delete(name: string, etag: string): Promise<UserAgentProfileRefreshResult>;
  refresh(): Promise<UserAgentProfileRefreshResult>;
}

export const IUserAgentProfileManagementService: ServiceIdentifier<IUserAgentProfileManagementService> =
  createDecorator<IUserAgentProfileManagementService>('userAgentProfileManagement');
