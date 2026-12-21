import type { CapabilitySnapshot } from '../capabilities';
import type { Connector } from '../connectors';
import type { TwinBuildingSnapshot } from '../twin-building';
import type { AgentProfile, AgentRoom, Attachment, AvatarStyle } from './agents';
import type {
  Conversation,
  DailyActivity,
  Fact,
  Goal,
  GoalList,
  LifeEvent,
  Person,
  Profile,
  Relationship,
  Source,
} from './cognition';
import type { Artifact, Automation, Project, Task } from './tasks';

export type {
  Connector,
  ConnectorKind,
  ConnectorStatus,
  ConnectorTool,
  SaveConnector,
  ConnectorTestResult,
  ConnectorAuthMode,
  ConnectorOAuthConfig,
  ConnectorOAuthPublic,
  ConnectorOAuthStart,
  ConnectorOAuthStatus,
} from '../connectors';

export interface RuntimeCapabilities {
  executionNode: 'current-computer';
  adapters: Array<{
    id: 'local-demo' | 'codex-app-server';
    available: boolean;
    version?: string;
    modelExecution: boolean;
    description: string;
  }>;
  provider: {
    provider: ProviderSettings['provider'];
    model: string;
    api: ProviderSettings['api'];
    configured: boolean;
    textConnectionTest: ProviderSettings['lastTest'] | null;
    toolCompatibility: 'not_verified';
    multimodalCompatibility: 'not_verified';
  };
  features: Record<string, boolean>;
  limitations: string[];
  openJarvis: {
    integration: 'design-reference';
    commit: string;
    codeReused: false;
    installed: false;
  };
}

export interface ProviderSettings {
  provider:
    | 'moonshot'
    | 'deepseek'
    | 'openai'
    | 'openrouter'
    | 'anthropic'
    | 'gemini'
    | 'qwen'
    | 'glm'
    | 'doubao'
    | 'minimax'
    | 'custom';
  model: string;
  baseUrl: string;
  api: 'responses' | 'chat_completions' | 'messages';
  appTitle?: string;
  hasKey: boolean;
  keyHint?: string;
  reasoningEffort: 'low' | 'medium' | 'high' | 'max';
  lastTest?: { ok: boolean; at: string; message: string };
}

export interface ModelConnection extends ProviderSettings {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface ModelConnectionList {
  connections: ModelConnection[];
  defaultConnectionId: string;
}

export interface Computer {
  id: string;
  name: string;
  platform: string;
  status: 'online' | 'offline';
  workspace: string;
  codexAvailable: boolean;
  codexVersion?: string;
  checkedAt?: string;
}

/** A user-selected approval policy; resolved once for each running attempt. */
export type ApprovalMode = 'ask' | 'auto' | 'full';

export interface ExecutionSettings {
  approvalMode: ApprovalMode;
}

export interface Bootstrap {
  capabilities?: CapabilitySnapshot;
  twinBuilding?: TwinBuildingSnapshot;
  executionSettings?: ExecutionSettings;
  executionPolicy?: 'showcase' | 'personal';
  connectors?: Connector[];
  attachments?: Attachment[];
  defaultAgentAvatarStyle?: AvatarStyle;
  dailyActivities?: DailyActivity[];
  projects: Project[];
  version: string;
  profile: Profile;
  sources: Source[];
  facts: Fact[];
  people: Person[];
  relationships: Relationship[];
  events: LifeEvent[];
  conversations: Conversation[];
  goals: Goal[];
  goalLists?: GoalList[];
  agents: AgentProfile[];
  agentRooms: AgentRoom[];
  tasks: Task[];
  artifacts: Artifact[];
  automations: Automation[];
  settings: ProviderSettings;
  modelConnections: ModelConnection[];
  defaultConnectionId: string;
  computer: Computer;
}
