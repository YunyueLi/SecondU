import { useState } from 'react';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import {
  ArrowRight,
  Check,
  ChevronDown,
  CloseBold,
  Document,
  Edit,
  Reload,
} from '@openai/apps-sdk-ui/components/Icon';
import type { Bootstrap } from '../../shared/contracts';
import type {
  TwinCandidate,
  TwinCandidateValue,
  TwinCapture,
  TwinReviewDecision,
} from '../../shared/twin-building';
import { MessageAttachments } from '../composer/attachments';
import { when } from '../components';
import { t } from '../i18n';
import { useUnsavedChanges } from '../useUnsavedChanges';
import { candidateKind, candidateText, captureLabel, reviewLabel } from './twinBuildingLabels';

export function CaptureDetail({
  capture,
  data,
  busy,
  canProcess,
  onClose,
  onProcess,
  onReview,
  onSource,
  onUse,
}: {
  capture: TwinCapture;
  data: Bootstrap;
  busy: boolean;
  canProcess: boolean;
  onClose: () => void;
  onProcess: () => void;
  onReview: (decisions: TwinReviewDecision[]) => Promise<void>;
  onSource: (id: string) => void;
  onUse: () => void;
}) {
  const [decisions, setDecisions] = useState<Record<string, TwinReviewDecision>>({});
  const pending = capture.candidates.filter(candidate => candidate.status === 'pending');
  const decided = pending.filter(candidate => decisions[candidate.id]).length;
  const attachments = (data.attachments || []).filter(item =>
    capture.attachmentIds.includes(item.id),
  );
  const needsReview = capture.status === 'review';
  useUnsavedChanges({ unsaved: needsReview && Object.keys(decisions).length > 0, busy });
  const hasAccepted = capture.candidates.some(
    candidate => candidate.status === 'accepted' || candidate.status === 'corrected',
  );
  return (
    <section className="twin-capture-detail" aria-label={capture.title}>
      <header>
        <div>
          <Badge
            color={
              capture.status === 'failed'
                ? 'danger'
                : capture.status === 'review'
                  ? 'warning'
                  : 'secondary'
            }
            size="sm"
          >
            {captureLabel(capture)}
          </Badge>
          <h3>{capture.title}</h3>
        </div>
        <Button
          color="secondary"
          variant="ghost"
          uniform
          size="sm"
          aria-label={t('收起材料详情', 'Close material details')}
          onClick={onClose}
        >
          <CloseBold />
        </Button>
      </header>
      {capture.text && (
        <details className="twin-original">
          <summary>
            {t('你带来的原文', 'Your original words')}
            <ChevronDown />
          </summary>
          <p>{capture.text}</p>
        </details>
      )}
      {capture.textTruncated && (
        <p className="twin-detail-note">
          {t(
            '本轮整理正文前 40000 字，全文仍保留。',
            'This pass reads the first 40,000 characters. The full original is retained.',
          )}
        </p>
      )}
      {!!attachments.length && <MessageAttachments attachments={attachments} />}
      {capture.summary && <p className="twin-capture-summary">{capture.summary}</p>}
      {capture.status === 'running' && (
        <p className="twin-processing-copy" role="status">
          <span aria-hidden="true" />
          {t(
            '正在结合原文梳理。完成后，新的理解会先停在这里等你确认。',
            'Working through the original material. New understanding will wait here for your review.',
          )}
        </p>
      )}
      {capture.status === 'queued' && (
        <p className="twin-detail-note">
          {t(
            '原始材料已经保存，还没有运行模型。',
            'The original material is saved. The model has not run yet.',
          )}
        </p>
      )}
      {capture.error && (
        <div className="twin-capture-error" role="alert">
          <strong>{t('这次处理没有完成', 'This attempt did not finish')}</strong>
          <p>{capture.error}</p>
          <small>
            {t(
              '材料与之前的处理记录仍然保留。',
              'Your material and previous attempts are still here.',
            )}
          </small>
        </div>
      )}
      {(capture.status === 'queued' || capture.status === 'failed') && (
        <div className="twin-detail-actions">
          {canProcess ? (
            <Button color="primary" size="sm" disabled={busy} onClick={onProcess}>
              {capture.status === 'failed' ? <Reload /> : <ArrowRight />}
              {capture.status === 'failed'
                ? t('重新处理', 'Try again')
                : t('开始理解', 'Explore this material')}
            </Button>
          ) : (
            <ButtonLink as="a" href="#settings/model" color="secondary" variant="outline" size="sm">
              {t('配置后继续', 'Set up to continue')}
              <ArrowRight />
            </ButtonLink>
          )}
        </div>
      )}
      {needsReview && (
        <div className="twin-review-intro">
          <h4>{t('这样理解，准确吗？', 'Does this sound right?')}</h4>
          <p>
            {capture.purpose === 'personal'
              ? t(
                  '逐条看一看。只有你确认的内容会进入个人画像。',
                  'Review each point. Only what you confirm joins your profile.',
                )
              : t(
                  '逐条看一看。这次审阅不会加入长期个人画像。',
                  'Review each point. This review will stay outside your long-term profile.',
                )}
          </p>
        </div>
      )}
      <div className="twin-candidates">
        {capture.candidates.map(candidate => (
          <Candidate
            key={candidate.id}
            candidate={candidate}
            decision={decisions[candidate.id]}
            editable={needsReview && candidate.status === 'pending'}
            disabled={busy}
            data={data}
            onSource={onSource}
            onDecision={decision =>
              setDecisions(current => ({ ...current, [candidate.id]: decision }))
            }
          />
        ))}
      </div>
      {needsReview && (
        <div className="twin-review-submit">
          <span>
            {pending.length
              ? t(
                  `已选择 ${decided} / ${pending.length} 条`,
                  `Reviewed ${decided} of ${pending.length}`,
                )
              : t('没有需要添加的个人理解', 'No personal context to add')}
          </span>
          <Button
            color="primary"
            size="sm"
            disabled={busy || decided !== pending.length}
            onClick={() => void onReview(pending.map(candidate => decisions[candidate.id]))}
          >
            {t('保存我的确认', 'Save my review')}
            <Check />
          </Button>
        </div>
      )}
      {capture.status === 'completed' && hasAccepted && (
        <div className="twin-detail-actions">
          <Button
            color="secondary"
            variant="outline"
            size="sm"
            disabled={busy || data.profile.demo}
            onClick={onUse}
          >
            {t('用于接下来的一件事', 'Use in my next task')}
            <ArrowRight />
          </Button>
        </div>
      )}
      {!!capture.events.length && (
        <details className="twin-processing-history">
          <summary>
            {t('处理记录', 'Processing history')}
            <ChevronDown />
          </summary>
          <ol>
            {capture.events.map(event => (
              <li key={event.id}>
                <span>
                  {
                    {
                      received: t('原始材料已保存', 'Original material saved'),
                      started: t('已开始真实模型任务', 'Model task started'),
                      review_ready: t('理解已生成，等待审阅', 'Understanding ready for review'),
                      failed: t('处理未完成', 'Processing did not finish'),
                      reviewed: t('用户审阅已保存', 'Your review saved'),
                      corrected: t('用户纠正已保存', 'Your correction saved'),
                    }[event.type]
                  }
                </span>
                <time>{when(event.at)}</time>
                {event.taskId && (
                  <a href={`#task/${event.taskId}`}>
                    {t('查看任务', 'View task')}
                    <ArrowRight />
                  </a>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
      {capture.activeTaskId && (
        <a className="twin-running-task" href={`#task/${capture.activeTaskId}`}>
          {t('打开真实任务，查看过程', 'Open the task to see its progress')}
          <ArrowRight />
        </a>
      )}
    </section>
  );
}

function Candidate({
  candidate,
  decision,
  editable,
  disabled,
  data,
  onSource,
  onDecision,
}: {
  candidate: TwinCandidate;
  decision?: TwinReviewDecision;
  editable: boolean;
  disabled: boolean;
  data: Bootstrap;
  onSource: (id: string) => void;
  onDecision: (decision: TwinReviewDecision) => void;
}) {
  const [editing, setEditing] = useState(false),
    [value, setValue] = useState<TwinCandidateValue>(candidate.value);
  useUnsavedChanges({
    unsaved: editable && editing && JSON.stringify(value) !== JSON.stringify(candidate.value),
    busy: disabled,
  });
  const valueValid =
    'statement' in value
      ? !!value.statement.trim()
      : 'name' in value
        ? !!value.name.trim()
        : !!value.title.trim() && !!value.date.trim();
  return (
    <article className={`twin-candidate ${decision ? `has-${decision.action}` : ''}`}>
      <div className="twin-candidate-meta">
        <span>{candidateKind(candidate)}</span>
        <span>
          {editable
            ? decision
              ? decision.action === 'accept'
                ? t('将确认', 'Will confirm')
                : decision.action === 'correct'
                  ? t('将按修改保存', 'Will save correction')
                  : t('将不采用', 'Will not adopt')
              : t('待你确认', 'Awaiting your review')
            : reviewLabel(candidate.status)}
        </span>
      </div>
      {!editing ? (
        <>
          <h4>
            {decision?.action === 'correct' && decision.value
              ? 'statement' in decision.value
                ? decision.value.statement
                : 'name' in decision.value
                  ? decision.value.name
                  : decision.value.title
              : candidateText(candidate)}
          </h4>
          {'description' in candidate.value && candidate.value.description && (
            <p>
              {decision?.value && 'description' in decision.value
                ? decision.value.description
                : candidate.value.description}
            </p>
          )}
          {'date' in candidate.value && (
            <time>
              {decision?.value && 'date' in decision.value
                ? decision.value.date
                : candidate.value.date}
            </time>
          )}
        </>
      ) : (
        <div className="twin-candidate-editor">
          {'statement' in value ? (
            <Textarea
              aria-label={t('修正这条理解', 'Correct this understanding')}
              rows={3}
              autoResize
              value={value.statement}
              disabled={disabled}
              onChange={event => setValue({ ...value, statement: event.target.value })}
            />
          ) : (
            <>
              {'name' in value ? (
                <Input
                  aria-label={t('人物姓名', 'Person name')}
                  value={value.name}
                  disabled={disabled}
                  onChange={event => setValue({ ...value, name: event.target.value })}
                />
              ) : (
                <>
                  <Input
                    aria-label={t('经历标题', 'Experience title')}
                    value={value.title}
                    disabled={disabled}
                    onChange={event => setValue({ ...value, title: event.target.value })}
                  />
                  <Input
                    aria-label={t('日期', 'Date')}
                    value={value.date}
                    disabled={disabled}
                    onChange={event => setValue({ ...value, date: event.target.value })}
                  />
                </>
              )}
              <Textarea
                aria-label={t('修正描述', 'Correct description')}
                rows={3}
                autoResize
                value={value.description}
                disabled={disabled}
                onChange={event => setValue({ ...value, description: event.target.value })}
              />
            </>
          )}
          <div>
            <Button
              color="primary"
              size="sm"
              disabled={disabled || !valueValid}
              onClick={() => {
                onDecision({ candidateId: candidate.id, action: 'correct', value });
                setEditing(false);
              }}
            >
              {t('使用我的表述', 'Use my wording')}
            </Button>
            <Button
              color="secondary"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => setEditing(false)}
            >
              {t('取消修改', 'Cancel edit')}
            </Button>
          </div>
        </div>
      )}
      <div className="twin-candidate-evidence">
        {candidate.evidence.map((evidence, index) => (
          <div key={`${evidence.sourceId}:${index}`}>
            {evidence.excerpt && <blockquote>{evidence.excerpt}</blockquote>}
            <button type="button" onClick={() => onSource(evidence.sourceId)}>
              <Document />
              <span>
                {data.sources.find(source => source.id === evidence.sourceId)?.title ||
                  t('查看原始材料', 'View original material')}
              </span>
              <ArrowRight />
            </button>
          </div>
        ))}
      </div>
      {editable && !editing && (
        <div className="twin-candidate-actions">
          <Button
            color="secondary"
            variant={decision?.action === 'accept' ? 'soft' : 'ghost'}
            selected={decision?.action === 'accept'}
            size="sm"
            disabled={disabled}
            onClick={() => onDecision({ candidateId: candidate.id, action: 'accept' })}
          >
            <Check />
            {t('准确', 'That is right')}
          </Button>
          <Button
            color="secondary"
            variant={decision?.action === 'correct' ? 'soft' : 'ghost'}
            selected={decision?.action === 'correct'}
            size="sm"
            disabled={disabled}
            onClick={() => {
              setValue(decision?.value || candidate.value);
              setEditing(true);
            }}
          >
            <Edit />
            {t('改一下', 'Adjust')}
          </Button>
          <Button
            color="secondary"
            variant={decision?.action === 'reject' ? 'soft' : 'ghost'}
            selected={decision?.action === 'reject'}
            size="sm"
            disabled={disabled}
            onClick={() => onDecision({ candidateId: candidate.id, action: 'reject' })}
          >
            {t('不采用', 'Do not adopt')}
          </Button>
        </div>
      )}
    </article>
  );
}
