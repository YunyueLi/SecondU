import { useCallback, useEffect, useRef, useState } from 'react';
import { api, write } from '../../api';
import type {
  TwinVaultConversationSummary,
  TwinVaultConversationThread,
  TwinVaultDocumentContent,
  TwinVaultDocumentHit,
  TwinVaultMomentItem,
  TwinVaultPeopleGraph,
  TwinVaultPersonDetail,
  TwinVaultPhotoItem,
  TwinVaultPhotoOverview,
  TwinVaultProfile,
  TwinVaultSearchResponse,
  TwinVaultStatus,
  TwinVaultTimelineFeed,
  TwinVaultTodosResponse,
  TwinVaultVoiceHit,
} from '../../../shared/contracts';

const statusListeners = new Set<(status: TwinVaultStatus | null) => void>();
const STATUS_SESSION_KEY = 'secondu.twinVault.status.v1';

function readSessionStatus(): TwinVaultStatus | null {
  try {
    const raw = sessionStorage.getItem(STATUS_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TwinVaultStatus;
    return parsed && typeof parsed.connected === 'boolean' ? parsed : null;
  } catch {
    return null;
  }
}

function writeSessionStatus(status: TwinVaultStatus | null) {
  try {
    if (status) sessionStorage.setItem(STATUS_SESSION_KEY, JSON.stringify(status));
    else sessionStorage.removeItem(STATUS_SESSION_KEY);
  } catch {
    /* ignore storage restrictions */
  }
}

let cachedStatus: TwinVaultStatus | null = readSessionStatus();
let statusPromise: Promise<TwinVaultStatus | null> | null = null;

// Session-only private unlock flag (NEVER persisted to localStorage/disk).
let sessionPrivateUnlocked = false;
const privateListeners = new Set<(unlocked: boolean) => void>();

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

export async function fetchTwinVaultStatus(force = false): Promise<TwinVaultStatus | null> {
  if (!force && cachedStatus) return cachedStatus;
  if (!force && statusPromise) return statusPromise;
  statusPromise = api<TwinVaultStatus>('/twin-vault/status')
    .then(res => {
      cachedStatus = res;
      writeSessionStatus(res);
      for (const fn of statusListeners) fn(res);
      return res;
    })
    .catch(() => {
      cachedStatus = null;
      writeSessionStatus(null);
      return null;
    })
    .finally(() => {
      statusPromise = null;
    });
  return statusPromise;
}

export function invalidateTwinVaultStatus() {
  cachedStatus = null;
  void fetchTwinVaultStatus(true);
}

export function useTwinVaultStatus(enabled = true) {
  const [status, setStatus] = useState<TwinVaultStatus | null>(() =>
    enabled ? cachedStatus : null,
  );
  const [loading, setLoading] = useState(() => enabled && !cachedStatus);

  useEffect(() => {
    if (!enabled) {
      setStatus(null);
      setLoading(false);
      return;
    }
    const listener = (next: TwinVaultStatus | null) => {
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

export const twinVaultApi = {
  updateConfig: (body: { adapterPath?: string; vaultRoot?: string }) =>
    write<TwinVaultStatus>('/twin-vault/config', body, 'PUT').then(res => {
      cachedStatus = res;
      writeSessionStatus(res);
      for (const fn of statusListeners) fn(res);
      return res;
    }),
  getProfile: () => api<TwinVaultProfile>('/twin-vault/profile'),
  getTodos: () => api<TwinVaultTodosResponse>('/twin-vault/todos'),
  toggleTodo: (body: { id?: string; line?: number; status?: 'open' | 'done' }) =>
    write<TwinVaultTodosResponse>('/twin-vault/todos/toggle', body),
  addTodo: (body: { title: string; group?: string }) =>
    write<TwinVaultTodosResponse>('/twin-vault/todos/add', body),
  getPeople: (params: { q?: string; circle?: string } = {}) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.circle && params.circle !== 'all') sp.set('circle', params.circle);
    return api<TwinVaultPeopleGraph>(`/twin-vault/people${sp.size ? `?${sp}` : ''}`);
  },
  getPersonDetail: (name: string) =>
    api<TwinVaultPersonDetail>(`/twin-vault/people/${encodeURIComponent(name)}`),
  listConversations: (
    params: {
      q?: string;
      kind?: 'all' | 'private' | 'group' | 'key';
      limit?: number;
      offset?: number;
    } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.kind && params.kind !== 'all') sp.set('kind', params.kind);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<{ items: TwinVaultConversationSummary[]; total: number; hasMore: boolean }>(
      `/twin-vault/conversations${sp.size ? `?${sp}` : ''}`,
    );
  },
  getConversationThread: (params: {
    person: string;
    conversationId?: string;
    scope?: string;
    q?: string;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams({ person: params.person });
    if (params.conversationId) sp.set('conversationId', params.conversationId);
    if (params.scope) sp.set('scope', params.scope);
    if (params.q) sp.set('q', params.q);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<TwinVaultConversationThread>(`/twin-vault/conversations/thread?${sp}`);
  },
  listMoments: (
    params: {
      q?: string;
      scope?: 'self' | 'all';
      month?: string;
      limit?: number;
      offset?: number;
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
    }>(`/twin-vault/moments${sp.size ? `?${sp}` : ''}`);
  },
  getTimeline: (
    params: {
      year?: string;
      kind?: string;
      q?: string;
      includePrivate?: boolean;
      limit?: number;
      offset?: number;
    } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.year && params.year !== 'all') sp.set('year', params.year);
    if (params.kind && params.kind !== 'all') sp.set('kind', params.kind);
    if (params.q) sp.set('q', params.q);
    if (params.includePrivate) sp.set('includePrivate', '1');
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<TwinVaultTimelineFeed>(`/twin-vault/timeline${sp.size ? `?${sp}` : ''}`);
  },
  searchAll: (query: string, { limit = 10, includePrivate = false } = {}) => {
    const sp = new URLSearchParams({ q: query, limit: String(limit) });
    if (includePrivate) sp.set('includePrivate', '1');
    return api<TwinVaultSearchResponse>(`/twin-vault/search?${sp}`);
  },
  listDocuments: (
    params: { category?: string; q?: string; limit?: number; offset?: number } = {},
  ) => {
    const sp = new URLSearchParams();
    if (params.category && params.category !== 'all') sp.set('category', params.category);
    if (params.q) sp.set('q', params.q);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return api<{ items: TwinVaultDocumentHit[]; total: number; hasMore: boolean }>(
      `/twin-vault/documents${sp.size ? `?${sp}` : ''}`,
    );
  },
  readDocument: (docPath: string, offset = 0, limit = 400) => {
    const sp = new URLSearchParams({
      path: docPath,
      offset: String(offset),
      limit: String(limit),
    });
    return api<TwinVaultDocumentContent>(`/twin-vault/document?${sp}`);
  },
  getPhotoOverview: () => api<TwinVaultPhotoOverview>('/twin-vault/photos/overview'),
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
    }>(`/twin-vault/photos${sp.size ? `?${sp}` : ''}`);
  },
  searchVoice: (query: string, { limit = 30, includePrivate = false } = {}) => {
    const sp = new URLSearchParams({ q: query, limit: String(limit) });
    if (includePrivate) sp.set('includePrivate', '1');
    return api<{ query: string; hits: TwinVaultVoiceHit[] }>(`/voice-timeline/search?${sp}`);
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
