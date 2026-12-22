export type VoiceTimelineSource = 'auday' | 'memo' | 'import' | 'demo';

export type VoiceTimelineParticipantStatus = 'confirmed' | 'unconfirmed' | 'solo' | 'ambient';

export interface VoiceTimelineHighlight {
  id: string;
  start: string;
  end?: string;
  startMs?: number;
  endMs?: number;
  offsetSec?: number;
  title: string;
  summary: string;
}

export interface VoiceTimelineLine {
  id: string;
  clock: string;
  startMs?: number;
  endMs?: number;
  offsetSec?: number;
  speaker?: string;
  text: string;
}

export interface VoiceTimelineAudioSegment {
  id: string;
  fileName: string;
  startMs?: number;
  endMs?: number;
  startClock?: string;
  endClock?: string;
  durationSeconds: number;
  url: string;
}

export interface VoiceTimelinePersonOption {
  name: string;
  aliases: string[];
  hint?: string;
  count: number;
}

export interface VoiceTimelineEpisodeSummary {
  id: string;
  source: VoiceTimelineSource;
  sessionId?: string;
  date: string;
  timeRange: string;
  durationSeconds: number;
  durationLabel: string;
  title: string;
  titleSource?: 'user_confirmed' | 'auday_draft';
  summary: string;
  people: string[];
  suggestedPeople: string[];
  status: 'pending' | 'tagged';
  participantStatus: VoiceTimelineParticipantStatus;
  speakerNames?: Record<string, string>;
  tags: string[];
  scene?: string;
  note?: string;
  highlightCount: number;
  lineCount: number;
  charCount: number;
  hasAudio: boolean;
  isPrivate?: boolean;
  demo?: boolean;
  highlights: VoiceTimelineHighlight[];
}

export interface VoiceTimelineEpisodeDetail extends VoiceTimelineEpisodeSummary {
  lines: VoiceTimelineLine[];
  audioSegments: VoiceTimelineAudioSegment[];
  dailySummary?: string;
}

export interface VoiceTimelineAudayStats {
  sessions: number;
  days: number;
  audioFiles: number;
  dailySummaries: number;
  hourlyInsights: number;
}

export interface VoiceTimelineConfig {
  audayPath: string;
  audayDetectedPath: string | null;
  audayAvailable: boolean;
  audayStats: VoiceTimelineAudayStats | null;
  readOnlyAuday: boolean;
  overridesPath: string;
  overridesMatchedCount: number;
  hiddenPrivateCount?: number;
  privateUnlocked?: boolean;
}

export interface VoiceTimelineSnapshot {
  config: VoiceTimelineConfig;
  episodes: VoiceTimelineEpisodeSummary[];
  dailySummaries: Record<string, string>;
  peopleCatalog: string[];
  peopleOptions: VoiceTimelinePersonOption[];
  quickPeople: string[];
  years: string[];
}
