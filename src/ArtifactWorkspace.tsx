import { spaceStorageKey } from './space';
import { t } from './i18n';
import { useState } from 'react';
import type { Artifact, Bootstrap, Source } from '../shared/contracts';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { Search, Document, Download, Edit } from '@openai/apps-sdk-ui/components/Icon';
import { ErrorNotice, PageHeading, PageNavigation, PageToolbar, when } from './components';
import { PlatformIcon } from './cognition/PlatformIcon';
import { SourceDetail, SourcePreview } from './cognition/SourceDetail';
import { SOURCE_FILE_ACCEPT, useSourceFileImport } from './cognition/SourceImport';
import { SourceMediaImport } from './cognition/SourceMediaImport';
import './library.css';
import { ArtifactThumbnail } from './artifacts/ArtifactPreview';
import { artifactFormat } from './artifacts/format.mjs';
import { ArtifactEditor, type ArtifactViewState } from './ArtifactEditor';
import { useSlidingIndicator } from './design-system/useSlidingIndicator';
import { useFlipList } from './design-system/useFlipList';

export { ArtifactEditor, type ArtifactViewState };

function ViewIcon({ list = false }: { list?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      {list ? (
        <>
          <path d="M8 6h13M8 12h13M8 18h13" />
          <path d="M3 6h1M3 12h1M3 18h1" />
        </>
      ) : (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </>
      )}
    </svg>
  );
}
function BookmarkIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z" />
    </svg>
  );
}
type LibraryItem = {
  id: string;
  title: string;
  text: string;
  date: string;
  kind: 'artifact' | 'source';
  source?: Source;
  artifact?: Artifact;
};
export function ArtifactWorkspace({
  data,
  id,
  onRefresh,
}: {
  data: Bootstrap;
  id?: string;
  onRefresh: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [layout, setLayout] = useState(() =>
    localStorage.getItem('hither.library.view') === 'list' ? 'list' : 'grid',
  );
  const { containerRef: libraryTabsRef, indicatorProps: libraryTabIndicator } =
    useSlidingIndicator<HTMLElement>(`${id ? 'detail' : 'list'}:${filter}`);
  const libraryListRef = useFlipList<HTMLDivElement>(
    `${id ? 'detail' : 'list'}:${layout}:${filter}:${search.trim().toLowerCase()}`,
  );
  const favoritesKey = `hither.library.saved.${data.computer.id}`;
  const [saved, setSaved] = useState<string[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(spaceStorageKey(favoritesKey)) || '[]');
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  });
  const [sourceId, setSourceId] = useState<string>();
  const [error, setError] = useState('');
  const [mediaImport, setMediaImport] = useState(false);
  const sourceImport = useSourceFileImport({ onRefresh, onImported: () => setFilter('sources') });
  const fileRef = sourceImport.inputRef,
    importing = sourceImport.busy;
  const artifact = data.artifacts.find(item => item.id === id);
  const source = data.sources.find(item => item.id === sourceId);
  function toggleSaved(key: string) {
    const next = saved.includes(key) ? saved.filter(v => v !== key) : [...saved, key];
    setSaved(next);
    try {
      localStorage.setItem(spaceStorageKey(favoritesKey), JSON.stringify(next));
    } catch {
      setError(t('收藏暂时无法保存。', 'Could not save this bookmark.'));
    }
  }

  if (artifact)
    return (
      <div className="artifact-page">
        <div className="workspace-backline">
          <PageNavigation />
          <ButtonLink as="a" color="secondary" variant="ghost" href="#artifacts">
            {t('返回资料库', 'Back to library')}
          </ButtonLink>
        </div>
        <ArtifactEditor
          key={artifact.id}
          artifact={artifact}
          readOnly={false}
          onRefresh={onRefresh}
        />
      </div>
    );
  const all: LibraryItem[] = [
    ...data.artifacts
      .filter(
        a =>
          a.classification !== 'reply_snapshot' &&
          (!data.profile.demo || !data.tasks.find(task => task.id === a.taskId)?.archived),
      )
      .map(a => ({
        id: `artifact:${a.id}`,
        title: a.name,
        text: a.content,
        date: a.updatedAt,
        kind: 'artifact' as const,
        artifact: a,
      })),
    ...data.sources.map(s => ({
      id: `source:${s.id}`,
      title: s.title,
      text: s.text,
      date: s.createdAt,
      kind: 'source' as const,
      source: s,
    })),
  ];
  const items = all
    .filter(
      item =>
        (filter === 'all' ||
          (filter === 'saved' && saved.includes(item.id)) ||
          (filter === 'artifacts' && item.kind === 'artifact') ||
          (filter === 'sources' && item.kind === 'source')) &&
        `${item.title} ${item.text}`.toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="library-workspace">
      <PageHeading
        title={t('资料库', 'Library')}
        description={t(
          '管理导入资料、文档与任务成果。',
          'Manage imported sources, documents, and deliverables.',
        )}
        compactDescription={t('管理文档与资料。', 'Manage documents and sources.')}
        illustration="/art/page-library-v1.png"
      />
      <PageToolbar
        className="library-toolbar"
        label={t('资料库筛选与视图', 'Library filters and views')}
      >
        <nav
          ref={libraryTabsRef}
          className="library-tabs sliding-tabs"
          aria-label={t('资料分类', 'Library filters')}
        >
          <span
            className="sliding-tab-indicator sliding-tab-indicator--pill"
            {...libraryTabIndicator}
          />
          {[
            { id: 'all', label: t('全部', 'All') },
            { id: 'saved', label: t('收藏', 'Saved') },
            { id: 'artifacts', label: t('成果', 'Created') },
            { id: 'sources', label: t('来源', 'Sources') },
          ].map(item => (
            <Button
              key={item.id}
              color="secondary"
              variant="ghost"
              selected={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </Button>
          ))}
          <span className="library-count">{t(`${items.length} 项`, `${items.length} items`)}</span>
        </nav>
        <div className="library-tools">
          <Button
            color="secondary"
            variant="ghost"
            uniform
            selected={layout === 'grid'}
            aria-label={t('网格视图', 'Grid view')}
            onClick={() => {
              setLayout('grid');
              localStorage.setItem('hither.library.view', 'grid');
            }}
          >
            <ViewIcon />
          </Button>
          <Button
            color="secondary"
            variant="ghost"
            uniform
            selected={layout === 'list'}
            aria-label={t('列表视图', 'List view')}
            onClick={() => {
              setLayout('list');
              localStorage.setItem('hither.library.view', 'list');
            }}
          >
            <ViewIcon list />
          </Button>
          <Input
            size="md"
            variant="outline"
            pill
            value={search}
            onChange={e => setSearch(e.target.value)}
            startAdornment={<Search />}
            aria-label={t('搜索资料库', 'Search library')}
            placeholder={t('搜索资料库', 'Search library')}
          />
          <Menu>
            <Menu.Trigger>
              <Button color="primary" loading={importing}>
                {t('新建', 'New')}
                <span aria-hidden="true">⌄</span>
              </Button>
            </Menu.Trigger>
            <Menu.Content align="end" minWidth={190}>
              <Menu.Item
                onSelect={() => {
                  location.hash = 'assistant';
                }}
              >
                <Edit />
                {t('开始创作', 'Start creating')}
              </Menu.Item>
              <Menu.Item
                disabled={!!sourceImport.committed}
                onSelect={() => fileRef.current?.click()}
              >
                <Download />
                {t('导入文字文件', 'Import text file')}
              </Menu.Item>
              <Menu.Item onSelect={() => setMediaImport(true)}>
                <Download />
                {t('导入照片与视频', 'Import photos and videos')}
              </Menu.Item>
              <Menu.Item
                onSelect={() => {
                  location.hash = 'sources';
                }}
              >
                <Document />
                {t('管理来源', 'Manage sources')}
              </Menu.Item>
            </Menu.Content>
          </Menu>
        </div>
      </PageToolbar>
      <input
        ref={fileRef}
        type="file"
        accept={SOURCE_FILE_ACCEPT}
        hidden
        disabled={importing || !!sourceImport.committed}
        onChange={e => void sourceImport.importFile(e.target.files?.[0])}
      />
      <ErrorNotice error={error || sourceImport.error} />
      {sourceImport.committed && (
        <Button
          color="secondary"
          variant="outline"
          disabled={importing}
          loading={importing}
          onClick={() => void sourceImport.retryRefresh()}
        >
          {t('重试刷新资料库', 'Retry library refresh')}
        </Button>
      )}

      {items.length ? (
        <div ref={libraryListRef} className={`library-${layout}`}>
          {items.map(item => (
            <article className="library-card" key={item.id} data-flip-id={item.id}>
              <button
                className="library-open"
                onClick={() =>
                  item.artifact
                    ? (location.hash = `artifacts/${item.artifact.id}`)
                    : setSourceId(item.source!.id)
                }
              >
                <div
                  className={`library-preview ${item.artifact?.type === 'code' ? 'is-code' : ''}`}
                  aria-hidden="true"
                >
                  {item.artifact ? (
                    <ArtifactThumbnail artifact={item.artifact} large />
                  ) : (
                    <SourcePreview source={item.source!} attachments={data.attachments} />
                  )}
                </div>
                <div className="library-card-label">
                  <strong title={item.title}>{item.title}</strong>
                  <div className="library-card-meta">
                    <span className="library-card-kind">
                      {item.source?.import ? (
                        <PlatformIcon platform={item.source.import.platform} />
                      ) : (
                        <Document />
                      )}
                      {item.artifact ? artifactFormat(item.artifact).label : t('来源', 'Source')}
                    </span>
                    <time dateTime={item.date}>{when(item.date)}</time>
                  </div>
                </div>
              </button>
              <Button
                className="library-favorite"
                color="secondary"
                variant="ghost"
                size="sm"
                uniform
                aria-pressed={saved.includes(item.id)}
                aria-label={
                  saved.includes(item.id)
                    ? t(`取消收藏 ${item.title}`, `Unsave ${item.title}`)
                    : t(`收藏 ${item.title}`, `Save ${item.title}`)
                }
                onClick={() => toggleSaved(item.id)}
              >
                <BookmarkIcon filled={saved.includes(item.id)} />
              </Button>
            </article>
          ))}
        </div>
      ) : (
        <div className="library-empty">
          <img className="paper-spot" src="/art/paper-notebook.png" alt="" />
          <h2>
            {search
              ? t('无匹配资料', 'No matching files')
              : filter === 'saved'
                ? t('暂无收藏', 'No saved items')
                : t('暂无资料', 'No files yet')}
          </h2>
          <p>
            {search
              ? t('请调整搜索关键词。', 'Try a different keyword.')
              : filter === 'saved'
                ? t(
                    '点击资料卡片上的书签图标即可收藏。',
                    'Click the bookmark icon on any item to save it here.',
                  )
                : t(
                    '导入外部资料，或保存对话生成的文档与文件。',
                    'Import sources or save files created in conversations.',
                  )}
          </p>
          <Button
            color="secondary"
            variant="outline"
            onClick={() =>
              search
                ? setSearch('')
                : sourceImport.committed
                  ? void sourceImport.retryRefresh()
                  : fileRef.current?.click()
            }
          >
            {search
              ? t('清除搜索', 'Clear search')
              : sourceImport.committed
                ? t('重试刷新资料库', 'Retry library refresh')
                : t('导入资料', 'Import a file')}
          </Button>
        </div>
      )}
      {mediaImport && (
        <SourceMediaImport
          onClose={() => setMediaImport(false)}
          onRefresh={onRefresh}
          onImported={source => {
            setFilter('sources');
            setSourceId(source.id);
          }}
        />
      )}
      {source && (
        <SourceDetail
          source={source}
          attachments={data.attachments}
          facts={data.facts}
          onClose={() => setSourceId(undefined)}
          action={
            <div className="cog-actions">
              <Button
                color="secondary"
                variant="ghost"
                onClick={() => {
                  setSourceId(undefined);
                  location.hash = 'sources';
                }}
              >
                {t('管理来源', 'Manage sources')}
              </Button>
              <Button
                color="primary"
                onClick={() => {
                  setSourceId(undefined);
                  location.hash = `building/${source.id}`;
                }}
              >
                {t('用于分身建设', 'Use for my twin')}
              </Button>
            </div>
          }
        />
      )}
    </div>
  );
}
