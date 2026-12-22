import type { WorkflowSelection } from './agents/workflowModel';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { LoadingIndicator } from '@openai/apps-sdk-ui/components/Indicator';
import {
  Desktop,
  Document,
  CloseBold,
  ArrowRight,
  Stop,
  Code,
  CheckCircle,
  Clock,
  ChevronRight,
  ChevronLeft,
  User,
} from '@openai/apps-sdk-ui/components/Icon';
import type { Bootstrap, Task, TaskEvent } from '../shared/contracts';
import { TaskEventDetails } from './design-system/TaskActivity';
import { activityEventType, visibleTaskEvents } from './design-system/taskActivityEvents';
import { buildTaskActivityModel } from './design-system/taskActivityModel';
import {
  activityActionStatusLabel,
  activityElapsedLabel,
  activityEventLabel,
  activityStatusLabel,
} from './design-system/taskActivityPresentation';
import { taskConversationTurns } from './taskConversation';
import { ArtifactCard } from './design-system/ArtifactCard';
import { ScreenContextPanel } from './ScreenContextPanel';
import { t, getLocale } from './i18n';
import './task-workbench.css';

const TeamRunGraph = lazy(() =>
  import('./agents/TeamRunGraph').then(m => ({ default: m.TeamRunGraph })),
);

export type WorkbenchTab = 'files' | 'activity' | 'computer' | 'workflow';
function currentActivityTask(task: Task): Task {
  const turn = taskConversationTurns(task).at(-1);
  return turn
    ? { ...task, events: turn.events, messages: turn.messages, status: turn.status }
    : task;
}
function useTaskClock(task: Task) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (
      !['running', 'awaiting_approval'].includes(task.status) ||
      (task.remoteExecution &&
        (task.remoteExecution.observation.status !== 'connected' ||
          task.remoteExecution.dispatch !== 'submitted'))
    )
      return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [
    task.id,
    task.status,
    task.remoteExecution?.observation.status,
    task.remoteExecution?.dispatch,
  ]);
  return now;
}
export function TaskProgress({
  task,
  fileCount,
  onOpen,
  onEvent,
}: {
  task: Task;
  fileCount: number;
  onOpen: (tab: WorkbenchTab) => void;
  onEvent: (event: TaskEvent) => void;
}) {
  const currentTask = currentActivityTask(task),
    now = useTaskClock(currentTask);
  const model = buildTaskActivityModel(currentTask, now),
    plan = model.plan?.steps || [];
  const copy = activityStatusLabel(model),
    label = t(copy.zh, copy.en),
    elapsed = activityElapsedLabel(model.elapsed);
  const active =
    model.status === 'running' &&
    !model.stopping &&
    !model.remote?.unconfirmed &&
    model.review?.status !== 'running';
  const currentAction = model.activeActions.find(action => action.status === 'running');
  const event =
    currentAction && currentTask.events.find(event => event.id === currentAction.eventIds.at(-1));
  const Icon =
    model.status === 'completed'
      ? CheckCircle
      : model.status === 'failed'
        ? CloseBold
        : model.status === 'cancelled' ||
            model.status === 'interrupted' ||
            (model.stopping && !model.remote?.unconfirmed)
          ? Stop
          : model.status === 'needs_input'
            ? User
            : Clock;
  const reviewingBlockedCall =
    !!model.review &&
    ['rejected', 'failed', 'cancelled'].includes(model.review.status) &&
    !model.activeActions.length;
  return (
    <div className="task-progress-dock" data-status={model.status}>
      <button
        className="task-progress-main"
        onClick={() => (active && event ? onEvent(event) : onOpen('activity'))}
        aria-label={t(`查看进展：${label}`, `View progress: ${label}`)}
      >
        <span
          className={
            active && !reviewingBlockedCall
              ? 'task-progress-symbol is-running'
              : 'task-progress-symbol'
          }
        >
          {active && !reviewingBlockedCall ? (
            <LoadingIndicator size={16} strokeWidth={1.5} aria-hidden />
          ) : (
            <Icon />
          )}
        </span>
        <span className="task-progress-copy" aria-live="polite">
          {label}
        </span>
        <span className="task-progress-meta">
          {plan.length > 0 && (
            <small title={t('已完成的步骤', 'Completed steps')}>
              {plan.filter(step => step.status === 'completed').length}/{plan.length}
            </small>
          )}
          {elapsed && (
            <small
              title={t(
                '本轮经过时间，包含等待批准',
                'Elapsed time for this turn, including approval waits',
              )}
            >
              {t(elapsed.zh, elapsed.en)}
            </small>
          )}
        </span>
        <ChevronRight />
      </button>
      <div className="task-progress-resources">
        {fileCount > 0 && (
          <Button color="secondary" variant="ghost" size="sm" onClick={() => onOpen('files')}>
            <Document />
            {t(`${fileCount} 个文件`, `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`)}
          </Button>
        )}
        <Button
          color="secondary"
          variant="ghost"
          uniform
          size="sm"
          aria-label={t('查看执行电脑', 'Open execution computer')}
          onClick={() => onOpen('computer')}
        >
          <Desktop />
        </Button>
      </div>
    </div>
  );
}

