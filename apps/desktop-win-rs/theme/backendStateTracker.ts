export type CompanionBackendState =
  | 'idle'
  | 'thinking'
  | 'streaming'
  | 'awaiting-approval'
  | 'command-error'
  | 'task-complete';

export interface CompanionBackendSnapshot {
  readonly state: CompanionBackendState;
  readonly detail?: string;
}

export const BACKEND_FRAME_EVENT = 'kimi:backend-ws-frame';
export const ACTIVE_SESSION_EVENT = 'kimi:backend-session-active';
export const TASK_COMPLETE_HOLD_MS = 8_000;

type Listener = (snapshot: CompanionBackendSnapshot) => void;
type Frame = Record<string, unknown>;

const ERROR_END_REASONS: ReadonlySet<string> = new Set(['error', 'blocked', 'filtered']);
const FAILED_TASK_OUTCOMES: ReadonlySet<string> = new Set([
  'failed',
  'timed_out',
  'killed',
  'lost',
]);

const COMPANION_FRAME_TYPES: ReadonlySet<string> = new Set([
  'interaction',
  'turn',
  'turn.started',
  'turn.updated',
  'turn.ended',
  'item',
  'item.started',
  'item.updated',
  'item.ended',
  'item.removed',
  'item.delta',
  'reasoning',
  'item.reasoning',
  'task',
  'task.output',
  'agent',
  'notice',
  'session',
]);

const ANONYMOUS_APPROVAL = '__anonymous_approval__';

