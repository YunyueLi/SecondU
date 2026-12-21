import { Fragment, type ReactNode } from 'react';
import type { Artifact, Bootstrap, Project, Task, TaskEvent } from '../shared/contracts';
import type { WorkflowSelection } from './agents/workflowModel';
import { WorkflowCard } from './agents/WorkflowCard';
import { CapabilityDraftResult } from './agents/CapabilityAuthoring';
import { HomeSuggestions } from './home/HomeSuggestions';
import { MessageAttachments } from './composer/attachments';
import { MessageRevision, RevisionNavigation } from './composer/MessageRevision';
import { WelcomeLettering } from './WelcomeLettering';
import { TaskActivity } from './design-system/TaskActivity';
import { TaskApproval } from './design-system/TaskApproval';
import { ArtifactCard } from './design-system/ArtifactCard';
import { FeedbackAction } from './cognition/TaskFeedback';
import { TaskResources, TaskChatActions } from './TaskResourceMenu';
import { type WorkbenchTab } from './TaskWorkbench';
import { RichText } from './components';
import { taskConversationTurns } from './taskConversation';
import { t } from './i18n';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink, CopyButton } from '@openai/apps-sdk-ui/components/Button';
import {
  Agent,
  ArrowRight,
  ChevronRight,
  Folder,
  Warning,
} from '@openai/apps-sdk-ui/components/Icon';

const getStatusDescription = (): Partial<Record<Task['status'], string>> => ({
  queued: t('任务已保存，等待开始。', 'Saved and ready to start.'),
  needs_input: t(
    '补充下面的信息后，可以继续这项工作。',
    'Add the requested information to continue.',
  ),
  interrupted: t(
    '上一次执行已中断。已保存的对话和成果仍在。',
    'The last run was interrupted. Your saved messages and files are still available.',
  ),
  cancelled: t(
    '任务已停止。你可以补充新要求后继续。',
    'Stopped. Add instructions whenever you want to continue.',
  ),
});

export function AssistantHeader({
  data,
  task,
  mobile,
  navigation,
  headerActions,
  onRefresh,
  onOpenArtifact,
  onOpenWorkbench,
}: {
  data: Bootstrap;
  task?: Task;
  mobile: boolean;
  navigation?: ReactNode;
  headerActions?: ReactNode;
  onRefresh: () => Promise<void>;
  onOpenArtifact: (id?: string) => void;
  onOpenWorkbench: (tab: WorkbenchTab, selection?: WorkflowSelection) => void;
}) {
  return (
    <header className="conversation-header">
      {navigation}
      <h1 title={task?.title}>{task?.title || 'SecondU'}</h1>
      {(!mobile || !task) && headerActions}
      {task && (
        <div className="conversation-header-actions">
          <TaskChatActions
            presentation={mobile ? 'sheet' : 'menu'}
            task={task}
            onRefresh={onRefresh}
            resources={
              mobile
                ? dismiss => (
                    <TaskResources
                      presentation="inline"
                      data={data}
                      tasks={[task]}
                      projectId={task.projectId}
                      agentIds={task.agentIds}
                      onOpen={(_task, tab, id) => {
                        dismiss();
                        if (id) onOpenArtifact(id);
                        else onOpenWorkbench(tab);
                      }}
                    />
                  )
                : undefined
            }
          />
          {!mobile && (
            <TaskResources
              data={data}
              tasks={[task]}
              projectId={task.projectId}
              agentIds={task.agentIds}
              onOpen={(_task, tab, id) => (id ? onOpenArtifact(id) : onOpenWorkbench(tab))}
            />
          )}
        </div>
      )}
    </header>
  );
}

export function AssistantWelcome({
  data,
  mobile,
  busy,
  composer,
  onDraftSuggestion,
}: {
  data: Bootstrap;
  mobile: boolean;
  busy: boolean;
  composer: ReactNode;
  onDraftSuggestion: (suggestion: string, projectId?: string) => void;
}) {
  return (
    <section className="assistant-welcome">
      <div className="welcome-start">
        <div className="welcome-artwork">
          <WelcomeLettering />
        </div>
        <div className="welcome-intro">
          <h1>{t('今天想做些什么？', 'What shall we work on?')}</h1>
        </div>
        {!mobile && composer}
        <HomeSuggestions data={data} disabled={busy} onDraft={onDraftSuggestion} />
      </div>
    </section>
  );
}

