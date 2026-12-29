import { useCallback, useEffect, useRef, useState } from 'react';
import { api, write } from '../../api';
import type {
  TwinVaultConversationSummary,
  TwinVaultConversationThread,
  TwinVaultDocumentContent,
  TwinVaultDocumentHit,
  TwinVaultMomentItem,
  TwinVaultPhotoItem,
  TwinVaultPhotoOverview,
  TwinVaultProfile,
  TwinVaultSearchResponse,
  TwinVaultTodosResponse,
  TwinVaultVoiceHit,
} from '../../../shared/contracts';
import type {
  ApplePrivacyAuditReport,
  TwinVaultAppleOverview,
  TwinVaultConfigUpdateRequest,
  TwinVaultCurationRequest,
  TwinVaultCurationResponse,
  TwinVaultMode,
  TwinVaultPeopleGraphEnriched,
  TwinVaultPersonDetailEnriched,
  TwinVaultStatusExtended,
  TwinVaultTimelineFeedEnriched,
} from '../../../shared/twin-vault-apple';
import {
  applyRedactSearchParam,
  getVaultRedacted,
  subscribeVaultRedact,
} from './VaultRedactContext';

const statusListeners = new Set<(status: TwinVaultStatusExtended | null) => void>();
const STATUS_SESSION_KEY = 'secondu.twinVault.status.v1';

function statusSessionKey(redacted: boolean): string {
  return redacted ? `${STATUS_SESSION_KEY}.redacted` : STATUS_SESSION_KEY;
}

function readSessionStatus(redacted: boolean = getVaultRedacted()): TwinVaultStatusExtended | null {
  try {
    const raw = sessionStorage.getItem(statusSessionKey(redacted));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TwinVaultStatusExtended;
    if (!parsed || typeof parsed.connected !== 'boolean') return null;
    if (redacted && parsed.redacted === false) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionStatus(
  status: TwinVaultStatusExtended | null,
  redacted: boolean = getVaultRedacted(),
) {
  try {
    const key = statusSessionKey(redacted);
    if (status) sessionStorage.setItem(key, JSON.stringify(status));
    else sessionStorage.removeItem(key);
  } catch {
    /* ignore storage restrictions */
  }
}

function withQuery(path: string, sp: URLSearchParams, redact?: boolean): string {
  applyRedactSearchParam(sp, redact ?? getVaultRedacted());
  return sp.size ? `${path}?${sp}` : path;
}

let cachedStatusRedacted = getVaultRedacted();
let cachedStatus: TwinVaultStatusExtended | null = readSessionStatus(cachedStatusRedacted);
let statusPromise: Promise<TwinVaultStatusExtended | null> | null = null;
let statusFetchSeq = 0;

subscribeVaultRedact(nextRedacted => {
  cachedStatusRedacted = nextRedacted;
  cachedStatus = readSessionStatus(nextRedacted);
  statusPromise = null;
  if (statusListeners.size > 0) {
    void fetchTwinVaultStatus(true);
  }
});

// Session-only private unlock flag (NEVER persisted to localStorage/disk).
let sessionPrivateUnlocked = false;
const privateListeners = new Set<(unlocked: boolean) => void>();

export function getVaultMode(status: TwinVaultStatusExtended | null | undefined): TwinVaultMode {
  if (!status) return 'none';
  if (status.mode) return status.mode;
  return status.connected ? 'custom' : 'none';
}

export function usePrivateUnlock() {
  const [unlocked, setUnlocked] = useState(sessionPrivateUnlocked);
  useEffect(() => {
    const listener = (next: boolean) => setUnlocked(next);
    privateListeners.add(listener);
    return () => {
      privateListeners.delete(listener);
    };
  }, []);
  const setSessionUnlocked = useCallback((next: boolean) => {
    sessionPrivateUnlocked = next;
    for (const fn of privateListeners) fn(next);
  }, []);
  return { unlocked, setUnlocked: setSessionUnlocked };
}

export async function fetchTwinVaultStatus(force = false): Promise<TwinVaultStatusExtended | null> {
  const redactedNow = getVaultRedacted();
  if (!force && cachedStatus && cachedStatusRedacted === redactedNow) return cachedStatus;
  if (!force && statusPromise && cachedStatusRedacted === redactedNow) return statusPromise;
  const seq = ++statusFetchSeq;
  cachedStatusRedacted = redactedNow;
  const sp = new URLSearchParams();
  statusPromise = api<TwinVaultStatusExtended>(withQuery('/twin-vault/status', sp, redactedNow))
    .then(res => {
      if (seq !== statusFetchSeq) return res;
      cachedStatus = res;
      cachedStatusRedacted = redactedNow;
      writeSessionStatus(res, redactedNow);
      for (const fn of statusListeners) fn(res);
      return res;
    })
    .catch(() => {
      if (seq !== statusFetchSeq) return null;
      cachedStatus = null;
      writeSessionStatus(null, redactedNow);
      return null;
    })
    .finally(() => {
      if (seq === statusFetchSeq) {
        statusPromise = null;
      }
    });
  return statusPromise;
}

export function invalidateTwinVaultStatus() {
  cachedStatus = null;
  void fetchTwinVaultStatus(true);
}

export function useTwinVaultStatus(enabled = true) {
  const [status, setStatus] = useState<TwinVaultStatusExtended | null>(() =>
    enabled ? cachedStatus : null,
  );
  const [loading, setLoading] = useState(() => enabled && !cachedStatus);

  useEffect(() => {
    if (!enabled) {
      setStatus(null);
      setLoading(false);
      return;
    }
    const listener = (next: TwinVaultStatusExtended | null) => {
      setStatus(next);
      setLoading(false);
    };
    statusListeners.add(listener);
    if (!cachedStatus) {
      setLoading(true);
      void fetchTwinVaultStatus().then(res => {
        setStatus(res);
        setLoading(false);
      });
    } else {
      setStatus(cachedStatus);
      setLoading(false);
    }
    return () => {
      statusListeners.delete(listener);
    };
  }, [enabled]);

  const refresh = useCallback(async () => {
    setLoading(true);
    const next = await fetchTwinVaultStatus(true);
    setStatus(next);
    setLoading(false);
    return next;
  }, []);

  return { status, loading, refresh };
}

export function useApplePrivacyAudit(enabled = true, redacted?: boolean) {
  const [audit, setAudit] = useState<ApplePrivacyAuditReport | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!enabled) return null;
    setLoading(true);
    setError('');
    try {
      const res = await twinVaultApi.getAppleAudit(redacted);
      setAudit(res);
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Apple privacy audit');
      return null;
    } finally {
      setLoading(false);
    }
  }, [enabled, redacted]);

  useEffect(() => {
    if (!enabled) return;
    void load();
  }, [enabled, load]);

  return { audit, loading, error, refresh: load };
}

