import type { PermissionGateReviewer } from '#/agent/permissionGate/permissionGate';
import type { IAgentPermissionModeService } from '#/agent/permissionMode/permissionMode';
import type {
  IAgentPermissionPolicyService,
  PermissionPolicyEvaluation,
} from '#/agent/permissionPolicy/permissionPolicy';
import type {
  PermissionDecisionReason,
  PermissionMode,
  PermissionPolicyContext,
  PermissionPolicyResult,
} from '#/agent/permissionPolicy/types';
import { MCP_READ_ONLY_APPROVAL } from '#/agent/toolExecutor/toolPrepared';
import type { IFlagService } from '#/app/flag/flag';
import { isMcpToolName } from '#/tool/toolContract';

import { AUTO_REVIEW_FLAG_ID } from './flag';
import type { AutoReviewOutcome, IAutoReviewService } from './review';

const AUTO_REVIEW_ORIGIN = 'auto-review';

type AskPolicyResult = Extract<PermissionPolicyResult, { readonly kind: 'ask' }>;

export function createAutoReviewReviewer(
  flags: IFlagService,
  modes: IAgentPermissionModeService,
  policies: IAgentPermissionPolicyService,
  reviewService: Pick<IAutoReviewService, 'review'>,
  isEnabledOverride?: () => boolean,
): PermissionGateReviewer {
  return async (context, evaluation) => {
    const mode = modes.mode;
    const enabled = isEnabledOverride !== undefined
      ? isEnabledOverride()
      : flags.enabled(AUTO_REVIEW_FLAG_ID);
    if (
      !enabled ||
      mode === 'manual' ||
      (context.toolCall.name !== 'Bash' && !isMcpToolName(context.toolCall.name))
    ) {
      return undefined;
    }
    let askEval: PermissionPolicyEvaluation | undefined;
    if (evaluation.result.kind === 'ask') {
      askEval = evaluation;
    } else if (evaluation.result.kind === 'approve' && evaluation.result.unconditional === true) {
      const manual = await policies.evaluate(context, { mode: 'manual' });
      askEval = manual?.result.kind === 'ask' ? manual : undefined;
    }
    if (askEval?.result.kind !== 'ask' || !canDelegateReview(askEval.result, mode)) {
      return undefined;
    }
    if (
      evaluation.result.kind === 'approve' &&
      askEval.policyName === 'fallback-ask' &&
      isMcpToolName(context.toolCall.name) &&
      context.execution.isTrustedMcpReadOnly?.(context.args) === true
    ) {
      return {
        policyName: 'mcp-read-only',
        result: { kind: 'approve', executionMetadata: MCP_READ_ONLY_APPROVAL },
      };
    }
    const review = await reviewService.review(context, askEval.policyName);
    return resolveAutoReview(context, evaluation, askEval.result, review);
  };
}

function canDelegateReview(ask: AskPolicyResult, mode: PermissionMode): boolean {
  if (mode === 'manual' || ask.reviewable === 'never') return false;
  if (mode === 'yolo' && ask.reviewable === 'auto') return false;
  return true;
}

export function resolveAutoReview(
  context: PermissionPolicyContext,
  evaluation: PermissionPolicyEvaluation,
  baseAsk: AskPolicyResult,
  review: AutoReviewOutcome,
): PermissionPolicyEvaluation {
  if (review.decision === 'allow') {
    return {
      policyName: AUTO_REVIEW_ORIGIN,
      result: {
        kind: 'approve',
        reason: { ...baseAsk.reason, review_risk: review.risk },
        executionMetadata: evaluation.result.kind === 'approve' ? evaluation.result.executionMetadata : undefined,
      },
    };
  }
  return { policyName: AUTO_REVIEW_ORIGIN, result: denial(context, review, baseAsk.reason) };
}

function denial(
  context: PermissionPolicyContext,
  review: Exclude<AutoReviewOutcome, { readonly decision: 'allow' }>,
  baseReason?: PermissionDecisionReason,
): Extract<PermissionPolicyResult, { kind: 'deny' }> {
  if (review.decision === 'failed') {
    return {
      kind: 'deny',
      message: `Auto Review could not complete; the tool was not executed: ${review.reason} Do not retry the same action or attempt to fix the review configuration yourself. Try another approach, or finish the other tasks you can still do first; then, in your reply, tell the user that Auto Review failed, include this reason, and ask the user for authorization.`,
      reason: { ...baseReason, review_error: true },
    };
  }
  const suffix = review.reason !== undefined && review.reason.length > 0 ? ` ${review.reason}` : '';
  if (review.decision === 'escalate') {
    return {
      kind: 'deny',
      message: `Auto Review did not auto-run tool "${context.toolCall.name}" because user authorization is ambiguous.${suffix} Do not retry the same broad or irreversible action. Try another approach, or finish the other tasks you can still do first; then, in your reply, state the exact action and its target and ask the user for authorization.`,
      reason: { ...baseReason, review_risk: review.risk },
    };
  }
  const guidance = review.risk === 'high'
    ? 'High-risk actions cannot be authorized through Auto Review. Do not retry it or work around the review; try another approach or finish the other tasks you can still do first, then tell the user it was blocked and ask for authorization.'
    : 'Do not retry it or work around the review; try another approach, or finish the other tasks you can still do first; then, in your reply, state the exact action and its target and ask the user for authorization.';
  return {
    kind: 'deny',
    message: `Auto Review denied tool "${context.toolCall.name}"; it was not executed.${suffix} ${guidance}`,
    reason: { ...baseReason, review_risk: review.risk },
  };
}
