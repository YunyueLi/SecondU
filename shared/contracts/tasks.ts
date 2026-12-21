import type { ContextRequest } from '../cognition-context';
import type { RemoteRun } from '../remote-computer-types';
import type { TeamConfiguration, TeamRun, WorkflowPlan } from '../team-run-types';
import type { TwinProactiveMessageOrigin, TwinProactiveTask } from '../twin-building';
import type { AgentRoom } from './agents';
import type { TaskFinanceWeekly } from './finance';
import type { ApprovalMode } from './settings';

export interface TaskTrace {
  taskId: string;
  roomId?: string;
  mode: 'demo' | 'live';
  status: TaskStatus;
  events: TaskEvent[];
  attempts: Array<{
    startedAt: string;
    endedAt: string | null;
    outcome: string;
    runtime: {
      adapter: string;
      executionNode: string;
      model?: string | null;
      provider?: string;
      api?: string;
    } | null;
    wallClockMs: number;
  }>;
  measurements: {
    wallClockMs: number;
    includesApprovalWait: true;
    agentRunCount: number;
    approvalRequestCount: number;
    artifactCount: number;
    inputTokens: null;
    outputTokens: null;
    costUsd: null;
    energyJoules: null;
    quality: 'not_assessed';
  };
  notes: string[];
}

export type TaskStatus =
  | 'queued'
  | 'running'
  | 'needs_input'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export interface TaskReaction {
  value: 'up' | 'down';
  reason?: 'not_helpful' | 'inaccurate' | 'instructions' | 'personal_context' | 'other';
  comment?: string;
  updatedAt: string;
}

export interface TaskMessage {
  origin?: TwinProactiveMessageOrigin;
  reaction?: TaskReaction;
  contextEventIds?: Partial<Record<'context' | 'evidence' | 'personal_context', string>>;
  attachmentIds?: string[];
  recipientIds?: string[];
  replyToMessageId?: string;
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  agentId?: string;
}

/** Optional display metadata. Legacy events remain valid without a lifecycle. */
export interface TaskEventActivity {
  kind: 'command' | 'file_change' | 'tool' | 'web_search' | 'connector' | 'message';
  phase: 'running' | 'completed' | 'failed' | 'rejected';
  callId?: string;
  name?: string;
  messagePhase?: 'commentary' | 'final_answer';
}

export interface TaskEvent {
  teamNodeId?: string;
  id: string;
  type: string;
  label: string;
  detail?: string;
  createdAt: string;
  agentId?: string;
  activity?: TaskEventActivity;
}

export interface Approval {
  id: string;
  title: string;
  description: string;
  status: 'pending' | 'approved' | 'rejected';
  details?: string;
}

export interface Project {
  id: string;
  name: string;
  kind: 'local' | 'remote';
  path?: string;
  url?: string;
  description: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  execution: { status: 'ready' | 'unavailable'; reason?: string };
}

export interface Task {
  workflowPlans?: WorkflowPlan[];
  capabilityAuthoring?: { kind: 'expert' | 'team' | 'skill'; baseFiles?: Record<string, string> };
  financeWeekly?: TaskFinanceWeekly;
  proactive?: TwinProactiveTask;
  forkedFrom?: { taskId: string; messageId: string };
  revisionTaskIds?: string[];
  team?: TeamConfiguration;
  teamRuns?: TeamRun[];
  approvalMode?: ApprovalMode | null;
  resolvedApprovalMode?: ApprovalMode;
  contextUsage?: TaskContextUsage;
  remoteExecution?: {
    runId: string;
    computerId: string;
    computerName: string;
    status: RemoteRun['status'];
    dispatch: RemoteRun['dispatch'];
    observation: RemoteRun['observation'];
    cursor: number;
    fileCount: number;
    cancelRequested: boolean;
  };
  contextRequest?: ContextRequest;
  digitalTwinEnabled?: boolean;
  connectorIds?: string[];
  archived?: boolean;
  projectId?: string;
  interaction?: 'chat' | 'task';
  connectionId?: string;
  id: string;
  title: string;
  prompt: string;
  agentIds: string[];
  contextFactIds: string[];
  mode: 'live' | 'demo';
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
  messages: TaskMessage[];
  events: TaskEvent[];
  artifactIds: string[];
  approvals: Approval[];
  error?: string;
  threadId?: string;
  roomId?: string;
}

export interface ArtifactVersion {
  version: number;
  content: string;
  encoding?: 'data-url';
  size?: number;
  mime?: string;
  createdAt: string;
  author: string;
}

export interface Artifact {
  teamOrigin?: { runId: string; nodeId: string; agentId: string; sourcePath: string };
  classification?: 'artifact' | 'reply_snapshot';
  origin?: {
    kind: 'workspace' | 'demo' | 'user' | 'legacy_reply' | 'application';
    messageId?: string;
    sha256?: string;
    eventIds?: string[];
    classifiedAt?: string;
  };
  reviewStatus?: 'pending' | 'ready';
  id: string;
  taskId: string;
  name: string;
  type: 'markdown' | 'text' | 'html' | 'code';
  content: string;
  encoding?: 'data-url';
  size?: number;
  mime?: string;
  version: number;
  versions: ArtifactVersion[];
  updatedAt: string;
}

export interface Automation {
  kind?: 'agent_task' | 'finance_weekly';
  financeCurrency?: string;
  id: string;
  title: string;
  prompt: string;
  enabled: boolean;
  trigger: 'daily' | 'interval' | 'source_import';
  time?: string;
  intervalMinutes?: number;
  agentIds: string[];
  mode: 'live' | 'demo';
  nextRunAt?: string;
  lastRunAt?: string;
  lastTaskId?: string;
  projectId?: string;
  connectionId?: string;
  digitalTwinEnabled?: boolean;
  contextRequest?: ContextRequest;
  connectorIds?: string[];
  contextFactIds?: string[];
  approvalMode?: ApprovalMode | null;
}

export interface CreateTask {
  contextRequest?: ContextRequest;
  digitalTwinEnabled?: boolean;
  connectorIds?: string[];
  attachmentIds?: string[];
  projectId?: string;
  connectionId?: string;
  prompt: string;
  title?: string;
  agentIds?: string[];
  contextFactIds?: string[];
  mode: 'live' | 'demo';
}

/** Only measurements reported by the runtime; null means unavailable. */
export interface TaskContextUsage {
  agentId?: string;
  model?: string;
  threadId?: string;
  usedTokens: number | null;
  contextWindow: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  updatedAt: string;
  source: 'runtime';
}

export interface TaskRevisionResult {
  task: Task;
  room?: AgentRoom;
  reused: boolean;
  startError?: { code: string; message: string };
}
