export interface TwinVaultCapabilities {
  profile: boolean;
  todos: boolean;
  people: boolean;
  conversations: boolean;
  voiceTimeline: boolean;
  timeline: boolean;
  documents: boolean;
  photos: boolean;
  search: boolean;
  todoWriteBack: boolean;
  voiceAnnotationWriteBack: boolean;
}

export interface TwinVaultStats {
  documents: number;
  people: number;
  conversations: number;
  voiceEpisodes: number;
  voicePending: number;
  dailyActivities: number;
  photos: number;
  moments: number;
  todosOpen: number;
  todosDone: number;
}

export interface TwinVaultStatus {
  connected: boolean;
  name: string;
  adapterPath: string;
  vaultRoot: string;
  capabilities: TwinVaultCapabilities;
  stats: TwinVaultStats;
  lastUpdatedAt?: string;
  error?: string;
}

export interface TwinVaultProfileSection {
  id: string;
  title: string;
  level: number;
  body: string;
}

export interface TwinVaultProfile {
  title: string;
  subtitle?: string;
  markdown: string;
  sections: TwinVaultProfileSection[];
  sourcePath: string;
  updatedAt?: string;
}

export interface TwinVaultTodoItem {
  id: string;
  title: string;
  group: string;
  status: 'open' | 'done';
  note?: string;
  line: number;
}

export interface TwinVaultTodosResponse {
  items: TwinVaultTodoItem[];
  groups: string[];
  sourcePath: string;
  writable: boolean;
  updatedAt?: string;
}

export interface TwinVaultPersonNode {
  id: string;
  name: string;
  aliases: string[];
  circle: string;
  macroCircle?: string;
  tier?: 'core' | 'active' | 'standard';
  relation: string;
  summary: string;
  avatarUrl?: string;
  wechatCount: number;
  voiceCount: number;
  photoCount: number;
  lastInteractionAt?: string;
}

export interface TwinVaultPersonEdge {
  from: string;
  to: string;
  label: string;
  weight: number;
  channels: string[];
}

export interface TwinVaultPeopleGraph {
  selfName: string;
  nodes: TwinVaultPersonNode[];
  edges: TwinVaultPersonEdge[];
  circles: Array<{ name: string; count: number; macroCircle?: string }>;
  macroCircles?: Array<{ name: string; count: number; groups: string[] }>;
  total: number;
}

export type TwinVaultConversationScope = 'all' | 'direct' | 'group_authored' | 'group_context';

export interface TwinVaultConversationSummary {
  id: string;
  conversationId?: string;
  person: string;
  kind?: 'private' | 'group';
  isKeyPerson?: boolean;
  aliases: string[];
  circle?: string;
  relation?: string;
  avatarUrl?: string;
  directCount: number;
  groupAuthoredCount: number;
  groupContextCount: number;
  totalCount: number;
  lastMessageAt?: string;
  lastSnippet?: string;
}

export interface TwinVaultConversationMessage {
  id: string;
  timestamp: string;
  sender: string;
  isSelf: boolean;
  scope: 'direct' | 'group_authored' | 'group_context';
  roomName?: string;
  text: string;
  kind?: string;
  media?: {
    kind: 'image' | 'video' | 'audio' | 'file';
    url: string;
    fileName?: string;
  };
}

export interface TwinVaultConversationThread {
  person: string;
  scope: TwinVaultConversationScope;
  messages: TwinVaultConversationMessage[];
  total: number;
  hasMore: boolean;
  counts: {
    direct: number;
    group_authored: number;
    group_context: number;
  };
}

export interface TwinVaultMomentItem {
  id: string;
  date: string;
  timestamp: string;
  author?: string;
  authorAvatarUrl?: string;
  isSelf?: boolean;
  text: string;
  location?: string;
  mediaCount?: number;
  media?: Array<{
    thumbUrl: string;
    previewUrl: string;
    type: 'image' | 'video';
  }>;
  linkTitle?: string;
  linkUrl?: string;
  likes?: string[];
  comments?: Array<{ from: string; to?: string; text: string }>;
}