function asRecord(value: unknown): Frame | null {
  return typeof value === 'object' && value !== null ? (value as Frame) : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function nested(record: Frame | null, key: string): Frame | null {
  return record === null ? null : asRecord(record[key]);
}

function snippet(text: string, max = 120): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

export class BackendCompanionStateMachine {
  private state: CompanionBackendState = 'idle';
  private detail: string | undefined;
  private activeSessionId: string | null = null;
  private readonly pendingApprovals = new Set<string>();
  private readonly approvalKeyByItem = new Map<string, string>();
  private sessionPendingApproval = false;
  private approvalDetail: string | undefined;
  private errorSticky = false;
  private errorDetail: string | undefined;
  private phase: 'idle' | 'thinking' | 'streaming' = 'idle';
  private phaseDetail: string | undefined;
  private completionAt: number | null = null;
  private observedFrames = false;
  private lastAgentStatus: 'idle' | 'running' | 'ended' | null = null;
  private turnInterrupted = false;
  private lastSessionErrorKey: string | null = null;
  private dismissedSessionErrorKey: string | null = null;
  private readonly itemKinds = new Map<string, string>();
  private readonly listeners = new Set<Listener>();

  get snapshot(): CompanionBackendSnapshot {
    return this.detail === undefined
      ? { state: this.state }
      : { state: this.state, detail: this.detail };
  }

  get currentState(): CompanionBackendState {
    return this.state;
  }

  get currentDetail(): string | undefined {
    return this.detail;
  }

  get sessionId(): string | null {
    return this.activeSessionId;
  }

  hasObservedFrames(): boolean {
    return this.observedFrames;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onSessionChanged(sessionId: string | null): void {
    if (this.activeSessionId === sessionId) return;
    this.activeSessionId = sessionId;
    this.pendingApprovals.clear();
    this.approvalKeyByItem.clear();
    this.sessionPendingApproval = false;
    this.approvalDetail = undefined;
    this.errorSticky = false;
    this.errorDetail = undefined;
    this.phase = 'idle';
    this.phaseDetail = undefined;
    this.completionAt = null;
    this.lastAgentStatus = null;
    this.turnInterrupted = false;
    this.lastSessionErrorKey = null;
    this.dismissedSessionErrorKey = null;
    this.itemKinds.clear();
    this.recompute();
  }

  consume(rawFrame: unknown): CompanionBackendSnapshot {
    const unwrapped = asRecord(rawFrame);
    const frame =
      unwrapped !== null && asRecord(unwrapped['detail']) !== null && !('type' in unwrapped)
        ? (unwrapped['detail'] as Frame)
        : unwrapped;
    if (frame === null) return this.snapshot;

    const type = asString(frame['type']);
    if (type === undefined || !COMPANION_FRAME_TYPES.has(type)) return this.snapshot;

    if (type === 'session') {
      const session = nested(frame, 'session');
      const sessionId = asString(session?.['id']);
      if (this.activeSessionId === null) return this.snapshot;
      if (sessionId !== undefined && sessionId !== this.activeSessionId) return this.snapshot;
      this.observedFrames = true;
      this.handleSessionSnapshot(frame);
      return this.snapshot;
    }

    const frameSessionId = asString(frame['session_id']);
    if (frameSessionId !== undefined && this.activeSessionId !== null && frameSessionId !== this.activeSessionId) {
      return this.snapshot;
    }
    if (frameSessionId !== undefined && this.activeSessionId === null) {
      this.activeSessionId = frameSessionId;
    }

    this.observedFrames = true;

    switch (type) {
      case 'interaction':
        this.handleInteraction(frame);
        break;
      case 'turn.started':
      case 'turn.ended':
      case 'turn.updated':
      case 'turn':
        this.handleTurn(frame, type);
        break;
      case 'item.started':
      case 'item.ended':
        this.handleItemLifecycle(frame, type);
        break;
      case 'item.removed':
        this.handleItemRemoved(frame);
        break;
      case 'item.updated':
        this.handleItemUpdated(frame);
        break;
      case 'item.delta':
        this.handleItemDelta(frame);
        break;
      case 'reasoning':
      case 'item.reasoning':
        this.markThinking(undefined, true);
        break;
      case 'task':
        this.handleTask(frame);
        break;
      case 'task.output':
        this.markStreaming(asString(frame['task_id']));
        break;
      case 'agent':
        this.handleAgent(frame);
        break;
      case 'notice':
        this.handleNotice(frame);
        break;
      default:
        break;
    }

    return this.snapshot;
  }

  dismiss(): CompanionBackendSnapshot {
    this.errorSticky = false;
    this.errorDetail = undefined;
    this.completionAt = null;
    this.phase = 'idle';
    this.phaseDetail = undefined;
    if (this.lastSessionErrorKey !== null) {
      this.dismissedSessionErrorKey = this.lastSessionErrorKey;
    }
    this.recompute();
    return this.snapshot;
  }

  expireComplete(now = Date.now()): boolean {
    if (this.state !== 'task-complete' || this.completionAt === null) return false;
    if (now - this.completionAt < TASK_COMPLETE_HOLD_MS) return false;
    this.completionAt = null;
    this.phase = 'idle';
    this.recompute();
    return true;
  }

  private handleInteraction(frame: Frame): void {
    if (asString(frame['kind']) !== 'approval') return;
    const id = asString(frame['interaction_id']) ?? asString(frame['tool_call_id']);
    const status = asString(frame['status']);
    if (status === 'pending') {
      this.pendingApprovals.add(id ?? ANONYMOUS_APPROVAL);
      const request = nested(frame, 'request');
      this.approvalDetail = asString(request?.['tool_name']) ?? this.approvalDetail;
    } else if (status === 'ended') {
      if (id !== undefined) {
        this.dropApprovalKey(id);
      } else {
        this.pendingApprovals.clear();
        this.approvalKeyByItem.clear();
        this.approvalDetail = undefined;
      }
      this.sessionPendingApproval = false;
    }
    this.recompute();
  }

  private handleTurn(frame: Frame, type: string): void {
    const turn = nested(frame, 'turn');
    const turnId = asString(turn?.['turn_id']);
    if (turnId !== undefined && asString(turn?.['status']) === 'running') {
      this.beginTurn();
      return;
    }

    const status = asString(turn?.['status']) ?? asString(frame['status']);
    const endedAt =
      asString(turn?.['ended_at']) ?? asString(frame['ended_at']) ?? asString(frame['end_time']);
    const endReason =
      asString(turn?.['end_reason']) ??
      asString(frame['end_reason']) ??
      asString(frame['turn_end_reason']);
    const outcome = asString(turn?.['outcome']) ?? asString(frame['outcome']);
    const stepOutcome = asString(nested(frame, 'step')?.['outcome']);

    if (stepOutcome === 'completed') {
      this.clearError();
    }

    if (ERROR_END_REASONS.has(endReason ?? '') || outcome === 'failed') {
      this.markError(this.errorTextFrom(turn) ?? this.errorTextFrom(frame));
      return;
    }

    if (type === 'turn.started' || (status === 'running' && endedAt === undefined)) {
      this.beginTurn();
      return;
    }

    if (status === 'ended' || endedAt !== undefined || type === 'turn.ended' || outcome !== undefined) {
      this.clearError();
      if (outcome === 'interrupted') {
        this.turnInterrupted = true;
        this.phase = 'idle';
        this.phaseDetail = undefined;
        this.completionAt = null;
        this.recompute();
        return;
      }
      this.markComplete();
      return;
    }

    if (stepOutcome === 'failed') {
      this.markThinking();
      return;
    }

    this.markThinking();
  }

  private handleItemLifecycle(frame: Frame, type: string): void {
    const item = nested(frame, 'item');
    if (item === null) return;
    const itemType = asString(item['type']);
    const id = asString(item['item_id']);
    if (id !== undefined && itemType !== undefined) this.itemKinds.set(id, itemType);

    if (itemType === 'reasoning') {
      this.markThinking(undefined, true);
    } else if (itemType === 'notification' && asString(item['severity']) === 'error') {
      this.markError(asString(item['title']) ?? asString(item['body']));
    } else if (itemType === 'assistant_message') {
      if (asString(item['text']) !== undefined) this.markStreaming();
      else this.markThinking();
    } else if (itemType === 'tool_call') {
      this.handleToolCall(item, id);
    } else if (itemType === 'user_message') {
      this.beginTurn();
    }

    if (type === 'item.ended') {
      this.clearApprovalForItem(item, id);
      if (id !== undefined) this.itemKinds.delete(id);
    }
  }

  private handleItemRemoved(frame: Frame): void {
    const id = asString(frame['item_id']);
    if (id === undefined) return;
    this.itemKinds.delete(id);
    this.clearApprovalForItem({}, id);
    this.recompute();
  }

  private handleItemUpdated(frame: Frame): void {
    const set = nested(frame, 'set') ?? nested(frame, 'item');
    if (set === null) return;
    const id = asString(frame['item_id']) ?? asString(set['item_id']);
    if (id !== undefined) this.itemKinds.set(id, asString(set['type']) ?? this.itemKinds.get(id) ?? 'tool_call');
    this.handleToolCall(set, id);
  }

  private handleItemDelta(frame: Frame): void {
    const field = asString(frame['field']);
    const id = asString(frame['item_id']);
    const kind = id === undefined ? undefined : this.itemKinds.get(id);
    if (field === 'reasoning' || kind === 'reasoning') {
      this.markThinking(undefined, true);
      return;
    }
    if (asString(frame['type']) === 'reasoning') {
      this.markThinking(undefined, true);
      return;
    }
    if (field === 'text' || field === 'input_text' || field === 'output') {
      this.markStreaming();
    }
  }

  private handleToolCall(item: Frame, id: string | undefined): void {
    const stage = asString(item['stage']);
    const error = asString(item['error']);
    const output = asString(item['output']);

    if (stage !== 'awaiting_approval' && (stage === 'executing' || error !== undefined || output !== undefined)) {
      this.clearApprovalForItem(item, id);
    }

    if (stage === 'awaiting_approval') {
      const interactionId = asString(item['interaction_id']);
      const toolCallId = asString(item['tool_call_id']);
      const key = interactionId ?? id ?? toolCallId ?? ANONYMOUS_APPROVAL;
      this.pendingApprovals.add(key);
      for (const alias of [interactionId, id, toolCallId]) {
        if (alias !== undefined) this.approvalKeyByItem.set(alias, key);
      }
      this.approvalDetail = asString(item['name']) ?? this.approvalDetail;
      this.recompute();
      return;
    }

    if (error !== undefined) {
      this.markError(asString(item['name']) === undefined ? error : `${item['name'] as string}: ${error}`);
      return;
    }
    if (stage === 'executing' || output !== undefined || asString(item['input_text']) !== undefined) {
      this.markStreaming(asString(item['name']));
      return;
    }
    this.recompute();
  }

  private handleTask(frame: Frame): void {
    const error = asString(frame['error']);
    const outcome = asString(frame['outcome']);
    if (error !== undefined) {
      this.markError(error);
      return;
    }
    if (outcome !== undefined && FAILED_TASK_OUTCOMES.has(outcome)) {
      this.markError(asString(frame['result_summary']) ?? asString(frame['description']));
      return;
    }
    if (outcome === 'completed') {
      this.markComplete();
      return;
    }
    if (asString(frame['status']) === 'running') {
      this.markThinking(asString(frame['description']));
      return;
    }
    if (outcome !== undefined) this.markComplete();
  }

  private handleAgent(frame: Frame): void {
    const status = asString(frame['status']);
    if (status === 'running') {
      this.lastAgentStatus = 'running';
      this.turnInterrupted = false;
      this.beginTurn();
      return;
    }
    if (status === 'idle') {
      const wasRunning = this.lastAgentStatus === 'running';
      this.lastAgentStatus = 'idle';
      if (wasRunning && !this.turnInterrupted) this.markComplete();
      return;
    }
    if (status === 'ended') {
      this.lastAgentStatus = 'ended';
    }
  }

  private handleNotice(frame: Frame): void {
    const level = asString(frame['level']) ?? asString(frame['severity']);
    if (level === 'error') {
      this.markError(asString(frame['detail']) ?? asString(frame['title']));
    }
  }

  private handleSessionSnapshot(frame: Frame): void {
    const session = nested(frame, 'session');
    if (session === null) return;
    const sessionId = asString(session['id']) ?? this.activeSessionId ?? '';

    const pending = asString(session['pending_interaction']);
    if (pending !== undefined && pending !== 'approval') {
      this.pendingApprovals.clear();
      this.approvalKeyByItem.clear();
      this.sessionPendingApproval = false;
      this.approvalDetail = undefined;
    } else if (pending === 'approval') {
      this.sessionPendingApproval = true;
      this.approvalDetail = this.approvalDetail ?? '工具调用';
    }

    const lastOutcome = asString(session['last_turn_outcome']);
    const activity = asString(session['activity']);
    if (lastOutcome === 'failed' && activity !== 'turn') {
      const errorKey = `${sessionId}:${asString(session['updated_at']) ?? 'failed'}`;
      if (this.dismissedSessionErrorKey !== errorKey && this.lastSessionErrorKey !== errorKey) {
        this.lastSessionErrorKey = errorKey;
        this.markError('上一轮任务执行失败');
        return;
      }
    } else if (lastOutcome !== undefined && lastOutcome !== 'failed') {
      this.lastSessionErrorKey = null;
      this.dismissedSessionErrorKey = null;
    }

    if (activity === 'turn') this.markThinking();
    this.recompute();
  }

  private errorTextFrom(record: Frame | null): string | undefined {
    if (record === null) return undefined;
    const error = nested(record, 'error');
    if (error !== null) {
      return asString(error['message']) ?? asString(error['code']);
    }
    return asString(record['error']);
  }

  private clearApprovalForItem(item: Frame, id: string | undefined): void {
    const aliases = [id, asString(item['item_id']), asString(item['interaction_id']), asString(item['tool_call_id'])];
    let removed = false;
    for (const alias of aliases) {
      if (alias === undefined) continue;
      const key = this.approvalKeyByItem.get(alias) ?? alias;
      if (this.pendingApprovals.delete(key)) removed = true;
      this.approvalKeyByItem.delete(alias);
      for (const [mappedId, mappedKey] of this.approvalKeyByItem) {
        if (mappedKey === key) this.approvalKeyByItem.delete(mappedId);
      }
    }
    if (removed && this.pendingApprovals.size === 0) this.approvalDetail = undefined;
  }

  private dropApprovalKey(key: string): void {
    this.pendingApprovals.delete(key);
    for (const [alias, mappedKey] of this.approvalKeyByItem) {
      if (mappedKey === key) this.approvalKeyByItem.delete(alias);
    }
    if (this.pendingApprovals.size === 0) this.approvalDetail = undefined;
  }

  private beginTurn(): void {
    this.errorSticky = false;
    this.errorDetail = undefined;
    this.completionAt = null;
    this.phase = 'thinking';
    this.phaseDetail = undefined;
    this.pendingApprovals.clear();
    this.approvalKeyByItem.clear();
    this.sessionPendingApproval = false;
    this.approvalDetail = undefined;
    this.turnInterrupted = false;
    if (this.lastSessionErrorKey !== null) {
      this.dismissedSessionErrorKey = this.lastSessionErrorKey;
    }
    this.lastSessionErrorKey = null;
    this.recompute();
  }

  private clearError(): void {
    if (!this.errorSticky) return;
    this.errorSticky = false;
    this.errorDetail = undefined;
    this.lastSessionErrorKey = null;
  }

  private markThinking(detail?: string, force = false): void {
    if (force || this.phase !== 'streaming') {
      this.phase = 'thinking';
      this.phaseDetail = detail;
    }
    this.completionAt = null;
    this.recompute();
  }

  private markStreaming(detail?: string): void {
    this.phase = 'streaming';
    this.phaseDetail = detail;
    this.completionAt = null;
    this.recompute();
  }

  private markError(detail?: string): void {
    this.errorSticky = true;
    this.errorDetail = detail === undefined ? undefined : snippet(detail);
    this.phase = 'idle';
    this.phaseDetail = undefined;
    this.completionAt = null;
    this.recompute();
  }

  private markComplete(): void {
    if (this.errorSticky || this.hasPendingApproval()) return;
    this.phase = 'idle';
    this.phaseDetail = undefined;
    if (this.completionAt === null) this.completionAt = Date.now();
    this.recompute();
  }

  private hasPendingApproval(): boolean {
    return this.pendingApprovals.size > 0 || this.sessionPendingApproval;
  }

  private recompute(): void {
    let next: CompanionBackendState;
    let detail: string | undefined;
    if (this.hasPendingApproval()) {
      next = 'awaiting-approval';
      detail = this.approvalDetail;
    } else if (this.errorSticky) {
      next = 'command-error';
      detail = this.errorDetail;
    } else if (this.phase === 'streaming') {
      next = 'streaming';
      detail = this.phaseDetail;
    } else if (this.phase === 'thinking') {
      next = 'thinking';
      detail = this.phaseDetail;
    } else if (this.completionAt !== null) {
      next = 'task-complete';
      detail = undefined;
    } else {
      next = 'idle';
      detail = undefined;
    }
    this.commit(next, detail);
  }

  private commit(next: CompanionBackendState, detail: string | undefined): void {
    if (next === this.state && detail === this.detail) return;
    this.state = next;
    this.detail = detail;
    const snapshot = this.snapshot;
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {}
    }
  }
}
