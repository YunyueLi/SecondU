import { type Dispatch } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Checkbox } from '@openai/apps-sdk-ui/components/Checkbox';
import { Switch } from '@openai/apps-sdk-ui/components/Switch';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import {
  ArrowRight,
  Camera,
  Check,
  Desktop,
  Document,
  Mic,
  Mobile,
} from '@openai/apps-sdk-ui/components/Icon';
import { t } from './i18n';
import type { SimAction, SimCapability, SimDevice, SimState } from './deviceSimulation';
import {
  deviceName,
  eventText,
  sceneSubtitle,
  sceneTitle,
  statusName,
  storyDraft,
} from './deviceSimulatorCopy';

function GlassesIcon() {
  return (
    <svg viewBox="0 0 28 24" fill="none" stroke="currentColor" aria-hidden="true">
      <rect x="2" y="8" width="10" height="9" rx="3" />
      <rect x="16" y="8" width="10" height="9" rx="3" />
      <path d="M12 11c1-2 3-2 4 0M2 10l2-5m22 5-2-5" />
    </svg>
  );
}

const deviceIcon = (device: SimDevice) =>
  device === 'glasses' ? <GlassesIcon /> : device === 'desktop' ? <Desktop /> : <Mobile />;

export function DeviceContextLedger({ state, hasDraft }: { state: SimState; hasDraft: boolean }) {
  return (
    <section
      className="device-context-ledger"
      aria-label={t('跨设备上下文清单', 'Cross-device context inventory')}
    >
      <article>
        <Document />
        <div>
          <strong>{t('项目概览.md', 'Project overview.md')}</strong>
          <small>
            {t(
              '文字原件，来自桌面，9 月 30 日 09:10',
              'Original text from desktop, 30 September at 09:10',
            )}
          </small>
          <p>
            {t(
              '目标：验证请求、执行与可编辑成果的完整流程。',
              'Goal: validate the complete journey from request to execution and editable result.',
            )}
          </p>
          <span>
            {t(
              '已关联工作台试点评审，并完成确认。',
              'Linked to the workspace pilot review and confirmed.',
            )}
          </span>
        </div>
      </article>
      <article>
        <Desktop />
        <div>
          <strong>{t('工作台原型.png', 'Workspace prototype.png')}</strong>
          <small>
            {t(
              '屏幕图像，来自桌面，9 月 30 日 10:05',
              'Screen image from desktop, 30 September at 10:05',
            )}
          </small>
          <p>
            {t(
              '保留任务列表、进度与成果编辑区域，作为本轮评审依据。',
              'Retains the task list, progress and result editor for this review.',
            )}
          </p>
          <span>
            {t('关联原型评审，来源为版本 2。', 'Linked to the prototype review, source version 2.')}
          </span>
        </div>
      </article>
      {state.inputs.map(input => (
        <article key={input.id}>
          {input.kind === 'voice' ? <Mic /> : <Camera />}
          <div>
            <strong>
              {input.kind === 'voice'
                ? t('现场语音原文', 'Original field transcript')
                : t('现场图像与观察记录', 'Field image and observation')}
            </strong>
            <small>
              {t(
                `来自眼镜，9 月 30 日 11:${String(26 + input.capturedAt).padStart(2, '0')}，来源 r${input.revision}`,
                `From glasses, 30 September at 11:${String(26 + input.capturedAt).padStart(2, '0')}, source r${input.revision}`,
              )}
            </small>
            <p>{input.content}</p>
            <span>
              {input.confirmed
                ? t('已确认用于本次任务', 'Confirmed for this task')
                : t('待核对意图', 'Intent awaiting review')}
            </span>
          </div>
        </article>
      ))}
      <article>
        <Document />
        <div>
          <strong>{t('任务与成果状态', 'Task and result state')}</strong>
          <small>
            {state.taskId} / r{state.revision} / {statusName(state.status)}
          </small>
          <p>
            {hasDraft
              ? t(
                  '桌面和手机引用同一份清单，修改会产生新版本。',
                  'Desktop and phone refer to the same checklist. Editing creates a new revision.',
                )
              : t(
                  '现场内容会保留来源信息，确认目标后形成可编辑草稿。',
                  'Field notes keep their source details. Confirming the goal creates an editable draft.',
                )}
          </p>
          <span>
            {state.review
              ? t(
                  `手机正在审阅 r${state.review.revision}`,
                  `Phone is reviewing r${state.review.revision}`,
                )
              : t('尚未发起手机审阅', 'Phone review has not started')}
          </span>
        </div>
      </article>
    </section>
  );
}

