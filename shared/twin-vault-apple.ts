import type {
  TwinVaultCapabilities,
  TwinVaultPeopleGraph,
  TwinVaultPersonDetail,
  TwinVaultPersonEdge,
  TwinVaultPersonNode,
  TwinVaultStatus,
  TwinVaultTimelineDay,
  TwinVaultTimelineFeed,
} from './contracts/twin-vault';

/**
 * Built-in Twin Vault connection modes.
 * - `none`: disconnected
 * - `custom`: external pluggable vault adapter configured via adapterPath
 * - `apple-local`: built-in zero-config macOS read-only local snapshot
 */
export type TwinVaultMode = 'none' | 'custom' | 'apple-local';

/**
 * Epistemic provenance layer — strictly keeps raw source evidence, system
 * inferences, and explicit user curations distinct.
 */
export type TwinVaultProvenance = 'given' | 'inferred' | 'confirmed' | 'dismissed';

export type TwinVaultCurationAction = 'confirm' | 'dismiss' | 'restore' | 'override';

export type TwinVaultEdgeKind = 'ego' | 'co_photo' | 'co_calendar' | 'co_circle';

export type TwinVaultRhythmTrend = 'warming' | 'steady' | 'cooling' | 'dormant';

export type AppleStorePermissionState = 'readable' | 'denied' | 'absent' | 'error';

export type AppleStoreCategory =
  'intelligence_platform' | 'biome' | 'contacts' | 'calendar' | 'messages' | 'calls' | 'photos';

export interface TwinVaultCapabilitiesExtended extends TwinVaultCapabilities {
  appleAudit?: boolean;
  curation?: boolean;
  redact?: boolean;
  calendar?: boolean;
  calls?: boolean;
  music?: boolean;
}

export interface TwinVaultCurationCounts {
  confirmed: number;
  dismissed: number;
  overridden: number;
}

export interface TwinVaultStatusExtended extends TwinVaultStatus {
  mode?: TwinVaultMode;
  readOnly?: boolean;
  redacted?: boolean;
  appleLocalAvailable?: boolean;
  appleStoresReady?: number;
  appleStoresTotal?: number;
  curationCounts?: TwinVaultCurationCounts;
  capabilities: TwinVaultCapabilitiesExtended;
}

export interface TwinVaultConfigUpdateRequest {
  mode?: TwinVaultMode;
  adapterPath?: string;
  vaultRoot?: string;
  env?: Record<string, string>;
}

export interface TwinVaultCurationRecord {
  entityKey: string;
  displayName?: string;
  provenance: 'confirmed' | 'dismissed';
  relationOverride?: string;
  circleOverride?: string;
  note?: string;
  updatedAt: string;
}

export interface TwinVaultCurationRequest {
  entityKey: string;
  displayName?: string;
  action: TwinVaultCurationAction;
  relation?: string;
  circle?: string;
  note?: string;
}

export interface TwinVaultCurationResponse {
  ok: boolean;
  record: TwinVaultCurationRecord | null;
  counts: TwinVaultCurationCounts;
  records: Record<string, TwinVaultCurationRecord>;
  redacted?: boolean;
}

export interface TwinVaultInteractionPlatformSignal {
  platform: 'mobile' | 'mac' | 'unknown';
  count: number;
  bundles?: string[];
}

export interface TwinVaultInteractionRhythm {
  trend: TwinVaultRhythmTrend;
  trendDelta?: number;
  totalInteractions: number;
  recent90dCount: number;
  prior90dCount: number;
  activeRatio: number;
  outgoingCount: number;
  incomingCount: number;
  callCount?: number;
  callMinutes?: number;
  peakHour?: number;
  peakPeriod?: 'morning' | 'afternoon' | 'evening' | 'late_night';
  weekendShare?: number;
  platforms?: TwinVaultInteractionPlatformSignal[];
  daysSilent?: number;
  firstAt?: string;
  lastAt?: string;
}

export interface TwinVaultHistoryChange {
  id: string;
  layer: 'stable' | 'event';
  predicate: string;
  label: string;
  previousValue: string;
  fate: 'reasserted' | 'superseded' | 'withdrawn' | 'vanished';
  confidence?: number;
  sources: string[];
  recordedAt?: string;
}

export interface TwinVaultKinshipScore {
  label: string;
  score: number;
}

export interface TwinVaultPersonNodeEnriched extends TwinVaultPersonNode {
  provenance?: TwinVaultProvenance;
  confidence?: number;
  sourceLabels?: string[];
  kinshipScores?: TwinVaultKinshipScore[];
  rhythm?: TwinVaultInteractionRhythm;
  curation?: TwinVaultCurationRecord | null;
  messageCount?: number;
  callCount?: number;
  calendarCount?: number;
  coOccurrenceCount?: number;
  historyChangesCount?: number;
  entityKey?: string;
}

export interface TwinVaultPersonEdgeEnriched extends TwinVaultPersonEdge {
  kind?: TwinVaultEdgeKind;
  sharedCount?: number;
  provenance?: TwinVaultProvenance;
  confidence?: number;
}

