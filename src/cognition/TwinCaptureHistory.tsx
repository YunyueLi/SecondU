import { useState, type RefObject } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { ArrowRight, Check, ChevronDown, Document } from '@openai/apps-sdk-ui/components/Icon';
import type { Bootstrap, Fact } from '../../shared/contracts';
import type {
  TwinBuildingSnapshot,
  TwinCapture,
  TwinReviewDecision,
  TwinSuggestion,
} from '../../shared/twin-building';
import { when } from '../components';
import { t } from '../i18n';
import { captureLabel } from './twinBuildingLabels';
import { CaptureDetail } from './TwinCaptureReview';

export function TwinCaptureHistory({
  data,
  snapshot,
  captures,
  selected,
  selectedId,
  confirmedFacts,
  pendingSuggestions,
  loaded,
  loadError,
  busy,
  canProcess,
  showAll,
  recordsOpen,
  detailRef,
  onToggleRecords,
  onToggleShowAll,
  onSelectCapture,
  onCloseCapture,
  onOpenWrite,
  onProcessCapture,
  onReviewCapture,
  onReadSource,
  onUseInTask,
  onRespondSuggestion,
}: {
  data: Bootstrap;
  snapshot: TwinBuildingSnapshot;
  captures: TwinCapture[];
  selected?: TwinCapture;
  selectedId?: string;
  confirmedFacts: Fact[];
  pendingSuggestions: TwinSuggestion[];
  loaded: boolean;
  loadError: string;
  busy: boolean;
  canProcess: boolean;
  showAll: boolean;
  recordsOpen: boolean;
  detailRef: RefObject<HTMLDivElement | null>;
  onToggleRecords: () => void;
  onToggleShowAll: () => void;
  onSelectCapture: (id: string) => void;
  onCloseCapture: () => void;
  onOpenWrite: () => void;
  onProcessCapture: (capture: TwinCapture) => void;
  onReviewCapture: (capture: TwinCapture, decisions: TwinReviewDecision[]) => Promise<void>;
  onReadSource: (id: string) => void;
  onUseInTask: (capture?: TwinCapture) => void;
  onRespondSuggestion: (
    suggestion: TwinSuggestion,
    action: 'accept' | 'dismiss' | 'correct',
    feedback?: string,
  ) => Promise<void>;
}) {
  return (
    <>
      <button
        type="button"
        className="twin-records-toggle"
        aria-expanded={recordsOpen}
        onClick={onToggleRecords}
      >
        {t('材料与理解记录', 'Materials and understanding')}
        <span>{captures.length}</span>
        <ChevronDown />
      </button>
      {recordsOpen && (
        <div className="twin-building-body">
          <div className="twin-materials">
            <div className="twin-section-heading">
              <h2>{t('最近带来的', 'What you have brought')}</h2>
              {captures.length > 4 && (
                <Button color="secondary" variant="ghost" size="sm" onClick={onToggleShowAll}>
                  {showAll ? t('收起', 'Show less') : t('全部材料', 'All materials')}
                </Button>
              )}
            </div>
            {!loaded ? (
              <p className="twin-empty-copy" role="status">
                {t('正在读取本机材料……', 'Reading local materials…')}
              </p>
            ) : !captures.length && !loadError ? (
              <div className="twin-empty-material">
                <Document />
                <p>
                  {t('第一份材料，可以很小。', 'Your first piece can be small.')}
                  <span>
                    {t(
                      '保存后，你可以在这里查看处理进展和理解依据。',
                      'Once saved, follow its progress and review the evidence here.',
                    )}
                  </span>
                </p>
                <Button color="secondary" variant="ghost" size="sm" onClick={onOpenWrite}>
                  {t('写一点', 'Add a thought')}
                  <ArrowRight />
                </Button>
              </div>
            ) : null}
            <div className="twin-capture-list">
              {(showAll ? captures : captures.slice(0, 4)).map(capture => (
                <button
                  key={capture.id}
                  type="button"
                  className={`twin-capture-row ${selectedId === capture.id ? 'is-selected' : ''}`}
                  onClick={() => onSelectCapture(capture.id)}
                  aria-expanded={selectedId === capture.id}
                >
                  <span className={`twin-state-mark is-${capture.status}`} aria-hidden="true">
                    {capture.status === 'completed' ? <Check /> : <Document />}
                  </span>
                  <span className="twin-capture-row-copy">
                    <strong>{capture.title}</strong>
                    <span>
                      {captureLabel(capture)}
                      {t('。', '.')}{' '}
                      <time dateTime={capture.createdAt}>
                        {t(
                          `资料保存于 ${when(capture.createdAt)}。`,
                          `Saved on ${when(capture.createdAt)}.`,
                        )}
                      </time>
                    </span>
                  </span>
                  <ArrowRight />
                </button>
              ))}
            </div>
            <div ref={detailRef}>
              {selected && (
                <CaptureDetail
                  key={`${selected.id}:${selected.revision}`}
                  capture={selected}
                  data={data}
                  busy={busy}
                  canProcess={canProcess}
                  onClose={onCloseCapture}
                  onProcess={() => onProcessCapture(selected)}
                  onReview={decisions => onReviewCapture(selected, decisions)}
                  onSource={onReadSource}
                  onUse={() => onUseInTask(selected)}
                />
              )}
            </div>
            {!!confirmedFacts.length && (
              <section className="twin-understanding">
                <div className="twin-section-heading">
                  <h2>{t('已经确认的理解', 'What you have confirmed')}</h2>
                  <a href="#self">
                    {t('查看画像', 'View profile')}
                    <ArrowRight />
                  </a>
                </div>
                {confirmedFacts.slice(0, 3).map(fact => (
                  <article key={fact.id}>
                    <p>{fact.statement}</p>
                    <div>
                      <span>
                        <Check />
                        {t('已确认', 'Confirmed')}
                      </span>
                      {fact.sourceIds[0] && (
                        <button type="button" onClick={() => onReadSource(fact.sourceIds[0])}>
                          {t('查看依据', 'View evidence')}
                        </button>
                      )}
                    </div>
                  </article>
                ))}
                <Button
                  color="secondary"
                  variant="outline"
                  size="sm"
                  disabled={busy || data.profile.demo}
                  onClick={() => onUseInTask()}
                >
                  {t('带着这些理解，做一件事', 'Put this understanding to work')}
                  <ArrowRight />
                </Button>
              </section>
            )}
          </div>
          <aside className="twin-help-inbox" aria-labelledby="twin-help-title">
            <div className="twin-section-heading">
              <h2 id="twin-help-title">{t('想到一件可以帮你的事', 'A thought that could help')}</h2>
            </div>
            <p className="twin-inbox-intro">
              {t(
                '从资料里的变化出发，先把建议带给你。',
                'A useful next step, grounded in what has changed.',
              )}
            </p>
            {pendingSuggestions.length ? (
              pendingSuggestions
                .slice(0, 4)
                .map(suggestion => (
                  <Suggestion
                    key={`${suggestion.id}:${suggestion.revision}`}
                    suggestion={suggestion}
                    disabled={busy || data.profile.demo}
                    canProcess={canProcess}
                    onRespond={(action, feedback) =>
                      onRespondSuggestion(suggestion, action, feedback)
                    }
                    onSource={() => onReadSource(suggestion.sourceId)}
                  />
                ))
            ) : !loaded || loadError ? (
              <p className="twin-empty-copy">
                {loadError
                  ? t(
                      '建议暂时未能载入，请重新读取。',
                      'Suggestions could not load. Please reload.',
                    )
                  : t('正在读取建议……', 'Loading suggestions…')}
              </p>
            ) : (
              <div className="twin-inbox-empty">
                <span className="twin-inbox-thread" aria-hidden="true" />
                <p>
                  {t('目前没有待处理建议。', 'There are no pending suggestions.')}
                  <span>
                    {t('你可以先带来一份材料。', 'You can bring a piece of material to start.')}
                  </span>
                </p>
              </div>
            )}
            {!!snapshot.suggestions.find(suggestion => suggestion.status !== 'pending') && (
              <details className="twin-suggestion-history">
                <summary>
                  {t('看过的建议', 'Previous suggestions')}
                  <ChevronDown />
                </summary>
                {snapshot.suggestions
                  .filter(suggestion => suggestion.status !== 'pending')
                  .slice(0, 5)
                  .map(suggestion => (
                    <div key={suggestion.id}>
                      <p>{suggestion.title}</p>
                      <small>
                        {suggestion.status === 'dismissed'
                          ? t('已收起', 'Dismissed')
                          : suggestion.status === 'corrected'
                            ? t('已纠正', 'Corrected')
                            : t('已接受', 'Accepted')}
                      </small>
                      {suggestion.captureId && (
                        <button
                          type="button"
                          onClick={() => onSelectCapture(suggestion.captureId!)}
                        >
                          {t('查看材料', 'View material')}
                          <ArrowRight />
                        </button>
                      )}
                      {suggestion.followUpTaskId && (
                        <a href={`#task/${suggestion.followUpTaskId}`}>
                          {t('打开帮助任务', 'Open the task')}
                          <ArrowRight />
                        </a>
                      )}
                    </div>
                  ))}
              </details>
            )}
          </aside>
        </div>
      )}
    </>
  );
}

