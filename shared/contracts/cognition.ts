import type { TaskStatus } from './tasks';

export type {
  ContextRequest,
  ContextPurpose,
  FeedbackScope,
  TaskFeedbackRecord,
} from '../cognition-context';

export type FactKind =
  'preference' | 'value' | 'capability' | 'constraint' | 'identity' | 'decision';
export type PreferenceDomain = 'work' | 'taste' | 'general';
export type FactStatus = 'confirmed' | 'inferred' | 'candidate' | 'superseded';

export interface Source {
  id: string;
  title: string;
  kind: 'note' | 'conversation' | 'document' | 'feedback';
  text: string;
  createdAt: string;
  demo: boolean;
  captureId?: string;
  attachmentIds?: string[];
  upstreamSourceId?: string;
  memoryImport?: { schemaVersion: 1; filename: string; sha256: string; importedAt: string };
  activityImport?: {
    format: 'hither.activity.v1';
    sourceId: string;
    filename: string;
    sha256: string;
    importedAt: string;
  };
  import?: {
    platform: ChatImportPlatform;
    accountId: string;
    filename: string;
    sha256: string;
    importedAt: string;
  };
}

export interface FactRevision {
  kind?: FactKind;
  preferenceDomain?: PreferenceDomain;
  sourceIds?: string[];
  version: number;
  statement: string;
  status: FactStatus;
  reason: string;
  recordedAt: string;
}

export interface Fact {
  id: string;
  kind: FactKind;
  preferenceDomain?: PreferenceDomain;
  statement: string;
  status: FactStatus;
  sourceIds: string[];
  updatedAt: string;
  version: number;
  history: FactRevision[];
}

export type PortraitKind =
  'identity' | 'background' | 'preference' | 'experience' | 'goal' | 'boundary' | 'note';

export interface PortraitEntry {
  id: string;
  kind: PortraitKind;
  statement: string;
  status: FactStatus;
  sourceIds: string[];
  privacy: 'private' | 'sensitive';
  recordedAt: string;
  validFrom?: string;
  validTo?: string;
  note?: string;
}

export interface PersonPortrait {
  schema: 'hither.person.v1';
  version: number;
  updatedAt: string;
  entries: PortraitEntry[];
  history: Array<{ version: number; recordedAt: string; entries: PortraitEntry[] }>;
}

export interface Person {
  id: string;
  name: string;
  role: string;
  description: string;
  sourceIds: string[];
  portrait?: PersonPortrait;
}

export interface Relationship {
  id: string;
  from: string;
  to: string;
  label: string;
  description: string;
  sourceIds: string[];
}

export interface LifeEvent {
  endDate?: string;
  scope?: 'milestone' | 'note';
  attachmentIds?: string[];
  platform?: string;
  location?: string;
  id: string;
  date: string;
  title: string;
  description: string;
  category: string;
  personIds: string[];
  sourceIds: string[];
}

export interface DailyActivity {
  id: string;
  kind: 'task' | 'room' | 'import' | 'manual';
  title: string;
  summary: string;
  startAt?: string;
  endAt?: string;
  date?: string;
  endDate?: string;
  app?: string;
  status: TaskStatus | 'recorded';
  taskId?: string;
  roomId?: string;
  roomTitle?: string;
  lifeEventId?: string;
  sourceIds: string[];
  sourceUrl?: string;
  reference?: string;
  demo: boolean;
}

export interface ActivityImportPreview {
  previewId: string;
  filename: string;
  sha256: string;
  sourceId: string;
  counts: { total: number; added: number; duplicates: number };
  items: DailyActivity[];
  expiresAt: string;
}

export interface ActivityImportResult {
  importId: string;
  sourceId: string;
  activityIds: string[];
  added: number;
  duplicates: number;
  alreadyImported: boolean;
}

export interface ConversationMessage {
  id: string;
  senderId: string;
  content: string;
  time: string;
  sourceId: string;
  sourceIds?: string[];
  externalId?: string;
}

export interface Conversation {
  id: string;
  title: string;
  personIds: string[];
  kind: 'direct' | 'group';
  messages: ConversationMessage[];
  platform?: ChatImportPlatform;
  accountId?: string;
  externalId?: string;
  demo?: boolean;
}

export interface GoalList {
  id: string;
  name: string;
  color: 'blue' | 'orange' | 'red' | 'purple' | 'green' | 'gray';
  createdAt: string;
  updatedAt: string;
}

export interface Goal {
  helpTaskIds?: string[];
  id: string;
  title: string;
  description: string;
  status: 'active' | 'done' | 'paused';
  dueDate?: string;
  listId?: string;
  flagged?: boolean;
  completedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  sourceIds: string[];
}

export type ChatImportPlatform =
  | 'wechat'
  | 'wecom'
  | 'qq'
  | 'feishu'
  | 'dingtalk'
  | 'slack'
  | 'teams'
  | 'telegram'
  | 'discord'
  | 'signal'
  | 'line'
  | 'messenger'
  | 'imessage'
  | 'instagram'
  | 'whatsapp'
  | 'email'
  | 'sms'
  | 'generic';

export interface ChatImportPreview {
  previewId: string;
  platform: ChatImportPlatform;
  filename: string;
  sha256: string;
  accountId: string;
  counts: {
    people: number;
    conversations: number;
    messages: number;
    newPeople: number;
    newConversations: number;
    newMessages: number;
    duplicates: number;
  };
  warnings: string[];
  conversations: Array<{
    externalId: string;
    title: string;
    kind: 'direct' | 'group';
    participants: string[];
    messageCount: number;
    messages: Array<{ sender: string; content: string; time: string }>;
  }>;
  expiresAt: string;
}

export interface ChatImportResult {
  importId: string;
  sourceId: string;
  conversationIds: string[];
  added: { people: number; conversations: number; messages: number };
  duplicates: number;
  alreadyImported: boolean;
}

export interface Profile {
  avatarImage?: string;
  exampleTaskIds?: string[];
  demoLocale?: 'zh-CN' | 'en';
  nationality?: string;
  name: string;
  englishName?: string;
  description: string;
  demo: boolean;
  selfPersonId?: string;
}
