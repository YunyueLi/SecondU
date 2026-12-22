import { useEffect, useRef, useState } from 'react';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { ArrowRight, Reload } from '@openai/apps-sdk-ui/components/Icon';
import type { Bootstrap } from '../../shared/contracts';
import type { CapturePurpose } from '../../shared/twin-building';
import { useAttachments } from '../composer/attachments';
import { ErrorNotice } from '../components';
import { t } from '../i18n';
import { useUnsavedChanges } from '../useUnsavedChanges';
import { TwinPortrait } from './TwinPortrait';
import { MaterialGallery } from './MaterialGallery';
import { buildTwinGalleryItems } from './twinBuildingLabels';
import { TwinCaptureEntryPanel, TwinImportModals } from './TwinCaptureForms';
import { TwinCaptureHistory } from './TwinCaptureHistory';
import { useTwinBuildingActions } from './useTwinBuildingActions';
import './twin-building.css';

interface Props {
  data: Bootstrap;
  profileHref?: string;
  showProfileLink?: boolean;
  onRefresh: () => Promise<void>;
  onCreateTask: (
    prompt: string,
    contextFactIds?: string[],
    agentIds?: string[],
  ) => void | Promise<void>;
}

export function TwinBuilding({
  data,
  profileHref = '#self',
  showProfileLink = true,
  onRefresh,
  onCreateTask,
}: Props) {
  const [text, setText] = useState(''),
    [purpose, setPurpose] = useState<CapturePurpose>('personal');
  const [selectedId, setSelectedId] = useState<string>(),
    [sourceId, setSourceId] = useState<string | undefined>(() =>
      location.hash.startsWith('#building/') ? location.hash.split('/')[1] : undefined,
    );
  const [showAll, setShowAll] = useState(false),
    [recordsOpen, setRecordsOpen] = useState(false);
  const [entryMode, setEntryMode] = useState<'write' | null>(null);
  const [importMode, setImportMode] = useState<'chat' | 'memory' | 'text' | 'media' | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null),
    detail = useRef<HTMLDivElement>(null);
  const attachments = useAttachments({ contextKey: 'twin-building', maxFiles: 6 });

  const model =
    data.modelConnections.find(connection => connection.id === data.defaultConnectionId) ||
    data.settings;
  const modelConfigured = !!model.hasKey;
  const canProcess = modelConfigured && data.computer.codexAvailable && !data.profile.demo;
  const confirmedFacts = data.facts.filter(fact => fact.status === 'confirmed');
  const readSource = (id: string) => setSourceId(id);
  const closeSource = () => {
    setSourceId(undefined);
    if (location.hash.startsWith('#building/'))
      history.replaceState(null, '', location.pathname + location.search + '#building');
  };

  const state = useTwinBuildingActions({
    data,
    canProcess,
    confirmedFacts,
    text,
    purpose,
    attachments,
    onClearText: () => setText(''),
    onSelectCapture: setSelectedId,
    onOpenRecords: () => setRecordsOpen(true),
    onCloseSource: closeSource,
    onRefresh,
    onCreateTask,
  });

  useUnsavedChanges({
    unsaved: !!text.trim() || attachments.items.length > 0,
    busy: state.busy === 'capture',
  });
  useEffect(() => {
    const read = () => {
      if (location.hash.startsWith('#building/')) setSourceId(location.hash.split('/')[1]);
    };
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);

  const openMaterial = (id: string) => {
    if (id === 'sources') {
      location.hash = 'artifacts';
      return;
    }
    if (id === 'connector') {
      location.hash = 'settings/connectors';
      return;
    }
    if (id === 'write') {
      setEntryMode('write');
      requestAnimationFrame(() => composer.current?.focus());
      return;
    }
    setImportMode(id as 'chat' | 'memory' | 'text' | 'media');
  };
  const select = (id: string) => {
    setSelectedId(id);
    setRecordsOpen(true);
    requestAnimationFrame(() =>
      detail.current?.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'nearest',
      }),
    );
  };

  const selected = state.captures.find(capture => capture.id === selectedId);
  const sourceCapture = sourceId
    ? state.captures.find(
        capture => capture.sourceId === sourceId || capture.upstreamSourceId === sourceId,
      )
    : undefined;
  const selectedSource =
    data.sources.find(source => source.id === sourceId) ||
    (sourceCapture
      ? {
          id: sourceCapture.sourceId,
          title: sourceCapture.title,
          text: sourceCapture.text,
          kind: 'note' as const,
          createdAt: sourceCapture.createdAt,
          demo: false,
          attachmentIds: sourceCapture.attachmentIds,
        }
      : undefined);
  const pendingSuggestions = state.snapshot.suggestions.filter(
    suggestion => suggestion.status === 'pending',
  );
  const galleryItems = buildTwinGalleryItems(data);
  const runningCapture = state.captures.find(capture => capture.status === 'running');
  const reviewCaptures = state.captures.filter(capture => capture.status === 'review');
  const pendingCount = reviewCaptures.reduce(
    (count, capture) =>
      count + capture.candidates.filter(candidate => candidate.status === 'pending').length,
    0,
  );
  const progress = runningCapture
    ? 'processing'
    : pendingCount
      ? 'review'
      : state.evidence.confirmed
        ? 'confirmed'
        : state.evidence.sources
          ? 'connected'
          : 'empty';
  const portraitCaption = runningCapture
    ? t(`正在分析《${runningCapture.title}》`, `Analyzing “${runningCapture.title}”`)
    : pendingCount
      ? t(`${pendingCount} 条待确认`, `${pendingCount} items to review`)
      : state.evidence.confirmed
        ? t(
            `已导入 ${state.evidence.sources} 份资料，已确认 ${state.evidence.confirmed} 条画像记录。`,
            `${state.evidence.sources} sources imported, ${state.evidence.confirmed} profile items confirmed.`,
          )
        : state.evidence.sources
          ? t(
              `已导入 ${state.evidence.sources} 份资料`,
              `${state.evidence.sources} sources imported`,
            )
          : t('添加首份资料', 'Add your first source');

  return (
    <section className="twin-building" aria-label={t('分身建设', 'Twin setup')}>
      <header className="twin-building-heading">
        <div>
          <h1>{t('分身建设', 'Twin setup')}</h1>
          <p>
            {t(
              '导入资料、笔记或聊天记录，经确认后生成个人画像。',
              'Import notes, files, or chats and confirm items to build your personal profile.',
            )}
          </p>
        </div>
        {showProfileLink && (
          <ButtonLink
            className="twin-profile-link"
            as="a"
            href={profileHref}
            color="secondary"
            variant="ghost"
            size="sm"
          >
            {t('查看完整画像', 'View full profile')}
            <ArrowRight />
          </ButtonLink>
        )}
      </header>
      <div className="twin-building-stage">
        <TwinPortrait
          evidence={state.evidence}
          caption={portraitCaption}
          progress={progress}
          onProgressClick={progress === 'review' ? () => select(reviewCaptures[0].id) : undefined}
        />
        <div className="twin-entry-dock">
          <MaterialGallery items={galleryItems} onOpen={openMaterial} />
        </div>
      </div>
      {entryMode && (
        <TwinCaptureEntryPanel
          composer={composer}
          attachments={attachments}
          text={text}
          purpose={purpose}
          busy={state.busy}
          demo={!!data.profile.demo}
          canProcess={canProcess}
          modelConfigured={modelConfigured}
          onChangeText={setText}
          onChangePurpose={setPurpose}
          onClose={() => setEntryMode(null)}
          onSave={state.saveCapture}
        />
      )}
      <div className="twin-feedback">
        <ErrorNotice error={state.error} />
        {state.notice && <p role="status">{state.notice}</p>}
        {state.loadError && (
          <div className="twin-load-error" role="alert">
            <span>{state.loadError}</span>
            <Button color="secondary" variant="ghost" size="sm" onClick={() => void state.load()}>
              <Reload />
              {t('重新读取', 'Reload')}
            </Button>
          </div>
        )}
      </div>
      {!data.profile.demo && (
        <TwinCaptureHistory
          data={data}
          snapshot={state.snapshot}
          captures={state.captures}
          selected={selected}
          selectedId={selectedId}
          confirmedFacts={confirmedFacts}
          pendingSuggestions={pendingSuggestions}
          loaded={state.loaded}
          loadError={state.loadError}
          busy={!!state.busy}
          canProcess={canProcess}
          showAll={showAll}
          recordsOpen={recordsOpen}
          detailRef={detail}
          onToggleRecords={() => setRecordsOpen(value => !value)}
          onToggleShowAll={() => setShowAll(value => !value)}
          onSelectCapture={select}
          onCloseCapture={() => setSelectedId(undefined)}
          onOpenWrite={() => openMaterial('write')}
          onProcessCapture={capture => void state.processCapture(capture)}
          onReviewCapture={state.reviewCapture}
          onReadSource={readSource}
          onUseInTask={capture => void state.useInTask(capture)}
          onRespondSuggestion={state.respond}
        />
      )}
      <TwinImportModals
        data={data}
        profileHref={profileHref}
        importMode={importMode}
        selectedSource={selectedSource}
        alreadyCaptured={!!sourceCapture}
        canProcess={canProcess}
        busy={!!state.busy}
        onCloseImport={() => setImportMode(null)}
        onCloseSource={closeSource}
        onRefresh={onRefresh}
        onReadSource={readSource}
        onCreateTask={onCreateTask}
        onNotice={state.setNotice}
        onExploreSource={source => void state.exploreSource(source)}
      />
    </section>
  );
}
