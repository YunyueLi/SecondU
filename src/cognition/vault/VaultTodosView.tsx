import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Checkbox } from '@openai/apps-sdk-ui/components/Checkbox';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import {
  ArrowRight,
  Calendar,
  CheckCircle,
  Document,
  Plus,
  X,
} from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultTodoItem, TwinVaultTodosResponse } from '../../../shared/contracts';
import { Busy, ErrorNotice } from '../../components';
import { t, useLocale } from '../../i18n';
import { ThemeDecoration } from '../../themes/ThemeDecoration';
import { invalidateTwinVaultStatus, twinVaultApi } from './useTwinVault';
import { VaultRedactToggle, useVaultRedact } from './VaultRedactContext';
import './VaultStyles.css';

const LIST_COLORS = ['blue', 'orange', 'purple', 'green', 'gray'] as const;

export function VaultTodosView({
  onCreateTask,
}: {
  onCreateTask?: (prompt: string) => void | Promise<void>;
}) {
  useLocale();
  const { redacted } = useVaultRedact();
  const [data, setData] = useState<TwinVaultTodosResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState<string>('open');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [newTitle, setNewTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());
  const [navWidth, setNavWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('hither.todoNavWidth'));
      if (Number.isFinite(saved) && saved >= 180 && saved <= 360) return saved;
    } catch {
      /* ignore */
    }
    return 228;
  });
  const resizingRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = resizingRef.current;
      if (!drag) return;
      const next = Math.max(
        180,
        Math.min(360, Math.round(drag.startWidth + (e.clientX - drag.startX))),
      );
      setNavWidth(next);
    };
    const onUp = () => {
      if (!resizingRef.current) return;
      resizingRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('hither.todoNavWidth', String(navWidth));
    } catch {
      /* ignore */
    }
  }, [navWidth]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    twinVaultApi
      .getTodos(redacted)
      .then(res => {
        if (!active) return;
        setData(res);
      })
      .catch(err => {
        if (!active) return;
        setError(err instanceof Error ? err.message : t('待办读取失败', 'Failed to load todos'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [redacted]);

  const allItems = data?.items || [];
  const openItems = useMemo(() => allItems.filter(item => item.status !== 'done'), [allItems]);
  const doneItems = useMemo(() => allItems.filter(item => item.status === 'done'), [allItems]);

  const groups = useMemo(() => {
    const names = [...(data?.groups || [])];
    for (const item of allItems) {
      const g = item.group || t('提醒事项', 'Reminders');
      if (!names.includes(g)) names.push(g);
    }
    return names
      .map((name, idx) => ({
        id: `group:${name}`,
        name,
        color: LIST_COLORS[idx % LIST_COLORS.length],
        openCount: openItems.filter(item => (item.group || t('提醒事项', 'Reminders')) === name)
          .length,
      }))
      .filter(g => !(g.openCount === 0 && /已完成|completed|done/iu.test(g.name)));
  }, [data, allItems, openItems]);

  const smartLists = useMemo(
    () => [
      {
        id: 'open',
        label: t('全部', 'All'),
        icon: <Document />,
        color: 'gray',
        items: openItems,
      },
      {
        id: 'all',
        label: t('含已完成', 'All items'),
        icon: <Calendar />,
        color: 'blue',
        items: allItems,
      },
      {
        id: 'done',
        label: t('完成', 'Completed'),
        icon: <CheckCircle />,
        color: 'green',
        items: doneItems,
      },
    ],
    [openItems, allItems, doneItems],
  );

  const currentGroup = groups.find(g => g.id === view);
  const currentSmart = smartLists.find(s => s.id === view) || smartLists[0];

  const visibleItems = useMemo(() => {
    const base = currentGroup
      ? openItems.filter(item => (item.group || t('提醒事项', 'Reminders')) === currentGroup.name)
      : currentSmart.items;
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(item =>
      `${item.title} ${item.note || ''} ${item.group || ''}`.toLowerCase().includes(q),
    );
  }, [currentGroup, currentSmart, openItems, query]);

  const groupedVisible = useMemo(() => {
    if (currentGroup) {
      return visibleItems.length ? [{ key: '', label: '', items: visibleItems }] : [];
    }
    const map = new Map<string, TwinVaultTodoItem[]>();
    for (const g of groups) map.set(g.name, []);
    for (const item of visibleItems) {
      const name = item.group || t('提醒事项', 'Reminders');
      const list = map.get(name);
      if (list) list.push(item);
      else map.set(name, [item]);
    }
    return Array.from(map.entries())
      .filter(([, list]) => list.length > 0)
      .map(([name, list]) => ({ key: name, label: name, items: list }));
  }, [currentGroup, groups, visibleItems]);

  const selected = allItems.find(item => item.id === selectedId);
  const heading = currentGroup?.name || currentSmart.label;
  const headingColor = currentGroup?.color || currentSmart.color;

  async function handleAddTodo(event: FormEvent) {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title || adding || !data?.writable || redacted) return;
    setAdding(true);
    setError('');
    try {
      const targetGroup = currentGroup?.name || data.groups[0] || undefined;
      const updated = await twinVaultApi.addTodo({ title, group: targetGroup });
      setData(updated);
      setNewTitle('');
      if (view === 'done') setView('open');
      invalidateTwinVaultStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('添加待办失败', 'Failed to add todo'));
    } finally {
      setAdding(false);
    }
  }

  async function handleToggle(item: TwinVaultTodoItem) {
    if (!data?.writable || redacted || togglingIds.has(item.id)) return;
    const nextStatus = item.status === 'done' ? 'open' : 'done';
    const snapshot = data;

    setTogglingIds(prev => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    setError('');
    setData(prev =>
      prev
        ? {
            ...prev,
            items: prev.items.map(todo =>
              todo.id === item.id ? { ...todo, status: nextStatus } : todo,
            ),
          }
        : prev,
    );

    try {
      const updated = await twinVaultApi.toggleTodo({
        id: item.id,
        line: item.line,
        status: nextStatus,
      });
      setData(updated);
      invalidateTwinVaultStatus();
    } catch (err) {
      setData(snapshot);
      setError(err instanceof Error ? err.message : t('更新待办状态失败', 'Failed to toggle todo'));
    } finally {
      setTogglingIds(prev => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  }

  function chooseView(next: string) {
    setView(next);
    setSelectedId(undefined);
    setQuery('');
  }

  const sourceFileLabel = redacted
    ? t('已脱敏清单', 'Redacted list')
    : data?.sourcePath
      ? data.sourcePath.split('/').pop() || data.sourcePath
      : '当前待办.md';

  if (loading) {
    return (
      <div className="vault-page">
        <Busy label={t('正在读取待办清单', 'Loading todos')} />
      </div>
    );
  }

  return (
    <div className="vault-page">
      <header className="vault-topbar">
        <div className="vault-topbar-left">
          <h1>{t('待办与近况', 'Reminders')}</h1>
          <span className="vault-topbar-meta">
            {openItems.length} {t('项进行中', 'open')}
          </span>
        </div>
        <div className="vault-topbar-right">
          <VaultRedactToggle compact />
        </div>
      </header>

      <section
        className={`todo-workspace vault-todo-resizable vault-todo-shell ${selected ? 'has-detail' : ''}`}
        style={{ '--todo-nav-w': `${navWidth}px` } as CSSProperties}
        aria-label={t('待办事项', 'Reminders')}
      >
        <aside className="todo-navigation" style={{ position: 'relative' }}>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t('调整清单栏宽度', 'Resize lists sidebar')}
            className="vault-todo-resizer"
            onPointerDown={e => {
              e.preventDefault();
              resizingRef.current = { startX: e.clientX, startWidth: navWidth };
              document.body.style.cursor = 'col-resize';
              document.body.style.userSelect = 'none';
            }}
          />
          <div className="todo-smart-lists">
            {smartLists.map(item => (
              <Button
                key={item.id}
                color="secondary"
                variant="ghost"
                className={`todo-smart todo-color-${item.color}`}
                selected={view === item.id}
                aria-pressed={view === item.id}
                onClick={() => chooseView(item.id)}
              >
                <span className="todo-smart-icon">{item.icon}</span>
                <span className="todo-smart-label">{item.label}</span>
                <strong>{item.items.length}</strong>
              </Button>
            ))}
          </div>

          <div className="todo-lists-heading">
            <h2>{t('我的清单', 'My lists')}</h2>
          </div>

          <nav className="todo-custom-lists" aria-label={t('我的清单', 'My lists')}>
            {groups.map(group => (
              <Button
                key={group.id}
                color="secondary"
                variant="ghost"
                className={`todo-list-link todo-color-${group.color}`}
                selected={view === group.id}
                aria-pressed={view === group.id}
                onClick={() => chooseView(group.id)}
              >
                <span className="todo-list-dot" />
                <span>{group.name}</span>
                <small>{group.openCount}</small>
              </Button>
            ))}
          </nav>

          <p
            style={{
              marginTop: 'auto',
              paddingTop: 18,
              paddingLeft: 10,
              fontSize: 11.5,
              lineHeight: 1.5,
              color: 'var(--hither-ink-3)',
            }}
          >
            {sourceFileLabel}（
            {data?.writable ? t('实时回写', 'Live write-back') : t('只读', 'Read-only')}）
          </p>
        </aside>

        <div className="todo-content">
          <header className={`todo-heading todo-color-${headingColor}`}>
            <ThemeDecoration kind="now" />
            <h2
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 600,
                lineHeight: 1.25,
                letterSpacing: '-0.02em',
              }}
            >
              {heading}
            </h2>
            <span>{visibleItems.length}</span>
          </header>

          <div className="todo-search">
            <Input
              aria-label={t('搜索待办', 'Search reminders')}
              placeholder={t('搜索待办', 'Search reminders')}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>

          <ErrorNotice error={error} />

          <div className="todo-items">
            {groupedVisible.map(section => (
              <section className="todo-group" key={section.key || 'single'}>
                {section.label && <h2>{section.label}</h2>}
                {section.items.map(item => {
                  const isDone = item.status === 'done';
                  const isBusy = togglingIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`todo-row ${item.id === selectedId ? 'is-selected' : ''} ${isDone ? 'is-complete' : ''}`}
                    >
                      <Checkbox
                        className="todo-check"
                        label={
                          <span className="todo-sr-only">
                            {isDone
                              ? t(`重新开始：${item.title}`, `Reopen: ${item.title}`)
                              : t(`完成：${item.title}`, `Complete: ${item.title}`)}
                          </span>
                        }
                        checked={isDone}
                        disabled={!data?.writable || isBusy}
                        onCheckedChange={() => void handleToggle(item)}
                      />
                      <button
                        type="button"
                        className="todo-row-main"
                        aria-pressed={selectedId === item.id}
                        onClick={() =>
                          setSelectedId(prev => (prev === item.id ? undefined : item.id))
                        }
                      >
                        <span className="todo-row-title">{item.title}</span>
                        {item.note && (
                          <span className="todo-row-meta">
                            <span className="todo-note-indicator">{item.note}</span>
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>

          {!visibleItems.length && (
            <p className="todo-empty">
              {query
                ? t('没有匹配的待办', 'No matching reminders')
                : view === 'done'
                  ? t('还没有完成的事项', 'No completed reminders')
                  : t('没有待办事项', 'No reminders')}
            </p>
          )}

          {data?.writable && view !== 'done' && (
            <form className="todo-add" onSubmit={handleAddTodo}>
              <Plus />
              <Input
                aria-label={t('新待办标题', 'New reminder title')}
                placeholder={
                  currentGroup
                    ? t(`添加到「${currentGroup.name}」`, `Add to ${currentGroup.name}`)
                    : t('添加提醒事项', 'Add a reminder')
                }
                value={newTitle}
                disabled={adding}
                onChange={e => setNewTitle(e.target.value)}
              />
              {newTitle.trim() && (
                <Button color="primary" size="sm" type="submit" disabled={adding}>
                  {adding ? t('写入中…', 'Saving…') : t('添加', 'Add')}
                </Button>
              )}
            </form>
          )}
        </div>

        {selected && (
          <aside className="todo-detail" aria-label={t('待办详情', 'Reminder details')}>
            <header>
              <h2>{t('详情', 'Details')}</h2>
              <Button
                color="secondary"
                variant="ghost"
                uniform
                size="sm"
                aria-label={t('关闭详情', 'Close details')}
                onClick={() => setSelectedId(undefined)}
              >
                <X />
              </Button>
            </header>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--hither-ink-3)',
                    marginBottom: 4,
                  }}
                >
                  {t('事项', 'Reminder')}
                </div>
                <div style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.55 }}>
                  {selected.title}
                </div>
              </div>

              {selected.group && (
                <div>
                  <div style={{ fontSize: 12, color: 'var(--hither-ink-3)', marginBottom: 4 }}>
                    {t('所属清单', 'List')}
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--hither-ink-2)' }}>
                    {selected.group}
                  </div>
                </div>
              )}

              {selected.note && (
                <div>
                  <div style={{ fontSize: 12, color: 'var(--hither-ink-3)', marginBottom: 4 }}>
                    {t('备注', 'Notes')}
                  </div>
                  <div style={{ fontSize: 13.5, lineHeight: 1.65, color: 'var(--hither-ink-2)' }}>
                    {selected.note}
                  </div>
                </div>
              )}

              <div style={{ fontSize: 12, color: 'var(--hither-ink-3)' }}>
                {t('来源文件：', 'Source: ')}
                {sourceFileLabel}
              </div>
            </div>

            <div className="todo-detail-actions">
              {data?.writable && (
                <Button
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  disabled={togglingIds.has(selected.id)}
                  onClick={() => void handleToggle(selected)}
                >
                  {selected.status === 'done'
                    ? t('标为未完成', 'Reopen')
                    : t('标为已完成', 'Complete')}
                </Button>
              )}
              {onCreateTask && (
                <Button
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void onCreateTask(
                      t(
                        `帮我推进这件事：${selected.title}${selected.note ? `（${selected.note}）` : ''}`,
                        `Help me work on this: ${selected.title}${selected.note ? ` (${selected.note})` : ''}`,
                      ),
                    )
                  }
                >
                  {t('交给 SecondU', 'Ask SecondU')}
                  <ArrowRight />
                </Button>
              )}
            </div>
          </aside>
        )}
      </section>
    </div>
  );
}