export interface TwinVaultPhotoItem {
  id: string;
  takenAt: string;
  date: string;
  city?: string;
  country?: string;
  description?: string;
  people?: string[];
  width?: number;
  height?: number;
  camera?: string;
  lens?: string;
  fileName?: string;
  type?: 'image' | 'video';
  duration?: string;
  isFavorite?: boolean;
  thumbnailUrl: string;
  previewUrl: string;
  videoUrl?: string;
  originalUrl?: string;
}

export interface TwinVaultPhotoPlace {
  id?: string;
  city: string;
  label?: string;
  country?: string;
  countryLabel?: string;
  state?: string;
  filterKind?: 'country' | 'state' | 'city';
  filterValue?: string;
  count: number;
  lat?: number;
  lon?: number;
  coverUrl?: string;
  latestDate?: string;
}

export interface TwinVaultPhotoSpot {
  id: string;
  lat: number;
  lon: number;
  city: string;
  state: string;
  country: string;
  label: string;
  placeLabel?: string;
  countryLabel: string;
  filterKind?: 'country' | 'state' | 'city';
  filterValue?: string;
  coverUrl: string;
  takenAt?: string;
}

export interface TwinVaultPhotoOverview {
  available: boolean;
  total: number;
  favoritesCount: number;
  years: Array<{
    year: string;
    count: number;
    coverUrl?: string;
    months: Array<{ ym: string; count: number; coverUrl?: string }>;
  }>;
  people: Array<{
    id: string;
    name: string;
    avatarUrl: string;
  }>;
  places: TwinVaultPhotoPlace[];
  placeSpots?: TwinVaultPhotoSpot[];
}

export interface TwinVaultPersonDetail {
  person: TwinVaultPersonNode;
  dossierMarkdown: string;
  sourcePath: string;
  recentMessages: TwinVaultConversationMessage[];
  messageCounts: {
    direct: number;
    group_authored: number;
    group_context: number;
  };
  recentVoiceEpisodes: Array<{
    id: string;
    date: string;
    timeRange: string;
    title: string;
    durationLabel: string;
    source: string;
  }>;
  recentPhotos: TwinVaultPhotoItem[];
  interactionSpan?: {
    firstAt?: string;
    lastAt?: string;
    yearlyCounts?: Array<{ year: string; count: number }>;
  };
  documentMentions?: Array<{
    path: string;
    title: string;
    snippet: string;
  }>;
  relatedPeople?: Array<{
    name: string;
    circle: string;
    reason: string;
    avatarUrl?: string;
  }>;
}

export interface TwinVaultTimelineDay {
  date: string;
  computerActivity?: {
    title: string;
    summary: string;
    path: string;
    markdown: string;
  };
  voiceEpisodes: Array<{
    id: string;
    timeRange: string;
    title: string;
    summary: string;
    durationLabel: string;
    people: string[];
    source: string;
  }>;
  photos: TwinVaultPhotoItem[];
  moments: TwinVaultMomentItem[];
}

export interface TwinVaultTimelineFeed {
  days: TwinVaultTimelineDay[];
  totalDays: number;
  hasMore: boolean;
  years: string[];
}

export interface TwinVaultDocumentHit {
  path: string;
  title: string;
  category: string;
  snippet: string;
  updatedAt?: string;
  score?: number;
}

export interface TwinVaultVoiceHit {
  episodeId: string;
  date: string;
  timeRange: string;
  title: string;
  clock?: string;
  offsetSec?: number;
  speaker?: string;
  snippet: string;
  source: string;
}

export interface TwinVaultSearchResponse {
  query: string;
  documents: TwinVaultDocumentHit[];
  conversations: Array<{
    person: string;
    timestamp: string;
    sender: string;
    scope: string;
    roomName?: string;
    snippet: string;
  }>;
  voice: TwinVaultVoiceHit[];
  people: TwinVaultPersonNode[];
  photos: TwinVaultPhotoItem[];
}

export interface TwinVaultDocumentContent {
  path: string;
  title: string;
  category: string;
  content: string;
  totalLines: number;
  offset: number;
  truncated: boolean;
}
