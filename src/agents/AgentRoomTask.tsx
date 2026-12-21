import type { Bootstrap, Task, TaskEvent } from '../../shared/contracts';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { t } from '../i18n';
import { TaskActivity } from '../design-system/TaskActivity';
import { TaskApproval } from '../design-system/TaskApproval';
import { roomAttention } from './conversationModel';
import { showRoomTaskSummary, showRoomTaskProgress } from './roomTaskPresentation';

export type RoomTaskProps = {
  task: Task;
  data: Bootstrap;
  busy: boolean;
  onEvent: (event: TaskEvent) => void;
  onDecision: (approvalId: string, decision: 'approve' | 'reject') => void;
  onRun: () => void;
};

export function RoomTask({ task, data, busy, onEvent, onDecision, onRun }: RoomTaskProps) {
  if (task.forkedFrom && task.mode === 'demo')
    return (
      <p className="message-revision-note" role="status">
        {t(
          '修改版本已保存。示例可查看与继续编辑，不会执行任务。',
          'Revision saved. You can review and edit this example; it will not run.',
        )}
      </p>
    );
  if (!showRoomTaskSummary(task, data.artifacts)) return null;
  const pendingApprovals = task.approvals.filter(approval => approval.status === 'pending');
  const attention = roomAttention(task);
  const actionable =
    (!!attention && (attention !== 'input' || !!task.error)) || pendingApprovals.length > 0;
  if (!actionable && (!showRoomTaskProgress(task, data.artifacts) || task.teamRuns?.length))
    return null;
  return (
    <>
      {actionable && (
        <section className="ag-room-task" aria-label={t('会话中的任务', 'Task in this chat')}>
          {attention && (
            <div
              className="conversation-attention"
              data-state={attention}
              role={attention === 'failed' ? 'alert' : 'status'}
            >
              <strong>
                {attention === 'input'
                  ? t('需要你补充信息', 'Your input is needed')
                  : attention === 'failed'
                    ? t('这次执行未完成', 'This run could not finish')
                    : attention === 'stopped'
                      ? t('任务已停止', 'Task stopped')
                      : t('任务尚未开始', 'Task has not started')}
              </strong>
              {task.error && <p>{task.error}</p>}
              {attention === 'input' && (
                <p>{t('在下方回复后，继续当前任务。', 'Reply below to continue this task.')}</p>
              )}
              {attention === 'failed' && !!task.teamRuns?.length && (
                <p>
                  {t(
                    '可在下方补充要求，重新规划。已有文件会保留在本轮记录中。',
                    'Add instructions below to plan again. Existing files remain in this run’s records.',
                  )}
                </p>
              )}
              {attention === 'stopped' && (
                <p>{t('已有的回复和文件已保留。', 'Existing replies and files have been kept.')}</p>
              )}
              {!!task.teamRuns?.length && ['failed', 'stopped'].includes(attention) && (
                <Button
                  color="secondary"
                  variant="outline"
                  size="sm"
                  onClick={() => onEvent(task.events.at(-1)!)}
                >
                  {attention === 'failed'
                    ? t('查看失败记录', 'View failure details')
                    : t('查看流程并续跑', 'View workflow and resume')}
                </Button>
              )}
            </div>
          )}
          {pendingApprovals.map(approval => (
            <TaskApproval
              key={approval.id}
              approval={approval}
              busy={busy}
              onDecision={decision => onDecision(approval.id, decision)}
            />
          ))}
          {!task.teamRuns?.length &&
            ['queued', 'interrupted', 'failed', 'cancelled'].includes(task.status) && (
              <Button color="secondary" variant="outline" size="sm" disabled={busy} onClick={onRun}>
                {task.status === 'queued'
                  ? t('开始这项任务', 'Start task')
                  : task.status === 'failed'
                    ? t('重试这项任务', 'Retry task')
                    : t('继续这项任务', 'Continue task')}
              </Button>
            )}
        </section>
      )}
      {task.status === 'running' &&
        !attention &&
        !pendingApprovals.length &&
        !task.teamRuns?.length && (
          <TaskActivity task={task} agents={data.agents} onEvent={onEvent} />
        )}
    </>
  );
}