export interface TwinVaultPeopleGraphEnriched extends Omit<
  TwinVaultPeopleGraph,
  'nodes' | 'edges'
> {
  nodes: TwinVaultPersonNodeEnriched[];
  edges: TwinVaultPersonEdgeEnriched[];
  coOccurrenceEdgeCount?: number;
  dismissedCount?: number;
  redacted?: boolean;
  mode?: TwinVaultMode;
}

export interface TwinVaultProvenanceBreakdownItem {
  label: string;
  source: string;
  confidence: number;
  provenance: TwinVaultProvenance;
}

export interface TwinVaultPersonDetailEnriched extends Omit<TwinVaultPersonDetail, 'person'> {
  person: TwinVaultPersonNodeEnriched;
  rhythm?: TwinVaultInteractionRhythm;
  historyChanges?: TwinVaultHistoryChange[];
  provenanceBreakdown?: TwinVaultProvenanceBreakdownItem[];
  curation?: TwinVaultCurationRecord | null;
  redacted?: boolean;
}

export interface TwinVaultTimelineCalendarAnchor {
  id: string;
  title: string;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  calendarName?: string;
  location?: string;
  attendees: string[];
}

export interface TwinVaultTimelineMusicSlice {
  id: string;
  title: string;
  artist?: string;
  playCount?: number;
  startTime?: string;
}

export interface TwinVaultTimelineLifeEvent {
  id: string;
  title: string;
  category?: string;
  startTime?: string;
  endTime?: string;
}

export interface TwinVaultTimelineMobileRhythm {
  interactions: number;
  activeRatio: number;
  topApps: string[];
}

export interface TwinVaultTimelineDayEnriched extends TwinVaultTimelineDay {
  calendarEvents?: TwinVaultTimelineCalendarAnchor[];
  musicEvents?: TwinVaultTimelineMusicSlice[];
  lifeEvents?: TwinVaultTimelineLifeEvent[];
  mobileRhythmSummary?: TwinVaultTimelineMobileRhythm;
}

export interface TwinVaultTimelineFeedEnriched extends Omit<TwinVaultTimelineFeed, 'days'> {
  days: TwinVaultTimelineDayEnriched[];
  redacted?: boolean;
}

export interface AppleStoreAuditEntry {
  id: string;
  name: string;
  nameZh?: string;
  category: AppleStoreCategory;
  pathLabel: string;
  status: AppleStorePermissionState;
  openMode?: 'ro' | 'ro+immutable' | 'none';
  sizeBytes: number;
  recordCount: number;
  detail: string;
  detailZh?: string;
  plaintextHighlights: string[];
  plaintextHighlightsZh?: string[];
  lastModifiedAt?: string;
}

export interface AppleBiomeSetSummary {
  name: string;
  status: AppleStorePermissionState;
  recordCount: number;
}

export interface ApplePrivacyAuditFinding {
  id: string;
  code?: string;
  severity: 'info' | 'notice' | 'high';
  title: string;
  titleZh?: string;
  detail: string;
  detailZh?: string;
  count?: number;
}

export interface ApplePrivacyAuditGap {
  store: string;
  kind: 'absent' | 'denied' | 'open' | 'query';
  detail: string;
  detailZh?: string;
}

export interface ApplePrivacyAuditSummary {
  storesTotal: number;
  storesReadable: number;
  storesDenied: number;
  storesAbsent: number;
  totalPlaintextRecords: number;
  totalSizeBytes: number;
  namedPeopleCount: number;
  inferredRelationsCount: number;
  faceClustersCount: number;
  crossDeviceInteractionsCount: number;
  calendarEventsCount: number;
  retractedFactsCount: number;
  biomeSetsCount: number;
  derivedViewsCount: number;
}

export interface ApplePrivacyAuditReport {
  platform: string;
  isMacOS: boolean;
  scannedAt: string;
  readOnlyGuaranteed: true;
  networkUploadCount: 0;
  fdaLikelyGranted: boolean;
  fdaGuidance: {
    title: string;
    titleZh?: string;
    steps: string[];
    stepsZh?: string[];
    systemSettingsPath: string;
    systemSettingsPathZh?: string;
  };
  summary: ApplePrivacyAuditSummary;
  stores: AppleStoreAuditEntry[];
  biomeSets: AppleBiomeSetSummary[];
  findings: ApplePrivacyAuditFinding[];
  gaps: ApplePrivacyAuditGap[];
  redacted?: boolean;
}

export interface TwinVaultAppleOverview {
  mode: TwinVaultMode;
  ownerName: string;
  generatedAt: string;
  stats: TwinVaultStatus['stats'];
  curationCounts: TwinVaultCurationCounts;
  rhythmOverview?: {
    totalInteractions: number;
    activeRatio: number;
    peakHour?: number;
    mobileShare?: number;
    topApps: Array<{ bundle: string; count: number }>;
  };
  topCircles: Array<{ name: string; count: number }>;
  recentHistoryChanges: TwinVaultHistoryChange[];
  redacted?: boolean;
}