export const twinVaultApi = {
  updateConfig: (body: TwinVaultConfigUpdateRequest) =>
    write<TwinVaultStatusExtended>(
      withQuery('/twin-vault/config', new URLSearchParams()),
      body,
      'PUT',
    ).then(res => {
      const redactedNow = getVaultRedacted();
      cachedStatus = res;
      cachedStatusRedacted = redactedNow;
      writeSessionStatus(res, redactedNow);
      for (const fn of statusListeners) fn(res);
      return res;
    }),
  getOverview: (redact?: boolean) =>
    api<TwinVaultAppleOverview>(withQuery('/twin-vault/overview', new URLSearchParams(), redact)),
  getAppleAudit: (redact?: boolean) =>
    api<ApplePrivacyAuditReport>(
      withQuery('/twin-vault/apple/audit', new URLSearchParams(), redact),
    ),
  getCuration: (redact?: boolean) =>
    api<TwinVaultCurationResponse>(
      withQuery('/twin-vault/curation', new URLSearchParams(), redact),
    ),
  mutateCuration: (body: TwinVaultCurationRequest) =>
    write<TwinVaultCurationResponse>('/twin-vault/curation', body, 'POST'),
  getProfile: (redact?: boolean) =>
    api<TwinVaultProfile>(withQuery('/twin-vault/profile', new URLSearchParams(), redact)),
  getTodos: (redact?: boolean) =>
    api<TwinVaultTodosResponse>(withQuery('/twin-vault/todos', new URLSearchParams(), redact)),
  toggleTodo: (body: { id?: string; line?: number; status?: 'open' | 'done' }) =>
    write<TwinVaultTodosResponse>('/twin-vault/todos/toggle', body),
  addTodo: (body: { title: string; group?: string }) =>
    write<TwinVaultTodosResponse>('/twin-vault/todos/add', body),
  getPeople: (
    params: { q?: string; circle?: string; includeDismissed?: boolean; redact?: boolean } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.circle && params.circle !== 'all') sp.set('circle', params.circle);
    if (params.includeDismissed) sp.set('includeDismissed', '1');
    return api<TwinVaultPeopleGraphEnriched>(withQuery('/twin-vault/people', sp, params.redact));
  },
  getPersonDetail: (name: string, redact?: boolean) =>
    api<TwinVaultPersonDetailEnriched>(
      withQuery(`/twin-vault/people/${encodeURIComponent(name)}`, new URLSearchParams(), redact),
    ),
  listConversations: (
    params: {
      q?: string;
      kind?: 'all' | 'private' | 'group' | 'key';
      limit?: number;
      offset?: number;
      redact?: boolean;
    } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.kind && params.kind !== 'all') sp.set('kind', params.kind);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<{ items: TwinVaultConversationSummary[]; total: number; hasMore: boolean }>(
      withQuery('/twin-vault/conversations', sp, params.redact),
    );
  },
  getConversationThread: (params: {
    person: string;
    conversationId?: string;
    scope?: string;
    q?: string;
    limit?: number;
    offset?: number;
    redact?: boolean;
  }) => {
    const sp = new URLSearchParams({ person: params.person });
    if (params.conversationId) sp.set('conversationId', params.conversationId);
    if (params.scope) sp.set('scope', params.scope);
    if (params.q) sp.set('q', params.q);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<TwinVaultConversationThread>(
      withQuery('/twin-vault/conversations/thread', sp, params.redact),
    );
  },
  listMoments: (
    params: {
      q?: string;
      scope?: 'self' | 'all';
      month?: string;
      limit?: number;
      offset?: number;
      redact?: boolean;
    } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.scope) sp.set('scope', params.scope);
    if (params.month && params.month !== 'all') sp.set('month', params.month);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<{
      items: TwinVaultMomentItem[];
      total: number;
      months?: Array<{ ym: string; count: number }>;
    }>(withQuery('/twin-vault/moments', sp, params.redact));
  },
  getTimeline: (
    params: {
      year?: string;
      kind?: string;
      q?: string;
      includePrivate?: boolean;
      limit?: number;
      offset?: number;
      redact?: boolean;
    } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.year && params.year !== 'all') sp.set('year', params.year);
    if (params.kind && params.kind !== 'all') sp.set('kind', params.kind);
    if (params.q) sp.set('q', params.q);
    if (params.includePrivate) sp.set('includePrivate', '1');
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<TwinVaultTimelineFeedEnriched>(withQuery('/twin-vault/timeline', sp, params.redact));
  },
  searchAll: (
    query: string,
    {
      limit = 10,
      includePrivate = false,
      redact,
    }: { limit?: number; includePrivate?: boolean; redact?: boolean } = {},
  ) => {
    const sp = new URLSearchParams({ q: query, limit: String(limit) });
    if (includePrivate) sp.set('includePrivate', '1');
    return api<TwinVaultSearchResponse>(withQuery('/twin-vault/search', sp, redact));
  },
  listDocuments: (
    params: {
      category?: string;
      q?: string;
      limit?: number;
      offset?: number;
      redact?: boolean;
    } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.category && params.category !== 'all') sp.set('category', params.category);
    if (params.q) sp.set('q', params.q);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<{ items: TwinVaultDocumentHit[]; total: number; hasMore: boolean }>(
      withQuery('/twin-vault/documents', sp, params.redact),
    );
  },
  readDocument: (docPath: string, offset = 0, limit = 400, redact?: boolean) => {
    const sp = new URLSearchParams({
      path: docPath,
      offset: String(offset),
      limit: String(limit),
    });
    return api<TwinVaultDocumentContent>(withQuery('/twin-vault/document', sp, redact));
  },
  getPhotoOverview: (redact?: boolean) =>
    api<TwinVaultPhotoOverview>(
      withQuery('/twin-vault/photos/overview', new URLSearchParams(), redact),
    ),
  revealPhoto: (id: string) =>
    api<{ revealed: boolean; fileName?: string; path?: string; fallbackUrl?: string }>(
      '/twin-vault/photo-reveal',
      { method: 'POST', body: JSON.stringify({ id }) },
    ),
  searchPhotos: (
    params: {
      q?: string;
      person?: string;
      personId?: string;
      city?: string;
      state?: string;
      country?: string;
      year?: string;
      month?: string;
      favorites?: boolean;
      date?: string;
      limit?: number;
      offset?: number;
      redact?: boolean;
    } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.person) sp.set('person', params.person);
    if (params.personId) sp.set('personId', params.personId);
    if (params.city) sp.set('city', params.city);
    if (params.state) sp.set('state', params.state);
    if (params.country) sp.set('country', params.country);
    if (params.year && params.year !== 'all') sp.set('year', params.year);
    if (params.month && params.month !== 'all') sp.set('month', params.month);
    if (params.favorites) sp.set('favorites', '1');
    if (params.date) sp.set('date', params.date);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<{
      items: TwinVaultPhotoItem[];
      total: number;
      hasMore: boolean;
      available: boolean;
    }>(withQuery('/twin-vault/photos', sp, params.redact));
  },
  searchVoice: (
    query: string,
    {
      limit = 30,
      includePrivate = false,
      redact,
    }: { limit?: number; includePrivate?: boolean; redact?: boolean } = {},
  ) => {
    const sp = new URLSearchParams({ q: query, limit: String(limit) });
    if (includePrivate) sp.set('includePrivate', '1');
    return api<{ query: string; hits: TwinVaultVoiceHit[] }>(
      withQuery('/voice-timeline/search', sp, redact),
    );
  },
};

export function navigateToVaultPerson(name: string) {
  location.hash = `relationships?person=${encodeURIComponent(name)}`;
}

export function navigateToVaultVoiceEpisode(episodeId: string) {
  location.hash = `voice-timeline?episode=${encodeURIComponent(episodeId)}`;
}

export function navigateToVaultConversation(person: string) {
  location.hash = `conversations?person=${encodeURIComponent(person)}`;
}

export function readHashParam(key: string): string {
  const hash = location.hash || '';
  const qIndex = hash.indexOf('?');
  if (qIndex < 0) return '';
  return new URLSearchParams(hash.slice(qIndex + 1)).get(key) || '';
}

export function useInfiniteSentinel(active: boolean, onLoadMore: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cbRef = useRef(onLoadMore);
  cbRef.current = onLoadMore;
  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          cbRef.current();
        }
      },
      { rootMargin: '240px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [active]);
  return ref;
}