export function DeviceStoryControls({
  device,
  state,
  finished,
  hasDraft,
  dirty,
  noisy,
  dictation,
  answer,
  draft,
  scene,
  onSetDevice,
  onSetDictation,
  onSetAnswer,
  onReset,
  onToDesktop,
  onToPhone,
  dispatch,
}: {
  device: SimDevice;
  state: SimState;
  finished: boolean;
  hasDraft: boolean;
  dirty: boolean;
  noisy: boolean;
  dictation: string;
  answer: string;
  draft: string;
  scene: string;
  onSetDevice: (device: SimDevice) => void;
  onSetDictation: (value: string) => void;
  onSetAnswer: (value: string) => void;
  onReset: () => void;
  onToDesktop: () => void;
  onToPhone: () => void;
  dispatch: Dispatch<SimAction>;
}) {
  return (
    <div className="device-story-copy">
      <span className="device-story-device">
        {deviceIcon(device)}
        {deviceName(device)}
      </span>
      <h2>{sceneTitle(device, state.status)}</h2>
      <p>{sceneSubtitle(device, state.status)}</p>
      {state.status === 'cancelled' ? (
        <div className="device-story-prompt">
          <strong>{t('这轮演示已停止', 'This walkthrough has stopped')}</strong>
          <p>
            {t(
              '记录和草稿仍保留在这里。重新体验可开始新一轮。',
              'The note and draft remain here. Start again for a fresh walkthrough.',
            )}
          </p>
          <Button color="primary" size="sm" onClick={onReset}>
            {t('重新开始', 'Start again')}
          </Button>
        </div>
      ) : device === 'glasses' ? (
        <>
          {state.status === 'idle' && (
            <>
              <Button
                color="primary"
                size="md"
                disabled={!state.capabilities.audio || !state.online.glasses || !dictation.trim()}
                onClick={() => dispatch({ type: 'dictate', text: dictation, noisy })}
              >
                <Mic />
                {t('添加现场语音', 'Add field dictation')}
              </Button>
              <details className="device-story-edit-note">
                <summary>{t('编辑语音转录内容', 'Edit the voice transcript')}</summary>
                <Textarea
                  size="md"
                  rows={3}
                  aria-label={t('现场口述内容', 'Field dictation text')}
                  value={dictation}
                  onChange={event => onSetDictation(event.target.value)}
                />
              </details>
            </>
          )}
          {state.status === 'clarifying' && (
            <div className="device-story-prompt">
              <strong>
                {state.noisy
                  ? t('刚才有点吵，再确认一句', 'It was noisy. One quick check.')
                  : t('整理成内测清单，好吗？', 'A pilot checklist?')}
              </strong>
              <p>{t('先弄清你要的结果，再往下做。', 'Clarify the outcome before moving ahead.')}</p>
              <Textarea
                size="md"
                rows={2}
                aria-label={t('补充任务意图', 'Clarify task intent')}
                value={answer}
                onChange={event => onSetAnswer(event.target.value)}
              />
              <Button
                color="primary"
                size="md"
                disabled={!answer.trim() || !state.online.glasses}
                onClick={onToDesktop}
              >
                {t('确认目标，在桌面继续', 'Confirm and continue on desktop')}
                <ArrowRight />
              </Button>
            </div>
          )}
          {!finished && (
            <div className="device-scene-capture">
              <Button
                size="sm"
                color="secondary"
                variant="outline"
                disabled={!state.capabilities.camera || !state.online.glasses}
                onClick={() => dispatch({ type: 'observe' })}
              >
                <Camera />
                {t('查看现场图像', 'Inspect the field image')}
              </Button>
              {state.observing && (
                <div className="device-observation-offer">
                  <img
                    src="/art/guide-world-v1.png"
                    alt={t(
                      '虚构场景图像，用于演示现场资料关联。',
                      'Fictional scene image demonstrating source association.',
                    )}
                  />
                  <p>{scene}</p>
                  <Button
                    size="sm"
                    color="primary"
                    onClick={() => dispatch({ type: 'capture', text: scene })}
                  >
                    {t('加入本次任务资料', 'Add to this task')}
                  </Button>
                  <Button
                    size="sm"
                    color="secondary"
                    variant="ghost"
                    onClick={() => dispatch({ type: 'dismissObservation' })}
                  >
                    {t('取消添加', 'Cancel')}
                  </Button>
                </div>
              )}
            </div>
          )}
          {['ready', 'review', 'complete'].includes(state.status) && (
            <div className="device-story-prompt">
              <strong>{t('这句话已经记下了', 'Your note is captured')}</strong>
              <p>{state.answer}</p>
              <Button color="primary" size="sm" onClick={() => onSetDevice('desktop')}>
                {t('到桌面继续', 'Continue on desktop')}
                <ArrowRight />
              </Button>
            </div>
          )}
        </>
      ) : device === 'desktop' ? (
        hasDraft && state.status !== 'clarifying' && state.status !== 'ready' ? (
          <div className="device-story-next">
            <p>
              {dirty
                ? t(
                    '改动还在草稿中。下一步会先保存，再交给手机。',
                    'Your edits are in the draft. The next step saves them before phone review.',
                  )
                : t(
                    '你可以直接改右侧文字。内容变了，旧确认就不再有效。',
                    'Edit the text directly. Any change invalidates the old approval.',
                  )}
            </p>
            <Button
              color="primary"
              size="md"
              disabled={!draft.trim() || !state.online.desktop}
              onClick={onToPhone}
            >
              {dirty
                ? t('保存并到手机确认', 'Save and review on phone')
                : t('到手机确认', 'Review on phone')}
              <ArrowRight />
            </Button>
            <Button
              size="sm"
              color="secondary"
              variant="ghost"
              disabled={!dirty || !draft.trim() || !state.online.desktop}
              onClick={() => dispatch({ type: 'revise', content: draft })}
            >
              {t('只保存修改', 'Save edits only')}
            </Button>
          </div>
        ) : (
          <div className="device-story-next">
            <p>
              {t(
                '先在现场留下想法并确认目标，桌面就能接着整理。',
                'Capture a thought and clarify the goal before continuing here.',
              )}
            </p>
            <Button
              color="primary"
              size="sm"
              disabled={!state.online.desktop && state.status === 'ready'}
              onClick={() =>
                state.status === 'ready'
                  ? dispatch({
                      type: 'prepare',
                      content: storyDraft(state.brief, state.answer),
                    })
                  : onSetDevice('glasses')
              }
            >
              {state.status === 'ready'
                ? t('整理成草稿', 'Prepare the draft')
                : t('回到现场', 'Back to the scene')}
            </Button>
          </div>
        )
      ) : (
        <div className="device-story-next">
          {state.status === 'complete' ? (
            <>
              <span className="device-story-complete">
                <Check />
                {t('当前草稿已确认', 'Current draft approved')}
              </span>
              <p>
                {t(
                  '记录、草稿和你的确认已连在同一件事里。',
                  'Your note, draft and approval are now part of the same task.',
                )}
              </p>
              <Button color="secondary" variant="outline" size="sm" onClick={onReset}>
                {t('再体验一次', 'Try again')}
              </Button>
            </>
          ) : (
            <>
              <p>
                {state.queued
                  ? t(
                      '确认暂时留在手机上。恢复连接后会检查内容，再继续一次。',
                      'Your approval is waiting on the phone. Reconnection checks the draft before continuing once.',
                    )
                  : t(
                      '确认按钮就在手机卡片里。你也可以返回桌面继续修改。',
                      'Approve inside the phone card, or go back to edit on desktop.',
                    )}
              </p>
              <Button
                color="secondary"
                variant="ghost"
                size="sm"
                onClick={() => onSetDevice('desktop')}
              >
                {t('返回桌面修改', 'Back to desktop')}
              </Button>
              {state.queued && (
                <Button
                  color="primary"
                  size="sm"
                  onClick={() => {
                    dispatch({ type: 'network', device: 'phone', online: true });
                    dispatch({ type: 'network', device: 'desktop', online: true });
                  }}
                >
                  {t('恢复连接，继续', 'Reconnect and continue')}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function DeviceStoryVisual({
  device,
  state,
  dictation,
  hasDraft,
  draft,
  dirty,
  stale,
  onSetDraft,
  dispatch,
}: {
  device: SimDevice;
  state: SimState;
  dictation: string;
  hasDraft: boolean;
  draft: string;
  dirty: boolean;
  stale: boolean;
  onSetDraft: (value: string) => void;
  dispatch: Dispatch<SimAction>;
}) {
  return (
    <div className="device-story-visual">
      <img
        className="device-story-art"
        src={
          device === 'glasses'
            ? '/art/guide-world-v1.png'
            : device === 'desktop'
              ? '/art/guide-workshop-v1.png'
              : '/art/pencil-garden.png'
        }
        alt=""
      />
      {device === 'glasses' ? (
        <div className="device-field-moment">
          <span className="device-field-place">
            {t('9 月 30 日 11:26 的现场访谈', 'Field interview on 30 September at 11:26')}
          </span>
          <div className="device-field-note">
            <span className="device-field-note-icon">
              <Mic />
            </span>
            <div>
              <small>
                {state.status === 'idle'
                  ? t('现场语音转录示例', 'Example field transcript')
                  : state.speaking
                    ? t('正在回应你', 'A short response')
                    : t('已留在这项任务里', 'Kept with this task')}
              </small>
              <p>{state.brief || dictation}</p>
              {state.capabilities.display && state.status !== 'idle' && (
                <span className="device-field-display">
                  {state.status === 'clarifying'
                    ? t('要整理成什么？', 'What would you like to make?')
                    : t(
                        `任务 ${state.taskId}，r${state.revision}`,
                        `Task ${state.taskId}, r${state.revision}`,
                      )}
                </span>
              )}
            </div>
          </div>
          <span className="device-field-caption">
            {t(
              '语音原文与来源随同一任务保留。',
              'The transcript and its source details stay with the task.',
            )}
          </span>
        </div>
      ) : device === 'desktop' ? (
        <div className="device-document-window">
          <header>
            <Document />
            <strong>{t('咖啡馆内测清单', 'Café pilot checklist')}</strong>
            <span>
              {hasDraft
                ? t(`可编辑草稿 r${state.revision}`, `Editable draft r${state.revision}`)
                : t('等待现场记录', 'Waiting for your note')}
            </span>
          </header>
          {hasDraft ? (
            <div className="device-document-body">
              <Textarea
                variant="soft"
                rows={14}
                aria-label={t('演示草稿正文', 'Demo draft content')}
                value={draft}
                disabled={
                  state.status === 'cancelled' ||
                  state.status === 'clarifying' ||
                  state.status === 'ready'
                }
                onChange={event => onSetDraft(event.target.value)}
              />
              <footer>
                {dirty ? t('有未保存的修改', 'Unsaved changes') : t('已保存', 'Saved')}
              </footer>
            </div>
          ) : (
            <div className="device-document-empty">
              <Document />
              <p>
                {t(
                  '你的现场便签会从这里，变成下一步。',
                  'Your field note becomes a next step here.',
                )}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="device-story-phone">
          <div className="device-phone-speaker" aria-hidden="true" />
          <div className="device-phone-status">
            <span>9:41</span>
            <span>{state.online.phone ? t('已连接', 'Connected') : t('暂时离线', 'Offline')}</span>
          </div>
          <div className="device-phone-app">
            <span>SecondU</span>
            <small>
              {t('工作台试点评审', 'Workspace pilot review')} /{' '}
              {state.review ? `r${state.review.revision}` : t('等待成果', 'Awaiting result')}
            </small>
          </div>
          {state.status === 'complete' ? (
            <div className="device-phone-done">
              <Check />
              <h3>{t('已确认', 'Approved')}</h3>
              <p>{t('咖啡馆内测清单', 'Café pilot checklist')}</p>
              <span>
                {t(
                  '任务状态与成果版本已同步。',
                  'Task status and the result revision are synchronized.',
                )}
              </span>
            </div>
          ) : (
            <div className="device-phone-card">
              <Document />
              <h3>{t('内测清单准备好了', 'Your pilot checklist is ready')}</h3>
              {state.review ? (
                <>
                  <div className="device-phone-preview">{state.review.content}</div>
                  {stale && (
                    <p className="device-phone-warning">
                      {t(
                        '桌面内容已变更或确认已超时。请重新查看。',
                        'The draft changed or this approval expired. Review it again.',
                      )}
                    </p>
                  )}
                  {state.queued && (
                    <p className="device-phone-waiting" role="status">
                      {t('已记下确认，等待连接', 'Approval queued until reconnection')}
                    </p>
                  )}
                  <Button
                    color="primary"
                    size="md"
                    block
                    disabled={state.status === 'cancelled' || !!state.queued}
                    onClick={() =>
                      stale ? dispatch({ type: 'review' }) : dispatch({ type: 'approve' })
                    }
                  >
                    {stale
                      ? t('重新查看最新内容', 'Review the latest draft')
                      : !state.online.phone
                        ? t('确认，联网后继续', 'Approve when back online')
                        : t('确认这份草稿', 'Approve this draft')}
                  </Button>
                </>
              ) : (
                <>
                  <p>
                    {t(
                      '在桌面整理好后，最新内容会出现在这里。',
                      'Prepare the draft on desktop, then review it here.',
                    )}
                  </p>
                  <Button
                    color="primary"
                    size="sm"
                    block
                    disabled={!hasDraft || !state.online.phone || state.status === 'cancelled'}
                    onClick={() => dispatch({ type: 'review' })}
                  >
                    {t('查看待确认草稿', 'Load the draft')}
                  </Button>
                </>
              )}
            </div>
          )}
          <div className="device-phone-home" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

export function DeviceAdvancedControls({
  state,
  finished,
  noisy,
  dictation,
  scene,
  onSetNoisy,
  onSetDevice,
  dispatch,
}: {
  state: SimState;
  finished: boolean;
  noisy: boolean;
  dictation: string;
  scene: string;
  onSetNoisy: (value: boolean) => void;
  onSetDevice: (device: SimDevice) => void;
  dispatch: Dispatch<SimAction>;
}) {
  return (
    <details className="device-story-advanced">
      <summary>
        {t('试试中断、断网与其他情况', 'Try interruptions, offline use and other cases')}
      </summary>
      <div className="device-advanced-grid">
        <section>
          <h3>{t('眼镜能做什么', 'Glasses capabilities')}</h3>
          {(['audio', 'camera', 'display'] as SimCapability[]).map(capability => (
            <Switch
              key={capability}
              checked={state.capabilities[capability]}
              onCheckedChange={enabled => dispatch({ type: 'capability', capability, enabled })}
              label={
                capability === 'audio'
                  ? t('音频', 'Audio')
                  : capability === 'camera'
                    ? t('相机', 'Camera')
                    : t('显示', 'Display')
              }
            />
          ))}
          <p>
            {!state.capabilities.camera
              ? t(
                  '没有相机时，现场图片不会成为输入。',
                  'Without a camera, scene images cannot become input.',
                )
              : t(
                  '观察只提出候选，是否使用仍由你确认。',
                  'Observation suggests a candidate; you decide whether to use it.',
                )}
          </p>
          <Checkbox
            checked={noisy}
            onCheckedChange={onSetNoisy}
            disabled={finished}
            label={t('让现场有些噪音', 'Add scene noise')}
          />
          <Button
            size="sm"
            color="secondary"
            variant="outline"
            disabled={finished || !state.capabilities.audio || !state.online.glasses}
            onClick={() => {
              dispatch({ type: 'dictate', text: dictation, noisy });
              onSetDevice('glasses');
            }}
          >
            {t('重新模拟口述', 'Try dictation again')}
          </Button>
          <Button
            size="sm"
            color="secondary"
            variant="ghost"
            disabled={finished || !state.capabilities.camera || !state.online.glasses}
            onClick={() => dispatch({ type: 'observe' })}
          >
            <Camera />
            {t('看看主动观察', 'Try proactive observation')}
          </Button>
          {state.observing && (
            <div className="device-observation-offer">
              <p>{scene}</p>
              <Button
                size="sm"
                color="primary"
                onClick={() => {
                  dispatch({ type: 'capture', text: scene });
                  onSetDevice('glasses');
                }}
              >
                {t('作为候选使用', 'Use as a candidate')}
              </Button>
              <Button
                size="sm"
                color="secondary"
                variant="ghost"
                onClick={() => dispatch({ type: 'dismissObservation' })}
              >
                {t('忽略', 'Dismiss')}
              </Button>
            </div>
          )}
        </section>
        <section>
          <h3>{t('临时断网，也不重复做', 'Offline without duplicate actions')}</h3>
          {(['glasses', 'desktop', 'phone'] as SimDevice[]).map(item => (
            <Switch
              key={item}
              checked={state.online[item]}
              onCheckedChange={online => dispatch({ type: 'network', device: item, online })}
              label={t(`${deviceName(item)}在线`, `${deviceName(item)} online`)}
            />
          ))}
          <p>
            {t(
              '手机离线确认会等待恢复。内容更新或确认过期时，仍需重新审阅。',
              'Offline phone approval waits for reconnection. Changed or expired drafts still need a fresh review.',
            )}
          </p>
          <Button
            size="sm"
            color="secondary"
            variant="outline"
            disabled={!state.review || state.status === 'cancelled' || state.status === 'complete'}
            onClick={() => dispatch({ type: 'approve' })}
          >
            {t('尝试现有确认', 'Try the existing approval')}
          </Button>
          <Button
            size="sm"
            color="secondary"
            variant="ghost"
            disabled={!state.lastSent}
            onClick={() => dispatch({ type: 'replay' })}
          >
            {t('重复发送同一确认', 'Replay the same approval')}
          </Button>
          <Button
            size="sm"
            color="secondary"
            variant="ghost"
            disabled={!state.review}
            onClick={() => dispatch({ type: 'advance' })}
          >
            {t('让确认超过有效期', 'Let approval expire')}
          </Button>
        </section>
        <section>
          <h3>{t('停下声音，或停下这件事', 'Stop the voice or stop the task')}</h3>
          <p>
            {t(
              '停止播报保留任务；打断后可以补充要求；取消才停止这轮演示。',
              'Stopping narration keeps the task. Interruption lets you clarify. Cancelling stops this walkthrough.',
            )}
          </p>
          <Button
            size="sm"
            color="secondary"
            variant="outline"
            disabled={!state.speaking}
            onClick={() => dispatch({ type: 'stopSpeaking' })}
          >
            {t('停止播报', 'Stop narration')}
          </Button>
          <Button
            size="sm"
            color="secondary"
            variant="ghost"
            disabled={
              finished || !state.capabilities.audio || state.speaking || state.status === 'idle'
            }
            onClick={() => dispatch({ type: 'speak' })}
          >
            {t('模拟播报', 'Simulate narration')}
          </Button>
          <Button
            size="sm"
            color="secondary"
            variant="ghost"
            disabled={finished || state.status === 'idle'}
            onClick={() => {
              dispatch({ type: 'interrupt' });
              onSetDevice('glasses');
            }}
          >
            {t('打断并补充', 'Interrupt and clarify')}
          </Button>
          <Button
            size="sm"
            color="secondary"
            variant="outline"
            disabled={finished || state.status === 'idle'}
            onClick={() => dispatch({ type: 'cancel' })}
          >
            {t('取消这轮任务', 'Cancel this task')}
          </Button>
        </section>
      </div>
      {state.notice && (
        <p className="device-advanced-notice" role="status">
          {eventText(state.notice)}
        </p>
      )}
      <details className="device-story-record">
        <summary>{t('查看同一任务的接续记录', 'Inspect the shared task record')}</summary>
        <dl>
          <div>
            <dt>{t('任务', 'Task')}</dt>
            <dd>{state.taskId}</dd>
          </div>
          <div>
            <dt>{t('状态', 'Status')}</dt>
            <dd>{statusName(state.status)}</dd>
          </div>
          <div>
            <dt>{t('当前修订', 'Revision')}</dt>
            <dd>{state.revision}</dd>
          </div>
          <div>
            <dt>{t('模拟写入次数', 'Simulated writes')}</dt>
            <dd>{state.writes.length}</dd>
          </div>
          <div>
            <dt>{t('模拟时间', 'Simulated time')}</dt>
            <dd>{state.clock}</dd>
          </div>
        </dl>
        <ol>
          {state.events.map(item => (
            <li key={item.id}>
              <span>
                {deviceName(item.device)} / r{item.revision}
              </span>
              <p>{eventText(item.code)}</p>
            </li>
          ))}
        </ol>
      </details>
    </details>
  );
}