export function TaskWorkbench({
  data,
  task,
  tab,
  eventId,
  workflowSelection,
  onWorkflowSelection,
  onEvent,
  onTab,
  onArtifact,
  onRefresh,
  onClose,
}: {
  onClose?: () => void;
  data: Bootstrap;
  task: Task;
  tab: WorkbenchTab;
  eventId?: string;
  workflowSelection?: WorkflowSelection;
  onWorkflowSelection?: (selection: WorkflowSelection) => void;
  onEvent: (event: TaskEvent) => void;
  onTab: (tab: WorkbenchTab) => void;
  onArtifact: (id: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const currentTask = currentActivityTask(task),
    now = useTaskClock(currentTask);
  const activity = buildTaskActivityModel(currentTask, now),
    history = buildTaskActivityModel(task, now);
  const artifacts = data.artifacts.filter(
    item => item.taskId === task.id && item.classification !== 'reply_snapshot',
  );
  const project = data.projects.find(item => item.id === task.projectId);
  const events = visibleTaskEvents(task.events).filter(
    event =>
      !['context', 'evidence', 'runtime.reasoning_summary'].includes(activityEventType(event.type)),
  );
  const selected = events.find(event => event.id === eventId) || events.at(-1);
  const plan = activity.plan?.steps || [];
  const status = activityStatusLabel(activity),
    elapsed = activityElapsedLabel(activity.elapsed);
  const selectedAction = history.actions.find(action =>
    action.eventIds.includes(selected?.id || ''),
  );
  const operationStatus = activityActionStatusLabel(selectedAction?.status || 'unknown');
  const selectedLabel = selected && activityEventLabel(selected);
  const workflowOperations = tab === 'activity' && !!task.teamRuns?.length;
  const titles = {
    workflow: t('工作流详情', 'Workflow details'),
    files: t('任务文件', 'Task files'),
    activity: workflowOperations
      ? t('操作记录', 'Operations')
      : selectedLabel
        ? t(selectedLabel.zh, selectedLabel.en)
        : t('任务进展', 'Task progress'),
    computer: t('执行电脑', 'Execution computer'),
  };
  const Icon = tab === 'files' ? Document : tab === 'computer' ? Desktop : Code;
  if (tab === 'workflow')
    return (
      <Suspense fallback={null}>
        <TeamRunGraph
          onClose={onClose}
          initialSelection={workflowSelection}
          onSelectionChange={onWorkflowSelection}
          task={task}
          agents={data.agents}
          data={data}
          onRefresh={onRefresh}
          onArtifact={onArtifact}
          onActivity={() => onTab('activity')}
          onEvent={onEvent}
        />
      </Suspense>
    );
  return (
    <section className="task-workbench" aria-label={titles[tab]}>
      <header className={`workbench-header${workflowOperations ? ' workbench-header-nested' : ''}`}>
        {workflowOperations ? (
          <Button
            className="workbench-back"
            color="secondary"
            variant="ghost"
            size="sm"
            uniform
            aria-label={t('返回工作流', 'Back to workflow')}
            onClick={() => onTab('workflow')}
          >
            <ChevronLeft />
          </Button>
        ) : (
          <Icon />
        )}
        <h2 title={titles[tab]}>{titles[tab]}</h2>
      </header>
      <div className="workbench-body">
        {tab === 'files' && (
          <>
            {artifacts.length ? (
              <div className="workbench-files">
                {artifacts.map(artifact => (
                  <ArtifactCard
                    key={artifact.id}
                    artifact={artifact}
                    onOpen={() => onArtifact(artifact.id)}
                  />
                ))}
              </div>
            ) : (
              <div className="workbench-empty">
                <Document />
                <h3>{t('还没有生成文件', 'No files yet')}</h3>
                <p>
                  {t('任务生成的文件会保存在这里。', 'Files created by this task appear here.')}
                </p>
              </div>
            )}
          </>
        )}
        {tab === 'activity' && (
          <>
            <div className="workbench-current-state" data-status={activity.status}>
              <span>{t('当前状态', 'Current status')}</span>
              <strong>{t(status.zh, status.en)}</strong>
              {elapsed && (
                <small
                  title={t(
                    '本轮经过时间，包含等待批准',
                    'Elapsed time for this turn, including approval waits',
                  )}
                >
                  {t(elapsed.zh, elapsed.en)}
                </small>
              )}
            </div>
            {!task.teamRuns?.length && plan.length > 0 && (
              <ol className="workbench-plan">
                {plan.map((step, index) => {
                  const running =
                    activity.status === 'running' &&
                    !activity.stopping &&
                    !activity.remote?.unconfirmed &&
                    activity.review?.status !== 'running' &&
                    step.status === 'running';
                  return (
                    <li
                      key={index}
                      data-status={
                        step.status === 'completed'
                          ? 'completed'
                          : running
                            ? 'in_progress'
                            : 'pending'
                      }
                    >
                      {step.status === 'completed' ? (
                        <CheckCircle />
                      ) : running ? (
                        <Clock />
                      ) : (
                        <span className="plan-dot" />
                      )}
                      <span>{step.text}</span>
                    </li>
                  );
                })}
              </ol>
            )}
            {selected ? (
              <>
                {workflowOperations && selectedLabel && (
                  <h3 className="workbench-operation-title">
                    {t(selectedLabel.zh, selectedLabel.en)}
                  </h3>
                )}
                <div className="workbench-event-meta" data-status={selectedAction?.status}>
                  <span>{t(operationStatus.zh, operationStatus.en)}</span>
                  <time>
                    {new Date(selected.createdAt).toLocaleTimeString(getLocale(), {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <div className="workbench-operation">
                  <TaskEventDetails event={selected} />
                </div>
                {artifacts
                  .filter(file => file.origin?.eventIds?.includes(selected.id))
                  .map(file => (
                    <ArtifactCard
                      key={file.id}
                      artifact={file}
                      onOpen={() => onArtifact(file.id)}
                    />
                  ))}
              </>
            ) : (
              <p className="workbench-note">
                {t('这轮还没有操作记录。', 'No operations have been recorded for this turn.')}
              </p>
            )}
            {events.length > 1 && (
              <details className="workbench-history">
                <summary>
                  {t('其他操作', 'Other operations')}
                  <span>{events.length}</span>
                </summary>
                <ol>
                  {[...events].reverse().map(event => {
                    const label = activityEventLabel(event);
                    return (
                      <li key={event.id}>
                        <button
                          aria-current={selected?.id === event.id ? 'step' : undefined}
                          onClick={() => onEvent(event)}
                        >
                          <span>{t(label.zh, label.en)}</span>
                          <time>
                            {new Date(event.createdAt).toLocaleTimeString(getLocale(), {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </time>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </details>
            )}
          </>
        )}
        {tab === 'computer' && (
          <>
            <div className="workbench-computer">
              <Desktop />
              <div>
                <strong>{data.computer.name}</strong>
                <span className="workbench-computer-state">
                  <span>{t('本机执行', 'Local execution')}</span>
                  <span>
                    {data.computer.status === 'online' ? t('在线', 'Online') : t('离线', 'Offline')}
                  </span>
                </span>
              </div>
            </div>
            {project && (
              <a className="workbench-project" href={`#projects/${project.id}`}>
                {project.name}
                <ArrowRight />
              </a>
            )}
            <ScreenContextPanel key={task.id} task={task} onRefresh={onRefresh} />
            <Button color="secondary" variant="ghost" size="sm" onClick={() => onTab('activity')}>
              <Code />
              {t('查看本次操作记录', 'View task operations')}
            </Button>
            <details className="workbench-details">
              <summary>{t('执行位置', 'Execution location')}</summary>
              <dl>
                <dt>{t('工作目录', 'Workspace')}</dt>
                <dd>{project?.path || data.computer.workspace}</dd>
                <dt>{t('执行环境', 'Runtime')}</dt>
                <dd>
                  {task.mode === 'demo'
                    ? t('示例记录', 'Example record')
                    : data.computer.codexAvailable
                      ? 'Codex app-server'
                      : t('尚未配置', 'Not configured')}
                </dd>
              </dl>
            </details>
          </>
        )}
      </div>
    </section>
  );
}
