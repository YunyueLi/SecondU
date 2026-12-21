import { useUnsavedChanges } from '../useUnsavedChanges';
import { useRef, useState } from 'react';
import type {
  ActivityImportPreview,
  ActivityImportResult,
  DailyActivity,
} from '../../shared/contracts';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { FileUpload, ArrowRight, Download } from '@openai/apps-sdk-ui/components/Icon';
import { Dialog, Empty, ErrorNotice, Field, TaskBadge } from '../components';
import { t, getLocale } from '../i18n';
import { write, messageOf } from '../api';
import './daily-activity.css';
function dateLabel(value: string) {
  const [y, m, d] = value.split('-');
  return getLocale() === 'en'
    ? m
      ? new Intl.DateTimeFormat('en', {
          month: 'short',
          ...(d ? { day: 'numeric' as const } : {}),
        }).format(new Date(Number(y), Number(m) - 1, Number(d || 1)))
      : y
    : m
      ? `${Number(m)}月${d ? `${Number(d)}日` : ''}`
      : y;
}
function fullDate(value: string) {
  return value.length === 4
    ? value
    : getLocale() === 'en'
      ? `${dateLabel(value)} ${value.slice(0, 4)}`
      : `${value.slice(0, 4)}年${dateLabel(value)}`;
}
export const activityKinds = () => [
  { value: 'task', label: t('SecondU 任务', 'SecondU task') },
  { value: 'room', label: t('Agent 对话', 'Agent conversation') },
  { value: 'import', label: t('导入活动', 'Imported activity') },
  { value: 'manual', label: t('手动记录', 'Manual note') },
];
function activityDay(item: DailyActivity) {
  if (!item.startAt) return item.date || '';
  const date = new Date(item.startAt);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function activityTime(value: string) {
  return new Intl.DateTimeFormat(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));
}
function ActivityTime({ item }: { item: DailyActivity }) {
  return (
    <div className="daily-activity-time">
      {item.startAt ? (
        <>
          <time dateTime={item.startAt}>{activityTime(item.startAt)}</time>
          {item.endAt && (
            <small>
              {activityDay({ ...item, startAt: item.endAt }) !== activityDay(item)
                ? fullDate(activityDay({ ...item, startAt: item.endAt })) + ' '
                : ''}
              {activityTime(item.endAt)}
            </small>
          )}
        </>
      ) : (
        <small>{t('未记录时刻', 'Time not recorded')}</small>
      )}
    </div>
  );
}
export function DailyActivities({
  items,
  filter,
  refs,
  onEdit,
}: {
  items: DailyActivity[];
  filter: string;
  refs: (ids: string[], compact?: boolean) => React.ReactNode;
  onEdit: (id: string) => void;
}) {
  const filtered = items.filter(item => filter === 'all' || item.kind === filter),
    days = [...new Set(filtered.map(activityDay))].sort((a, b) => b.localeCompare(a));
  return (
    <div className="daily-activities">
      <p className="daily-activity-boundary">
        {t(
          '仅包含 SecondU 内的记录、手动笔记和你确认导入的活动。未读取其他应用或录制屏幕。',
          'Only SecondU records, manual notes, and activity you import. Other apps and your screen are not monitored.',
        )}
        <span>
          {t('时间按当前电脑时区显示', 'Times use this computer’s time zone')}（
          {Intl.DateTimeFormat().resolvedOptions().timeZone}）
        </span>
      </p>
      {days.map(day => (
        <section className="daily-activity-day" key={day}>
          <h2>
            {fullDate(day)}
            <small>
              {filtered.filter(item => activityDay(item) === day).length} {t('条记录', 'records')}
            </small>
          </h2>
          <div>
            {filtered
              .filter(item => activityDay(item) === day)
              .map(item => (
                <article className="daily-activity" key={item.id}>
                  <ActivityTime item={item} />
                  <div className="daily-activity-body">
                    <div className="daily-activity-heading">
                      <h3>{item.title}</h3>
                      {item.status !== 'recorded' && <TaskBadge status={item.status} />}
                    </div>
                    {item.summary.length > 200 ? (
                      <details className="daily-activity-description">
                        <summary>{t('查看完整记录', 'Read full record')}</summary>
                        <p>{item.summary}</p>
                      </details>
                    ) : (
                      <p>{item.summary}</p>
                    )}
                    <div className="daily-activity-meta">
                      <span>{activityKinds().find(kind => kind.value === item.kind)?.label}</span>
                      {item.app && <span>{item.app}</span>}
                      {item.demo && (
                        <span className="daily-demo-label">
                          {item.kind === 'task' || item.kind === 'room'
                            ? t('示例记录', 'Example record')
                            : t('虚构示例', 'Fictional example')}
                        </span>
                      )}
                      {item.taskId && (
                        <a href={`#task/${item.taskId}`}>
                          {t('原任务', 'Original task')}
                          <ArrowRight />
                        </a>
                      )}
                      {item.roomId && (
                        <a href={`#agents/${item.roomId}`}>
                          {item.roomTitle || t('原会话', 'Original chat')}
                        </a>
                      )}
                      {item.sourceUrl && (
                        <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                          {t('原始链接', 'Source link')}
                          <ArrowRight />
                        </a>
                      )}
                      {item.lifeEventId && (
                        <button onClick={() => onEdit(item.lifeEventId!)}>
                          {t('编辑笔记', 'Edit note')}
                        </button>
                      )}
                      {item.sourceIds.length > 0 && (
                        <details>
                          <summary>{t('查看原始来源', 'Original sources')}</summary>
                          {refs(item.sourceIds, true)}
                        </details>
                      )}
                    </div>
                    {item.reference && (
                      <p className="daily-activity-reference">
                        {t('原始引用：', 'Original reference: ')}
                        {item.reference}
                      </p>
                    )}
                    {item.endDate && (
                      <small>
                        {t('记录结束日期：', 'Recorded end date: ')}
                        {fullDate(item.endDate)}
                      </small>
                    )}
                  </div>
                </article>
              ))}
          </div>
        </section>
      ))}
      {!filtered.length && (
        <Empty
          title={t('这段日常还没有记录', 'No daily activity yet')}
          description={t(
            '在 SecondU 中开始对话或任务，或导入你已有的活动 JSON。普通对话不会成为人生经历。',
            'Start a chat or task in SecondU, or import your activity JSON. Conversations do not become life milestones.',
          )}
        />
      )}
    </div>
  );
}