export function AssistantTaskThread({
  data,
  task,
  project,
  taskArtifacts,
  mobile,
  busy,
  example,
  exampleRevision,
  financeReport,
  configurationMissing,
  onRefresh,
  onOpenEvent,
  onOpenArtifact,
  onOpenWorkbench,
  onAction,
  onReviseReply,
  endSlot,
}: {
  data: Bootstrap;
  task: Task;
  project?: Project;
  taskArtifacts: Artifact[];
  mobile: boolean;
  busy: boolean;
  example: boolean;
  exampleRevision: boolean;
  financeReport: boolean;
  configurationMissing: boolean;
  onRefresh: () => Promise<void>;
  onOpenEvent: (event: TaskEvent) => void;
  onOpenArtifact: (id?: string) => void;
  onOpenWorkbench: (tab: WorkbenchTab, selection?: WorkflowSelection) => void;
  onAction: (path: string, body?: unknown) => Promise<void>;
  onReviseReply: (messageContent: string) => void;
  endSlot?: ReactNode;
}) {
  const statusDescription = getStatusDescription();
  const turns = taskConversationTurns(task, data.facts);
  const continueTaskAction =
    (task.status === 'queued' || task.status === 'interrupted' || task.status === 'failed') &&
    !configurationMissing &&
    !example &&
    !financeReport ? (
      <Button
        color="secondary"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => void onAction('run')}
      >
        {t('继续任务', 'Continue task')}
        <ArrowRight />
      </Button>
    ) : null;

  return (
    <div className="task-thread">
      <RevisionNavigation task={task} tasks={data.tasks} rooms={data.agentRooms} />
      {project && (
        <nav className="task-project-navigation" aria-label={t('关联项目', 'Linked project')}>
          <ButtonLink
            as="a"
            color="secondary"
            variant="ghost"
            size="sm"
            gutterSize="3xs"
            opticallyAlign="start"
            pill={false}
            className="task-project-reference"
            href={`#projects/${project.id}`}
            title={project.name}
          >
            <Folder />
            <span>{project.name}</span>
            <ChevronRight />
          </ButtonLink>
        </nav>
      )}
      {example && !mobile && <span className="demo-thread-note">{t('示例', 'Example')}</span>}
      {task.interaction === 'task' && task.agentIds.length > 1 && (
        <div className="task-agents">
          <Agent />
          {task.agentIds
            .map(
              id =>
                data.agents.find(agent => agent.id === id)?.name ||
                t('未命名角色', 'Unnamed agent'),
            )
            .join(t('、', ', '))}{' '}
          {t('参与此任务', 'on this task')}
        </div>
      )}
      <div className="messages">
        {turns.map(turn => {
          const replies = turn.messages.filter(message => message.role === 'assistant');
          const firstReply = replies[0]?.id;
          const turnTask = { ...task, events: turn.events, status: turn.status };
          return (
            <Fragment key={turn.id}>
              {turn.messages.map(message => {
                const applicationNotice =
                  message.origin?.kind === 'proactive' &&
                  message.origin.generator === 'application';
                const author =
                  message.agentId && message.agentId !== 'hither'
                    ? data.agents.find(agent => agent.id === message.agentId)
                    : undefined;
                return (
                  <div className={`message message-${message.role}`} key={message.id}>
                    {message.id === firstReply && !applicationNotice && (
                      <TaskActivity task={turnTask} agents={data.agents} onEvent={onOpenEvent} />
                    )}
                    {applicationNotice ? (
                      <div className="message-author">
                        {t('SecondU 应用提示', 'SecondU notification')}
                      </div>
                    ) : (
                      author && <div className="message-author">{author.name}</div>
                    )}
                    {message.role === 'user' && !financeReport ? (
                      <MessageRevision
                        key={`${task.id}:${message.id}`}
                        task={task}
                        messageId={message.id}
                        content={message.content}
                        busy={busy}
                        example={example}
                        onRefresh={onRefresh}
                      >
                        {({ editor, editAction }) => (
                          <>
                            {editor || (
                              <div className="message-user-bubble">
                                <MessageAttachments
                                  attachments={(data.attachments || []).filter(item =>
                                    message.attachmentIds?.includes(item.id),
                                  )}
                                />
                                <RichText className="message-content">{message.content}</RichText>
                              </div>
                            )}
                            {editAction && (
                              <div
                                className="message-actions message-user-actions"
                                aria-label={t('消息操作', 'Message actions')}
                              >
                                {editAction}
                              </div>
                            )}
                          </>
                        )}
                      </MessageRevision>
                    ) : (
                      <>
                        <MessageAttachments
                          attachments={(data.attachments || []).filter(item =>
                            message.attachmentIds?.includes(item.id),
                          )}
                        />
                        {message.content && (
                          <RichText className="message-content">{message.content}</RichText>
                        )}
                      </>
                    )}
                    {message.role === 'assistant' && (
                      <div className="message-footer">
                        <div
                          className="message-actions"
                          aria-label={
                            applicationNotice
                              ? t('提示操作', 'Notification actions')
                              : t('答复操作', 'Reply actions')
                          }
                        >
                          {message.content && (
                            <CopyButton
                              copyValue={message.content}
                              color="secondary"
                              variant="ghost"
                              uniform
                              size="sm"
                              aria-label={
                                applicationNotice
                                  ? t('复制提示', 'Copy notification')
                                  : t('复制答复', 'Copy reply')
                              }
                              title={
                                applicationNotice
                                  ? t('复制提示', 'Copy notification')
                                  : t('复制答复', 'Copy reply')
                              }
                            />
                          )}
                          {!example && !applicationNotice && !financeReport && (
                            <FeedbackAction
                              task={task}
                              messageId={message.id}
                              artifacts={taskArtifacts}
                              onRefresh={onRefresh}
                              onRevise={() => onReviseReply(message.content)}
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {!replies.length && (
                <div className="message message-assistant message-pending">
                  {!exampleRevision && (
                    <TaskActivity task={turnTask} agents={data.agents} onEvent={onOpenEvent} />
                  )}
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
      <WorkflowCard
        task={task}
        data={data}
        onOpen={selection => onOpenWorkbench('workflow', selection)}
        onRefresh={onRefresh}
      />
      {task.approvals.map(approval => (
        <TaskApproval
          key={approval.id}
          approval={approval}
          busy={busy || example}
          onDecision={decision => {
            void onAction('approval', { approvalId: approval.id, decision });
          }}
        />
      ))}
      {task.error && (
        <Alert
          key={`${task.id}:${task.error}`}
          color="danger"
          variant="outline"
          className="assistant-task-failure"
          indicator={<Warning className="assistant-task-failure-icon" aria-hidden="true" />}
          title={t('这一步没有完成', 'This step did not finish')}
          description={
            <details className="assistant-task-error-details">
              <summary>
                {t('查看错误详情', 'View error details')}
                <ChevronRight />
              </summary>
              <pre>{task.error}</pre>
            </details>
          }
          actions={continueTaskAction}
          actionsPlacement="end"
          actionsClassName="assistant-task-failure-actions"
        />
      )}
      {exampleRevision ? (
        <p className="task-state-note" role="status">
          {t(
            '修改版本已保存。示例可查看与继续编辑，不会执行任务。',
            'Revision saved. You can review and edit this example; it will not run.',
          )}
        </p>
      ) : (
        statusDescription[task.status] && (
          <p className="task-state-note">{statusDescription[task.status]}</p>
        )
      )}
      {!task.error && continueTaskAction}
      {task.capabilityAuthoring && <CapabilityDraftResult task={task} onRefresh={onRefresh} />}
      {taskArtifacts.length > 0 && (
        <div className="task-artifacts">
          <h3>{t('生成的文件', 'Created files')}</h3>
          {taskArtifacts.map(item => (
            <ArtifactCard key={item.id} artifact={item} onOpen={() => onOpenArtifact(item.id)} />
          ))}
        </div>
      )}
      {endSlot}
    </div>
  );
}