function Suggestion({
  suggestion,
  disabled,
  canProcess,
  onRespond,
  onSource,
}: {
  suggestion: TwinSuggestion;
  disabled: boolean;
  canProcess: boolean;
  onRespond: (action: 'accept' | 'dismiss' | 'correct', text?: string) => Promise<void>;
  onSource: () => void;
}) {
  const [editing, setEditing] = useState(false),
    [feedback, setFeedback] = useState('');
  return (
    <article className="twin-suggestion">
      <h3>{suggestion.title}</h3>
      <p>{suggestion.description}</p>
      <button className="twin-suggestion-source" type="button" onClick={onSource}>
        <Document />
        {t('为什么想到这件事', 'What prompted this')}
        <ArrowRight />
      </button>
      {suggestion.taskId && (
        <a className="twin-suggestion-context" href={`#task/${suggestion.taskId}`}>
          {t('相关任务', 'Related task')}
          <ArrowRight />
        </a>
      )}
      {suggestion.goalId && (
        <a className="twin-suggestion-context" href="#life">
          {t('相关待办', 'Related goal')}
          <ArrowRight />
        </a>
      )}
      {editing ? (
        <div className="twin-suggestion-correction">
          <Textarea
            aria-label={t('纠正这条建议', 'Correct this suggestion')}
            placeholder={
              suggestion.kind === 'review_source'
                ? t('修正这份材料的表述……', 'Correct the wording of this material…')
                : t('这次我真正需要的帮助是……', 'What I actually need help with…')
            }
            rows={3}
            autoResize
            value={feedback}
            disabled={disabled}
            onChange={event => setFeedback(event.target.value)}
          />
          <div>
            <Button
              color="primary"
              size="sm"
              disabled={disabled || !canProcess || !feedback.trim()}
              onClick={() => void onRespond('correct', feedback.trim())}
            >
              {t('按我的意思继续', 'Continue with my correction')}
            </Button>
            <Button
              color="secondary"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => setEditing(false)}
            >
              {t('取消', 'Cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="twin-suggestion-actions">
          <Button
            color="secondary"
            variant="outline"
            size="sm"
            disabled={disabled || !canProcess}
            onClick={() => void onRespond('accept')}
          >
            {suggestion.kind === 'review_source'
              ? t('一起看看', 'Explore together')
              : t('帮我推进', 'Help me move forward')}
            <ArrowRight />
          </Button>
          <Button
            color="secondary"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => setEditing(true)}
          >
            {t('情况有变', 'Things changed')}
          </Button>
          <Button
            color="secondary"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => void onRespond('dismiss')}
          >
            {t('暂时不用', 'Not now')}
          </Button>
        </div>
      )}
      {!canProcess && !disabled && (
        <a className="twin-suggestion-context" href="#settings/model">
          {t('连接模型后继续', 'Connect a model to continue')}
          <ArrowRight />
        </a>
      )}
    </article>
  );
}
