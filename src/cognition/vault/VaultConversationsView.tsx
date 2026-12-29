import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Document, Search, User, X } from '@openai/apps-sdk-ui/components/Icon';
import type {
  TwinVaultConversationMessage,
  TwinVaultConversationScope,
  TwinVaultConversationSummary,
  TwinVaultConversationThread,
  TwinVaultMomentItem,
  TwinVaultPhotoItem,
} from '../../../shared/contracts';
import { Busy, Empty, ErrorNotice } from '../../components';
import { useSlidingIndicator } from '../../design-system/useSlidingIndicator';
import { t } from '../../i18n';
import { VaultMomentCard } from './VaultMomentCard';
import { VaultPhotoLightbox } from './VaultPhotoLightbox';
import {
  VaultRedactToggle,
  localizeRedactedLabel,
  redactMomentItem,
  redactPhotoItems,
  useVaultRedact,
} from './VaultRedactContext';
import {
  navigateToVaultPerson,
  readHashParam,
  twinVaultApi,
  useInfiniteSentinel,
} from './useTwinVault';
import './VaultStyles.css';

type LeftMode = 'private' | 'group' | 'moments';

const CONTACTS_PAGE_SIZE = 60;
const THREAD_PAGE_SIZE = 80;
const MOMENTS_PAGE_SIZE = 40;

function formatShortDate(raw?: string): string {
  if (!raw) return '';
  const match = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return raw.slice(0, 10);
  const [, year, month, day] = match;
  const nowYear = String(new Date().getFullYear());
  return year === nowYear
    ? `${Number(month)}/${Number(day)}`
    : `${year}/${Number(month)}/${Number(day)}`;
}

function formatMessageTime(raw?: string): string {
  if (!raw) return '';
  const clean = raw
    .replace('T', ' ')
    .replace(/\.\d+Z?$/, '')
    .replace(/Z$/, '');
  return clean.slice(0, 16);
}

function scopeLabel(scope: TwinVaultConversationMessage['scope']): string {
  if (scope === 'direct') return t('私聊', 'Direct');
  if (scope === 'group_authored') return t('群内发言', 'My group');
  return t('完整群聊', 'Group');
}

function ContactAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const { appendRedact, avatarBlurClass } = useVaultRedact();
  const [failed, setFailed] = useState(false);
  const src = avatarUrl ? appendRedact(avatarUrl) : '';
  useEffect(() => {
    setFailed(false);
  }, [name, src]);
  return (
    <span className="vault-avatar-badge" style={{ overflow: 'hidden' }} aria-hidden="true">
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className={avatarBlurClass}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          onError={() => setFailed(true)}
        />
      ) : (
        Array.from(name.trim())[0] || '?'
      )}
    </span>
  );
}