const activityExample = () => ({
  format: 'hither.activity.v1',
  sourceId: 'fictional-workday-example',
  demo: true,
  activities: [
    {
      id: 'work-001',
      title: t('梳理文件预览反馈（示例）', 'Review file preview feedback (example)'),
      summary: t(
        '虚构示例：整理两条待验证的问题，没有连接任何外部应用。',
        'Fictional example: organize two questions to validate. No external app is connected.',
      ),
      start: '2026-09-29T09:00:00+08:00',
      end: '2026-09-29T09:30:00+08:00',
      app: 'Example editor',
      reference: 'local-export/activity-001',
    },
  ],
});
export function ActivityImportDialog({
  onClose,
  onRefresh,
}: {
  onClose: () => void;
  onRefresh: () => Promise<void>;
}) {
  const [content, setContent] = useState(''),
    [filename, setFilename] = useState('activities.json'),
    [preview, setPreview] = useState<ActivityImportPreview>(),
    [result, setResult] = useState<ActivityImportResult>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  useUnsavedChanges({
    unsaved: !result && (!!content || filename !== 'activities.json' || !!preview),
    busy,
  });
  async function loadFile(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      if (file.size > 512 * 1024)
        throw Error(
          t(
            '文件最多 512 KiB，请按日期拆分。',
            'Files can be up to 512 KiB. Split larger files by date.',
          ),
        );
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      setContent(text);
      setFilename(file.name);
      setPreview(undefined);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  async function inspect() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setPreview(
        await write<ActivityImportPreview>('/imports/activity/preview', { filename, content }),
      );
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    if (!preview || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!result)
        setResult(
          await write<ActivityImportResult>('/imports/activity/commit', {
            previewId: preview.previewId,
          }),
        );
      await onRefresh();
      onClose();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  function download() {
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(activityExample(), null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = href;
    a.download = 'hither-activity-example.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  return (
    <Dialog
      title={t('导入日常活动', 'Import daily activity')}
      className="daily-import-dialog"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="daily-import">
        <p>
          {t(
            '先预览，再保存到本机。原始 JSON 会保留为来源，不会自动生成认知或人生经历，也不会触发模型或自动化。',
            'Preview before saving locally. The original JSON is retained as a source. It does not create personal facts or milestones, or trigger models or automations.',
          )}
        </p>
        {!preview ? (
          <>
            <div className="daily-import-actions">
              <input
                ref={fileInput}
                hidden
                type="file"
                accept=".json,application/json"
                disabled={busy}
                onChange={e => {
                  void loadFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Button
                color="secondary"
                variant="outline"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                <FileUpload />
                {t('选择 JSON 文件', 'Choose JSON file')}
              </Button>
              <Button color="secondary" variant="ghost" disabled={busy} onClick={download}>
                <Download />
                {t('下载格式示例', 'Download format example')}
              </Button>
            </div>
            <Field
              label={t('活动 JSON', 'Activity JSON')}
              hint={t(
                '格式 hither.activity.v1；每条需 id、title、summary、start。时间包含时区；最多 500 条、512 KiB。',
                'Use hither.activity.v1. Each entry needs id, title, summary and start. Timestamps include a time zone. Up to 500 entries and 512 KiB.',
              )}
            >
              <Textarea
                rows={12}
                value={content}
                disabled={busy}
                onChange={e => {
                  setContent(e.target.value);
                  setPreview(undefined);
                }}
                placeholder={JSON.stringify(activityExample(), null, 2)}
                aria-label={t('粘贴活动 JSON', 'Paste activity JSON')}
              />
            </Field>
            <small>{filename}</small>
          </>
        ) : (
          <>
            <div className="daily-import-counts">
              <strong>
                {t(
                  `将新增 ${preview.counts.added} 条活动`,
                  `Will add ${preview.counts.added} activities`,
                )}
              </strong>
              <span>
                {t(
                  `已识别 ${preview.counts.duplicates} 条重复记录`,
                  `Found ${preview.counts.duplicates} duplicate records`,
                )}
              </span>
              <small>
                {t('来源标识：', 'Source ID: ')}
                {preview.sourceId}
              </small>
            </div>
            <div className="daily-import-preview">
              {preview.items.map(item => (
                <article key={item.id}>
                  <div>
                    <strong>{item.title}</strong>
                    {item.demo && <span>{t('虚构示例', 'Fictional example')}</span>}
                  </div>
                  <p>{item.summary}</p>
                  <time>
                    {new Date(item.startAt!).toLocaleString(getLocale())}
                    {item.endAt ? ` — ${new Date(item.endAt).toLocaleString(getLocale())}` : ''}
                  </time>
                  {item.app && <small>{item.app}</small>}
                  {item.sourceUrl && <p>{item.sourceUrl}</p>}
                  {item.reference && (
                    <p>
                      {t('原始引用：', 'Original reference: ')}
                      {item.reference}
                    </p>
                  )}
                </article>
              ))}
            </div>
            <small>
              {t(
                '预览按当前电脑时区显示；原始时间与引用完整保存在来源中。',
                'The preview uses this computer’s time zone. Original timestamps and references remain in the source.',
              )}
            </small>
          </>
        )}
        {result && (
          <p role="status">
            {t(
              '活动已保存。刷新尚未完成，重试不会重复导入。',
              'Activity is saved. Refreshing did not finish; retrying will not import duplicates.',
            )}
          </p>
        )}
        <ErrorNotice error={error} />
        <div className="life-form-actions">
          {preview && !result && (
            <Button
              color="secondary"
              variant="ghost"
              disabled={busy}
              onClick={() => setPreview(undefined)}
            >
              {t('修改 JSON', 'Edit JSON')}
            </Button>
          )}
          <Button
            color="primary"
            loading={busy}
            disabled={busy || !content.trim()}
            onClick={() => void (preview ? commit() : inspect())}
          >
            {result
              ? t('重试刷新', 'Retry refresh')
              : preview
                ? t('确认导入', 'Confirm import')
                : t('预览活动', 'Preview activity')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
