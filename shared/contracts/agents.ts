import type { AgentCapabilities } from '../capabilities';
import type { TeamConfiguration } from '../team-run-types';
import type { ApprovalMode } from './settings';
import type { Task } from './tasks';

export type {
  AgentCapabilities,
  CapabilitySnapshot,
  CapabilityPackage,
  CapabilitySkill,
  CapabilityPreview,
} from '../capabilities';
export type { TeamConfiguration, TeamRun, TeamRunNode, TeamWorkflowStage } from '../team-run-types';

export type AvatarStyle =
  | 'pixelArt'
  | 'notionists'
  | 'openPeeps'
  | 'lorelei'
  | 'micah'
  | 'adventurer'
  | 'avataaars'
  | 'bottts'
  | 'thumbs'
  | 'shapes';

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  instructions: string;
  capabilities?: AgentCapabilities;
  sourceUrl?: string;
  connectionId?: string;
  avatarStyle?: AvatarStyle;
  avatarImage?: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'image' | 'text' | 'file';
  url: string;
  createdAt: string;
}

export type AttachmentRef = Attachment;

export interface AgentRoomReaction {
  emoji: string;
  actor: 'self';
  createdAt: string;
}

export interface AgentRoomMessage {
  reactions?: AgentRoomReaction[];
  attachmentIds?: string[];
  recipientIds?: string[];
  replyToMessageId?: string;
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  agentId?: string;
  taskId?: string;
  taskMessageId?: string;
  demo?: boolean;
}

export interface AgentRoom {
  forkedFrom?: { roomId: string; messageId: string };
  team?: TeamConfiguration;
  approvalMode?: ApprovalMode | null;
  digitalTwinEnabled?: boolean;
  connectorIds?: string[];
  archived?: boolean;
  projectId?: string;
  id: string;
  title: string;
  kind: 'direct' | 'group';
  agentIds: string[];
  mode: 'demo' | 'live';
  createdAt: string;
  updatedAt: string;
  messages: AgentRoomMessage[];
  taskIds: string[];
  activeTaskId?: string;
  demo?: boolean;
}

export interface AgentRoomTaskResult {
  room: AgentRoom;
  task: Task;
}