function mergeMessagesChronologically(
  existing: TwinVaultConversationMessage[],
  incoming: TwinVaultConversationMessage[],
): TwinVaultConversationMessage[] {
  const byId = new Map<string, TwinVaultConversationMessage>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return Array.from(byId.values()).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export function VaultConversationsView() {
  const { redacted, appendRedact, mediaBlurClass } = useVaultRedact();
  const [mode, setMode] = useState<LeftMode>('private');

  // Contacts / Groups list state
  const [keyOnly, setKeyOnly] = useState(false);
  const [contactQuery, setContactQuery] = useState('');
  const [debouncedContactQuery, setDebouncedContactQuery] = useState('');
  const [contacts, setContacts] = useState<TwinVaultConversationSummary[]>([]);
  const [contactsTotal, setContactsTotal] = useState(0);
  const [contactsHasMore, setContactsHasMore] = useState(false);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [contactsLoadingMore, setContactsLoadingMore] = useState(false);
  const [contactsError, setContactsError] = useState('');

  // Selected person/group & thread state
  const [selectedPerson, setSelectedPerson] = useState<string>(() => readHashParam('person'));
  const [selectedConvId, setSelectedConvId] = useState<string>('');
  const [selectedIsGroup, setSelectedIsGroup] = useState<boolean>(false);
  const [scope, setScope] = useState<TwinVaultConversationScope>('all');
  const [threadQuery, setThreadQuery] = useState('');
  const [debouncedThreadQuery, setDebouncedThreadQuery] = useState('');
  const [thread, setThread] = useState<TwinVaultConversationThread | null>(null);
  const [messages, setMessages] = useState<TwinVaultConversationMessage[]>([]);
  const [threadOffset, setThreadOffset] = useState(0);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadLoadingMore, setThreadLoadingMore] = useState(false);
  const [threadError, setThreadError] = useState('');

  // Moments state
  const [momentScope, setMomentScope] = useState<'self' | 'all'>('self');
  const [momentQuery, setMomentQuery] = useState('');
  const [debouncedMomentQuery, setDebouncedMomentQuery] = useState('');
  const [moments, setMoments] = useState<TwinVaultMomentItem[]>([]);
  const [momentsTotal, setMomentsTotal] = useState(0);
  const [serverMomentMonths, setServerMomentMonths] = useState<
    Array<{ ym: string; count: number }>
  >([]);
  const [momentsLoading, setMomentsLoading] = useState(false);
  const [momentsLoadingMore, setMomentsLoadingMore] = useState(false);
  const [momentsError, setMomentsError] = useState('');
  const [activeMomentMonth, setActiveMomentMonth] = useState<string>('all');
  const [mediaLightbox, setMediaLightbox] = useState<{
    photos: TwinVaultPhotoItem[];
    index: number;
  } | null>(null);

  const threadScrollRef = useRef<HTMLDivElement>(null);
  const pendingScrollAdjustRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const shouldScrollToBottomRef = useRef(false);

  const modeIndicator = useSlidingIndicator<HTMLDivElement>(mode);
  const scopeIndicator = useSlidingIndicator<HTMLDivElement>(scope);
  const momentScopeIndicator = useSlidingIndicator<HTMLDivElement>(momentScope);

  const hashTargetPersonRef = useRef<string>(readHashParam('person'));

  // Sync `#conversations?person=...` on mount and hashchange
  useEffect(() => {
    const syncFromHash = () => {
      const person = readHashParam('person');
      if (person) {
        hashTargetPersonRef.current = person;
        setMode('private');
        setKeyOnly(false);
        setContactQuery('');
        setSelectedPerson(person);
        setSelectedConvId('');
        setSelectedIsGroup(false);
      }
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  // Debounce searches
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedContactQuery(contactQuery.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [contactQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedThreadQuery(threadQuery.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [threadQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedMomentQuery(momentQuery.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [momentQuery]);

  // Fetch contacts or groups depending on active top tab
  const activeConvKind = mode === 'group' ? 'group' : keyOnly ? 'key' : 'private';

  useEffect(() => {
    if (mode === 'moments') return;
    let active = true;
    setContactsLoading(true);
    setContactsError('');
    twinVaultApi
      .listConversations({
        q: debouncedContactQuery || undefined,
        kind: activeConvKind,
        limit: CONTACTS_PAGE_SIZE,
        offset: 0,
        redact: redacted,
      })
      .then(async res => {
        if (!active) return;
        let nextItems = res.items;
        const hashTarget = mode === 'private' ? hashTargetPersonRef.current : '';
        // If deep-linked from Relationships (`#conversations?person=...`), ensure target is visible & never overwritten
        if (hashTarget && !nextItems.some(c => c.person === hashTarget)) {
          try {
            const lookup = await twinVaultApi.listConversations({
              q: hashTarget,
              kind: 'private',
              limit: 8,
              offset: 0,
              redact: redacted,
            });
            const exact =
              lookup.items.find(c => c.person === hashTarget) ||
              lookup.items.find(
                c => c.person.startsWith(hashTarget) || hashTarget.startsWith(c.person),
              );
            if (exact && active) {
              nextItems = [exact, ...nextItems.filter(c => c.id !== exact.id)];
              setSelectedConvId(exact.conversationId || '');
              setSelectedIsGroup(false);
              setSelectedPerson(exact.person);
            }
          } catch {
            /* keep direct person thread lookup */
          }
        }
        if (!active) return;
        setContacts(nextItems);
        setContactsTotal(res.total);
        setContactsHasMore(res.hasMore);
        const first = nextItems[0];
        setSelectedPerson(prev => {
          if (hashTarget && (prev === hashTarget || nextItems.some(c => c.person === hashTarget))) {
            hashTargetPersonRef.current = '';
            return prev || hashTarget;
          }
          const matchesCurrentMode =
            prev &&
            ((mode === 'group' && selectedIsGroup) || (mode === 'private' && !selectedIsGroup)) &&
            nextItems.some(c => c.person === prev);
          if (matchesCurrentMode) return prev;
          if (first) {
            setSelectedConvId(first.conversationId || '');
            setSelectedIsGroup(first.kind === 'group');
            return first.person;
          }
          setSelectedConvId('');
          setSelectedIsGroup(mode === 'group');
          return '';
        });
      })
      .catch(err => {
        if (!active) return;
        setContactsError(
          err instanceof Error ? err.message : t('加载会话失败', 'Failed to load chats'),
        );
      })
      .finally(() => {
        if (active) setContactsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedContactQuery, mode, activeConvKind, redacted]);

  const loadMoreContacts = useCallback(() => {
    if (mode === 'moments' || contactsLoadingMore || !contactsHasMore) return;
    setContactsLoadingMore(true);
    twinVaultApi
      .listConversations({
        q: debouncedContactQuery || undefined,
        kind: activeConvKind,
        limit: CONTACTS_PAGE_SIZE,
        offset: contacts.length,
        redact: redacted,
      })
      .then(res => {
        setContacts(prev => {
          const seen = new Set(prev.map(c => c.id));
          return [...prev, ...res.items.filter(c => !seen.has(c.id))];
        });
        setContactsTotal(res.total);
        setContactsHasMore(res.hasMore);
      })
      .catch(err => {
        setContactsError(
          err instanceof Error ? err.message : t('加载更多会话失败', 'Failed to load more chats'),
        );
      })
      .finally(() => setContactsLoadingMore(false));
  }, [
    activeConvKind,
    contacts.length,
    contactsHasMore,
    contactsLoadingMore,
    debouncedContactQuery,
    mode,
    redacted,
  ]);

  // Fetch selected person/group's thread
  useEffect(() => {
    if (mode === 'moments' || !selectedPerson) {
      setThread(null);
      setMessages([]);
      setThreadOffset(0);
      return;
    }
    let active = true;
    setThreadLoading(true);
    setThreadError('');
    setThreadOffset(0);
    twinVaultApi
      .getConversationThread({
        person: selectedPerson,
        conversationId: selectedConvId || undefined,
        scope: selectedIsGroup ? 'group_context' : scope,
        q: debouncedThreadQuery || undefined,
        limit: THREAD_PAGE_SIZE,
        offset: 0,
        redact: redacted,
      })
      .then(res => {
        if (!active) return;
        setThread(res);
        setMessages(mergeMessagesChronologically([], res.messages));
        setThreadOffset(res.messages.length);
        shouldScrollToBottomRef.current = true;
      })
      .catch(err => {
        if (!active) return;
        setThreadError(
          err instanceof Error ? err.message : t('加载对话失败', 'Failed to load conversation'),
        );
      })
      .finally(() => {
        if (active) setThreadLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    mode,
    selectedPerson,
    selectedConvId,
    selectedIsGroup,
    scope,
    debouncedThreadQuery,
    redacted,
  ]);

  // Preserve scroll position on prepend or scroll to bottom on fresh load
  useLayoutEffect(() => {
    const el = threadScrollRef.current;
    if (!el) return;
    if (pendingScrollAdjustRef.current) {
      const { prevHeight, prevTop } = pendingScrollAdjustRef.current;
      pendingScrollAdjustRef.current = null;
      el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
    } else if (shouldScrollToBottomRef.current) {
      shouldScrollToBottomRef.current = false;
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const loadEarlierMessages = useCallback(() => {
    if (!selectedPerson || !thread?.hasMore || threadLoadingMore) return;
    const el = threadScrollRef.current;
    if (el) {
      pendingScrollAdjustRef.current = {
        prevHeight: el.scrollHeight,
        prevTop: el.scrollTop,
      };
    }
    setThreadLoadingMore(true);
    twinVaultApi
      .getConversationThread({
        person: selectedPerson,
        conversationId: selectedConvId || undefined,
        scope: selectedIsGroup ? 'group_context' : scope,
        q: debouncedThreadQuery || undefined,
        limit: THREAD_PAGE_SIZE,
        offset: threadOffset,
        redact: redacted,
      })
      .then(res => {
        setThread(res);
        setMessages(prev => mergeMessagesChronologically(prev, res.messages));
        setThreadOffset(prev => prev + res.messages.length);
      })
      .catch(err => {
        pendingScrollAdjustRef.current = null;
        setThreadError(
          err instanceof Error
            ? err.message
            : t('加载更早消息失败', 'Failed to load earlier messages'),
        );
      })
      .finally(() => setThreadLoadingMore(false));
  }, [
    debouncedThreadQuery,
    redacted,
    scope,
    selectedConvId,
    selectedIsGroup,
    selectedPerson,
    thread?.hasMore,
    threadLoadingMore,
    threadOffset,
  ]);

  // Reset selected month when scope or search changes
  useEffect(() => {
    setActiveMomentMonth('all');
  }, [momentScope, debouncedMomentQuery]);

  // Fetch Moments when mode, scope, month, or search changes
  useEffect(() => {
    if (mode !== 'moments') return;
    let active = true;
    setMomentsLoading(true);
    setMomentsError('');
    twinVaultApi
      .listMoments({
        q: debouncedMomentQuery || undefined,
        scope: momentScope,
        month: activeMomentMonth === 'all' ? undefined : activeMomentMonth,
        limit: MOMENTS_PAGE_SIZE,
        offset: 0,
        redact: redacted,
      })
      .then(res => {
        if (!active) return;
        setMoments(res.items);
        setMomentsTotal(res.total);
        if (Array.isArray(res.months)) setServerMomentMonths(res.months);
      })
      .catch(err => {
        if (!active) return;
        setMomentsError(
          err instanceof Error ? err.message : t('加载朋友圈失败', 'Failed to load moments'),
        );
      })
      .finally(() => {
        if (active) setMomentsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode, momentScope, activeMomentMonth, debouncedMomentQuery, redacted]);

  const loadMoreMoments = useCallback(() => {
    if (momentsLoadingMore || moments.length >= momentsTotal) return;
    setMomentsLoadingMore(true);
    twinVaultApi
      .listMoments({
        q: debouncedMomentQuery || undefined,
        scope: momentScope,
        month: activeMomentMonth === 'all' ? undefined : activeMomentMonth,
        limit: MOMENTS_PAGE_SIZE,
        offset: moments.length,
        redact: redacted,
      })
      .then(res => {
        setMoments(prev => {
          const seen = new Set(prev.map(m => m.id));
          return [...prev, ...res.items.filter(m => !seen.has(m.id))];
        });
        setMomentsTotal(res.total);
      })
      .catch(err => {
        setMomentsError(
          err instanceof Error
            ? err.message
            : t('加载更多朋友圈失败', 'Failed to load more moments'),
        );
      })
      .finally(() => setMomentsLoadingMore(false));
  }, [
    activeMomentMonth,
    debouncedMomentQuery,
    momentScope,
    moments.length,
    momentsLoadingMore,
    momentsTotal,
    redacted,
  ]);

  const selectedContactSummary = useMemo(
    () => contacts.find(c => c.person === selectedPerson) || null,
    [contacts, selectedPerson],
  );

  const scopeCounts = useMemo(() => {
    const direct = thread?.counts.direct ?? selectedContactSummary?.directCount ?? 0;
    const groupAuthored =
      thread?.counts.group_authored ?? selectedContactSummary?.groupAuthoredCount ?? 0;
    const groupContext =
      thread?.counts.group_context ?? selectedContactSummary?.groupContextCount ?? 0;
    return {
      all: direct + groupAuthored + groupContext,
      direct,
      group_authored: groupAuthored,
      group_context: groupContext,
    };
  }, [selectedContactSummary, thread]);

  const momentMonths = useMemo<[string, number][]>(() => {
    if (serverMomentMonths.length > 0) {
      return serverMomentMonths.map(m => [m.ym, m.count]);
    }
    const counts = new Map<string, number>();
    for (const item of moments) {
      const ym = (item.date || item.timestamp || '').slice(0, 7);
      if (!ym) continue;
      counts.set(ym, (counts.get(ym) || 0) + 1);
    }
    return Array.from(counts.entries());
  }, [serverMomentMonths, moments]);

  const allMonthsTotal = useMemo(
    () =>
      serverMomentMonths.length > 0
        ? serverMomentMonths.reduce((s, m) => s + m.count, 0)
        : momentsTotal,
    [serverMomentMonths, momentsTotal],
  );

  const visibleMoments = moments;

  const activeSearchValue = mode !== 'moments' ? contactQuery : momentQuery;
  const setActiveSearchValue = mode !== 'moments' ? setContactQuery : setMomentQuery;

  const contactsMoreRef = useInfiniteSentinel(
    mode !== 'moments' && contactsHasMore && !contactsLoadingMore && !contactsLoading,
    () => {
      void loadMoreContacts();
    },
  );
  const momentsMoreRef = useInfiniteSentinel(
    mode === 'moments' && moments.length < momentsTotal && !momentsLoadingMore && !momentsLoading,
    () => {
      void loadMoreMoments();
    },
  );
  const threadTopMoreRef = useInfiniteSentinel(
    mode !== 'moments' &&
      Boolean(thread?.hasMore) &&
      !threadLoadingMore &&
      !threadLoading &&
      messages.length > 0,
    () => {
      void loadEarlierMessages();
    },
  );

  return (
    <div className="vault-split">
      {/* Left Navigation Island */}
      <aside className="vault-island">
        <header className="vault-island-head">
          <h1>{t('聊天记录', 'Conversations')}</h1>
          <span className="vault-mini-badge">
            {mode === 'private'
              ? `${contactsTotal.toLocaleString()} ${t('位联系人', 'contacts')}`
              : mode === 'group'
                ? `${contactsTotal.toLocaleString()} ${t('个群聊', 'groups')}`
                : `${momentsTotal.toLocaleString()} ${t('条动态', 'posts')}`}
          </span>
        </header>

        <div className="vault-island-controls">
          <div
            ref={modeIndicator.containerRef}
            className="vault-seg-track"
            role="tablist"
            aria-label={t('聊天记录视图', 'Conversation views')}
            style={{ width: '100%' }}
          >
            <span className="vault-seg-indicator" {...modeIndicator.indicatorProps} />
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'private'}
              className="vault-seg-tab"
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setMode('private')}
            >
              {t('单聊', 'Direct')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'group'}
              className="vault-seg-tab"
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setMode('group')}
            >
              {t('群聊', 'Groups')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'moments'}
              className="vault-seg-tab"
              style={{ flex: 1, justifyContent: 'center' }}
              onClick={() => setMode('moments')}
            >
              {t('朋友圈', 'Moments')}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div className="vault-search-shell is-compact" style={{ flex: 1 }}>
              <Search />
              <input
                type="text"
                value={activeSearchValue}
                onChange={e => setActiveSearchValue(e.target.value)}
                placeholder={
                  mode === 'private'
                    ? t('搜索联系人、备注或内容…', 'Search contacts or snippets…')
                    : mode === 'group'
                      ? t('搜索群聊名称或最新消息…', 'Search group chats…')
                      : t('搜索朋友圈正文或地点…', 'Search moments or places…')
                }
                aria-label={t('搜索', 'Search')}
              />
              {activeSearchValue && (
                <button
                  type="button"
                  className="vault-icon-pill"
                  style={{ width: 22, height: 22 }}
                  aria-label={t('清空搜索', 'Clear search')}
                  onClick={() => setActiveSearchValue('')}
                >
                  <X />
                </button>
              )}
            </div>
            {mode === 'private' && (
              <button
                type="button"
                className={`vault-pill-btn${keyOnly ? ' is-active' : ''}`}
                style={{ height: 34, padding: '0 10px', fontSize: 12, flexShrink: 0 }}
                title={t('仅显示档案中的重点人物', 'Show key people with dossier only')}
                onClick={() => setKeyOnly(prev => !prev)}
              >
                {t('重点', 'Key')}
              </button>
            )}
          </div>
        </div>

        <div className="vault-island-scroll">
          {mode !== 'moments' ? (
            <>
              <ErrorNotice error={contactsError} />
              {contactsLoading ? (
                <Busy label={t('正在加载联系人', 'Loading contacts')} />
              ) : contacts.length === 0 ? (
                <Empty
                  title={t('没有匹配的联系人', 'No matching contacts')}
                  description={t('试试换个姓名、别名或关键词。', 'Try another name or keyword.')}
                />
              ) : (
                <>
                  <div className="vault-list">
                    {contacts.map(item => {
                      const active =
                        item.person === selectedPerson &&
                        (!selectedConvId ||
                          !item.conversationId ||
                          item.conversationId === selectedConvId);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`vault-contact-row ${active ? 'is-active' : ''}`}
                          onClick={() => {
                            setSelectedPerson(item.person);
                            setSelectedConvId(item.conversationId || '');
                            setSelectedIsGroup(item.kind === 'group');
                            setThreadQuery('');
                          }}
                        >
                          <ContactAvatar name={item.person} avatarUrl={item.avatarUrl} />
                          <span className="vault-contact-copy">
                            <span className="vault-contact-top">
                              <strong>
                                {item.kind === 'group' && (
                                  <span className="vault-group-tag">{t('群', 'G')}</span>
                                )}
                                {item.person}
                              </strong>
                              <time>{formatShortDate(item.lastMessageAt)}</time>
                            </span>
                            <span className="vault-contact-sub">
                              {item.lastSnippet
                                ? item.lastSnippet
                                : [
                                    item.circle ? localizeRedactedLabel(item.circle, redacted) : '',
                                    `${item.totalCount.toLocaleString()} ${t('条消息', 'msgs')}`,
                                  ]
                                    .filter(Boolean)
                                    .join(' ')}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {contactsHasMore && (
                    <div
                      ref={contactsMoreRef}
                      style={{
                        display: 'flex',
                        justifyContent: 'center',
                        padding: '10px 0',
                        fontSize: 12,
                        color: 'var(--hither-ink-3)',
                      }}
                    >
                      {contactsLoadingMore ? t('正在加载…', 'Loading…') : ''}
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="vault-list">
              <button
                type="button"
                className={`vault-contact-row ${activeMomentMonth === 'all' ? 'is-active' : ''}`}
                onClick={() => setActiveMomentMonth('all')}
              >
                <span className="vault-contact-copy">
                  <span className="vault-contact-top">
                    <strong>{t('全部朋友圈', 'All moments')}</strong>
                    <time>{allMonthsTotal.toLocaleString()}</time>
                  </span>
                  <span className="vault-contact-sub">
                    {t('按发布时间倒序浏览', 'Browse in reverse chronological order')}
                  </span>
                </span>
              </button>
              {momentMonths.map(([ym, count]) => {
                const [y, m] = ym.split('-');
                return (
                  <button
                    key={ym}
                    type="button"
                    className={`vault-contact-row ${activeMomentMonth === ym ? 'is-active' : ''}`}
                    onClick={() => setActiveMomentMonth(ym)}
                  >
                    <span className="vault-contact-copy">
                      <span className="vault-contact-top">
                        <strong>{y && m ? `${y}年${Number(m)}月` : ym}</strong>
                        <time>{count}</time>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Right Reader Island */}
      <section className="vault-island is-reader">
        {mode !== 'moments' ? (
          selectedPerson ? (
            <>
              <header className="vault-island-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <ContactAvatar
                    name={selectedPerson}
                    avatarUrl={selectedContactSummary?.avatarUrl}
                  />
                  <div style={{ minWidth: 0 }}>
                    <h2
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {selectedPerson}
                    </h2>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--hither-ink-3)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      {selectedContactSummary?.circle && (
                        <span>
                          {localizeRedactedLabel(selectedContactSummary.circle, redacted)}
                        </span>
                      )}
                      <span>
                        {t('共', 'Total')} {scopeCounts.all.toLocaleString()} {t('条消息', 'msgs')}
                        {scopeCounts.direct > 0 && scopeCounts.group_authored > 0
                          ? `（${t('私聊', 'Direct')} ${scopeCounts.direct.toLocaleString()}，${t('群内发言', 'Group')} ${scopeCounts.group_authored.toLocaleString()}）`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  <VaultRedactToggle compact />
                  {!selectedIsGroup && (
                    <button
                      type="button"
                      className="vault-pill-btn"
                      onClick={() => navigateToVaultPerson(selectedPerson)}
                    >
                      <User />
                      <span>{t('查看人物档案', 'Person dossier')}</span>
                      <ArrowUpRight />
                    </button>
                  )}
                </div>
              </header>

              {/* 3-View Scope Switcher & Inline Keyword Filter */}
              <div
                className="vault-island-controls"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                  borderBottom: '0.5px solid var(--hither-sep)',
                }}
              >
                {!selectedIsGroup ? (
                  <div
                    ref={scopeIndicator.containerRef}
                    className="vault-seg-track"
                    role="tablist"
                    aria-label={t('对话范围', 'Message scope')}
                    style={{ maxWidth: '100%', overflowX: 'auto' }}
                  >
                    <span className="vault-seg-indicator" {...scopeIndicator.indicatorProps} />
                    {(
                      [
                        ['all', t('全部', 'All')],
                        ['direct', t('私聊', 'Direct')],
                        ['group_authored', t('群内发言', 'My group')],
                        ['group_context', t('完整群聊', 'Group')],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={scope === key}
                        className="vault-seg-tab"
                        onClick={() => setScope(key)}
                      >
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="vault-mini-badge">{t('微信群聊记录', 'Group chat')}</span>
                )}

                <div
                  className="vault-search-shell is-compact"
                  style={{ width: 220, flexShrink: 0 }}
                >
                  <Search />
                  <input
                    type="text"
                    value={threadQuery}
                    onChange={e => setThreadQuery(e.target.value)}
                    placeholder={t('筛选当前对话…', 'Filter in thread…')}
                    aria-label={t('筛选当前对话', 'Filter current thread')}
                  />
                  {threadQuery && (
                    <button
                      type="button"
                      className="vault-icon-pill"
                      style={{ width: 22, height: 22 }}
                      aria-label={t('清空筛选', 'Clear filter')}
                      onClick={() => setThreadQuery('')}
                    >
                      <X />
                    </button>
                  )}
                </div>
              </div>

              <div ref={threadScrollRef} className="vault-thread-messages">
                <ErrorNotice error={threadError} />
                {threadLoading ? (
                  <Busy label={t('正在读取对话记录', 'Loading thread')} />
                ) : messages.length === 0 ? (
                  <Empty
                    title={t('暂无符合条件的消息', 'No messages found')}
                    description={
                      debouncedThreadQuery
                        ? t(
                            '换个关键词，或切换到「全部」查看。',
                            'Try another keyword or switch to All.',
                          )
                        : t('当前视角下还没有记录。', 'No records under this view yet.')
                    }
                  />
                ) : (
                  <>
                    {thread?.hasMore && (
                      <div
                        ref={threadTopMoreRef}
                        style={{
                          display: 'flex',
                          justifyContent: 'center',
                          padding: '6px 0 10px',
                          fontSize: 12,
                          color: 'var(--hither-ink-3)',
                        }}
                      >
                        {threadLoadingMore
                          ? t('正在加载更早消息…', 'Loading earlier messages…')
                          : ''}
                      </div>
                    )}

                    {messages.map(msg => {
                      const hasMedia = Boolean(msg.media?.url);
                      const isPlaceholderText =
                        hasMedia && /^\[(图片|视频|语音|文件|动画表情)\]$/u.test(msg.text.trim());
                      return (
                        <article
                          key={msg.id}
                          className={`vault-msg ${msg.isSelf ? 'is-self' : ''}`}
                        >
                          <div className="vault-msg-meta">
                            <span>
                              {msg.sender || (msg.isSelf ? t('我', 'Me') : selectedPerson)}
                            </span>
                            <span className="vault-scope-tag">{scopeLabel(msg.scope)}</span>
                            {msg.kind && msg.kind !== 'text' && (
                              <span className="vault-scope-tag">{msg.kind}</span>
                            )}
                            {msg.roomName && (
                              <span className="vault-scope-tag">{msg.roomName}</span>
                            )}
                            <time>{formatMessageTime(msg.timestamp)}</time>
                          </div>
                          {msg.media?.kind === 'image' ? (
                            <div className="vault-msg-bubble is-media">
                              <img
                                src={appendRedact(msg.media.url)}
                                alt={msg.text || t('聊天图片', 'Chat image')}
                                className={`vault-msg-media-img${mediaBlurClass ? ` ${mediaBlurClass}` : ''}`}
                                loading="lazy"
                                onClick={() => {
                                  const imgs: TwinVaultPhotoItem[] = messages
                                    .filter(m => m.media?.kind === 'image')
                                    .map(m => {
                                      const mediaUrl = appendRedact(m.media!.url);
                                      return {
                                        id: m.id,
                                        takenAt: m.timestamp,
                                        date: m.timestamp.slice(0, 10),
                                        description: `${m.sender} ${m.timestamp.slice(0, 16)}`,
                                        thumbnailUrl: mediaUrl,
                                        previewUrl: mediaUrl,
                                      };
                                    });
                                  const hitIdx = Math.max(
                                    0,
                                    imgs.findIndex(p => p.id === msg.id),
                                  );
                                  setMediaLightbox({ photos: imgs, index: hitIdx });
                                }}
                              />
                              {!isPlaceholderText && msg.text && (
                                <div className="vault-msg-media-caption">{msg.text}</div>
                              )}
                            </div>
                          ) : msg.media?.kind === 'video' ? (
                            <div className="vault-msg-bubble is-media">
                              <video
                                src={appendRedact(msg.media.url)}
                                controls
                                preload="metadata"
                                className="vault-msg-media-video"
                              />
                              {!isPlaceholderText && msg.text && (
                                <div className="vault-msg-media-caption">{msg.text}</div>
                              )}
                            </div>
                          ) : msg.media?.kind === 'audio' ? (
                            <div className="vault-msg-bubble is-media">
                              <audio
                                src={appendRedact(msg.media.url)}
                                controls
                                preload="metadata"
                                className="vault-msg-media-audio"
                              />
                              {!isPlaceholderText && msg.text && (
                                <div className="vault-msg-media-caption">{msg.text}</div>
                              )}
                            </div>
                          ) : msg.media?.kind === 'file' ? (
                            <div className="vault-msg-bubble is-media">
                              <a
                                href={appendRedact(msg.media.url)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="vault-msg-media-file"
                              >
                                <Document style={{ width: 15, height: 15 }} />
                                <span>{msg.media.fileName || msg.text || t('附件', 'File')}</span>
                              </a>
                            </div>
                          ) : (
                            <div className="vault-msg-bubble">{msg.text}</div>
                          )}
                        </article>
                      );
                    })}
                  </>
                )}
              </div>
            </>
          ) : (
            <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 32 }}>
              <Empty
                title={t('选择一位联系人', 'Select a contact')}
                description={t(
                  '从左侧选择联系人，按私聊、群内发言与整群语境回看对话。',
                  'Pick a contact on the left to inspect direct and group messages.',
                )}
              />
            </div>
          )
        ) : (
          <>
            <header className="vault-island-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <h2>{t('朋友圈', 'Moments')}</h2>
                <div
                  ref={momentScopeIndicator.containerRef}
                  className="vault-seg-track"
                  role="tablist"
                  aria-label={t('朋友圈范围', 'Moments scope')}
                >
                  <span className="vault-seg-indicator" {...momentScopeIndicator.indicatorProps} />
                  <button
                    type="button"
                    role="tab"
                    aria-selected={momentScope === 'self'}
                    className="vault-seg-tab"
                    onClick={() => setMomentScope('self')}
                  >
                    {t('我发布的', 'Mine')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={momentScope === 'all'}
                    className="vault-seg-tab"
                    onClick={() => setMomentScope('all')}
                  >
                    {t('全部动态', 'All friends')}
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <VaultRedactToggle compact />
                <span className="vault-mini-badge">
                  {momentsTotal.toLocaleString()} {t('条', 'posts')}
                </span>
              </div>
            </header>

            <div className="vault-island-scroll" style={{ padding: '12px 28px 40px' }}>
              <ErrorNotice error={momentsError} />
              {momentsLoading ? (
                <Busy label={t('正在加载朋友圈', 'Loading moments')} />
              ) : visibleMoments.length === 0 ? (
                <Empty
                  title={t('没有找到朋友圈记录', 'No moments found')}
                  description={
                    debouncedMomentQuery
                      ? t('试试换个关键词检索。', 'Try another search term.')
                      : t('当前知识库暂无朋友圈动态。', 'No moments in this vault yet.')
                  }
                />
              ) : (
                <div className="vault-journal-stream" style={{ maxWidth: 740 }}>
                  {visibleMoments.map(item => (
                    <div key={item.id} className="vault-journal-day" style={{ padding: '20px 0' }}>
                      <VaultMomentCard
                        moment={redactMomentItem(item, redacted)}
                        showAuthor={momentScope === 'all'}
                        showFullTimestamp
                        onOpenLightbox={(photos, idx) =>
                          setMediaLightbox({
                            photos: redactPhotoItems(photos, redacted),
                            index: idx,
                          })
                        }
                      />
                    </div>
                  ))}

                  {moments.length < momentsTotal && (
                    <div
                      ref={momentsMoreRef}
                      style={{
                        display: 'flex',
                        justifyContent: 'center',
                        padding: '14px 0',
                        fontSize: 12.5,
                        color: 'var(--hither-ink-3)',
                      }}
                    >
                      {momentsLoadingMore
                        ? t('正在加载更早朋友圈…', 'Loading earlier moments…')
                        : ''}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {mediaLightbox && (
        <VaultPhotoLightbox
          photos={mediaLightbox.photos}
          index={mediaLightbox.index}
          onChangeIndex={next => setMediaLightbox(prev => (prev ? { ...prev, index: next } : null))}
          onClose={() => setMediaLightbox(null)}
        />
      )}
    </div>
  );
}
