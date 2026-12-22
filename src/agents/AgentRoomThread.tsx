import type { RefObject } from 'react';
import type { AgentProfile, AgentRoom, Bootstrap, Task, TaskEvent } from '../../shared/contracts';
import { Button, CopyButton } from '@openai/apps-sdk-ui/components/Button';
import { Chat, ChevronDown } from '@openai/apps-sdk-ui/components/Icon';
import { RichText } from '../components';
import { t } from '../i18n';
import { write } from '../api';
import { MessageAttachments } from '../composer/attachments';
import { MessageRevision, RevisionNavigation } from '../composer/MessageRevision';
import { FeedbackAction } from '../cognition/TaskFeedback';
import { TaskApproval } from '../design-system/TaskApproval';
import { ArtifactCard } from '../design-system/ArtifactCard';
import { type WorkbenchTab } from '../TaskWorkbench';
import { AgentAvatar, AgentGroupAvatar } from './AgentIdentity';
import { CollaborationDeliverables } from './Collaboration';
import { collaborationAnchor, collaborationReply } from './collaborationModel';
import { continuesMessage, type conversationMessages } from './conversationModel';
import { MessageReactions } from './MessageReactions';
import { ReplyReference } from './RoomMentions';
import type { RoomWorkbenchSelection } from './RoomWorkbenchPanel';
import { WorkflowCard } from './WorkflowCard';
import { workflowLaunchText, workflowReplyText } from './workflowMessage';
import type { WorkflowSelection } from './workflowModel';
import { SavedWorkflowLauncher } from './WorkflowProgram';
import { clockTime, dayLabel, type MessageTarget } from './agentRoomStorage';
import { RoomTask } from './AgentRoomTask';

function ReplyIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 5-6 6 6 6M3 11h10a7 7 0 0 1 7 7v1" />
    </svg>
  );
}

export type AgentRoomThreadProps = {
  viewport: RefObject<HTMLDivElement | null>;
  composer: RefObject<HTMLTextAreaElement | null>;
  data: Bootstrap;
  room: AgentRoom;
  members: AgentProfile[];
  displayMessages: ReturnType<typeof conversationMessages>;
  task?: Task;
  lastTask?: Task;
  busy: boolean;
  pending: boolean;
  working: boolean;
  waitingApproval: boolean;
  example: boolean;
  draft: string;
  revealedMessageId?: string;
  targetingLocked: boolean;
  messageTarget: MessageTarget;
  newMessages: boolean;
  onScroll: () => void;
  onScrollToLatest: () => void;
  messageAuthor: (message: AgentRoom['messages'][number]) => string;
  onRevealMessage: (id: string) => void;
  onSelectIdentityId: (id: string) => void;
  onSetMessageTarget: (next: MessageTarget) => void;
  onEditDraft: (value: string) => void;
  onSelectRoom: (id: string) => void;
  onOpenTask: (id: string) => void;
  onSetActionError: (error: { roomId?: string; message: string }) => void;
  onChangeWorkbench: (next: RoomWorkbenchSelection | undefined) => void;
  onOpenWorkbench: (
    target: Task,
    tab?: WorkbenchTab,
    event?: TaskEvent,
    workflowSelection?: WorkflowSelection,
  ) => void;
  onAct: (operation: () => Promise<unknown>, roomId?: string) => Promise<boolean | undefined>;
  onRefresh: () => Promise<void>;
};

export function AgentRoomThread({
  viewport,
  composer,
  data,
  room,
  members,
  displayMessages,
  task,
  lastTask,
  busy,
  pending,
  working,
  waitingApproval,
  example,
  draft,
  revealedMessageId,
  targetingLocked,
  messageTarget,
  newMessages,
  onScroll,
  onScrollToLatest,
  messageAuthor,
  onRevealMessage,
  onSelectIdentityId,
  onSetMessageTarget,
  onEditDraft,
  onSelectRoom,
  onOpenTask,
  onSetActionError,
  onChangeWorkbench,
  onOpenWorkbench,
  onAct,
  onRefresh,
}: AgentRoomThreadProps) {
  return (
    <>
      <div className="ag-message-scroll" ref={viewport} onScroll={onScroll}>
        <div className="ag-message-column">
          <RevisionNavigation room={room} tasks={data.tasks} rooms={data.agentRooms} />
          {!room.messages.length && !room.team?.program && (
            <div className="ag-start-conversation">
              {room.kind === 'group' ? (
                <AgentGroupAvatar agents={members} size={62} />
              ) : (
                members[0] && <AgentAvatar agent={members[0]} size={72} />
              )}
              <h2>
                {room.kind === 'group'
                  ? t('把事情交给合适的伙伴', 'Bring in the right people')
                  : t(
                      `和${members[0]?.name || '助理'}聊聊`,
                      `Chat with ${members[0]?.name || 'an agent'}`,
                    )}
              </h2>
              <p>
                {room.kind === 'group'
                  ? t(
                      '把共同目标写在这里，各位助理会沿用这段会话的背景。',
                      'Share a goal here. Each agent will use the context in this chat.',
                    )
                  : members[0]?.role ||
                    t(
                      '从你眼下想推进的一件事开始。',
                      'Start with something you want to move forward.',
                    )}
              </p>
            </div>
          )}

          {displayMessages.map((message, index) => {
            const agent = data.agents.find(agent => agent.id === message.agentId);
            const prior = displayMessages[index - 1];
            const newDay = !prior || dayLabel(prior.createdAt) !== dayLabel(message.createdAt);
            const continuation = continuesMessage(
              prior,
              message,
              newDay ||
                !!data.tasks
                  .find(item => item.id === prior?.taskId)
                  ?.teamRuns?.some(
                    run =>
                      collaborationAnchor(run, room.messages, prior.taskId!) === prior.id ||
                      collaborationReply(run, room.messages, prior.taskId!) === prior.id,
                  ),
            );
            const messageTask = data.tasks.find(item => item.id === message.taskId);
            const anchoredRuns =
              messageTask?.teamRuns?.filter(
                run => collaborationAnchor(run, room.messages, messageTask.id) === message.id,
              ) ?? [];
            const deliveredRuns =
              messageTask?.teamRuns?.filter(
                run => collaborationReply(run, room.messages, messageTask.id) === message.id,
              ) ?? [];
            const files =
              !message.progress &&
              message.taskId &&
              !messageTask?.teamRuns?.length &&
              !displayMessages.slice(index + 1).some(item => item.taskId === message.taskId)
                ? data.artifacts.filter(
                    item =>
                      item.taskId === message.taskId && item.classification !== 'reply_snapshot',
                  )
                : [];
            const replyButton = (
              <Button
                type="button"
                color="secondary"
                variant="ghost"
                size="sm"
                uniform
                aria-label={t('引用回复', 'Reply to message')}
                disabled={targetingLocked}
                title={
                  targetingLocked
                    ? t(
                        '继续任务沿用原消息，完成后可发新的引用',
                        'Continue the current task; quote a new message after it finishes',
                      )
                    : undefined
                }
                onClick={() => {
                  onSetMessageTarget({
                    ...messageTarget,
                    replyToMessageId: message.id,
                  });
                  requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
                }}
              >
                <ReplyIcon />
              </Button>
            );
            return (
              <div
                key={message.id}
                id={`room-message-${message.id}`}
                tabIndex={-1}
                className={`ag-message-entry${revealedMessageId === message.id ? ' is-revealed' : ''}`}
              >
                {newDay && (
                  <div className="ag-day-separator">
                    <time>{dayLabel(message.createdAt)}</time>
                  </div>
                )}
                {message.role === 'system' ? (
                  <div className="ag-system-message">
                    <RichText>{message.content}</RichText>
                  </div>
                ) : (
                  <article
                    className={`ag-message ag-message-${message.role}${continuation ? ' is-continuation' : ''}`}
                    aria-label={continuation ? messageAuthor(message) : undefined}
                    title={clockTime(message.createdAt)}
                  >
                    {message.role === 'assistant' && !continuation && (
                      <Button
                        color="secondary"
                        variant="ghost"
                        uniform
                        className="ag-message-avatar"
                        aria-label={t(
                          `查看${agent?.name || '助理'}的资料`,
                          `View ${agent?.name || 'agent'} profile`,
                        )}
                        disabled={!agent}
                        onClick={() => agent && onSelectIdentityId(agent.id)}
                      >
                        {agent ? (
                          <AgentAvatar agent={agent} size={24} />
                        ) : (
                          <span className="ag-empty-avatar">
                            <Chat />
                          </span>
                        )}
                      </Button>
                    )}
                    <div className="ag-message-body">
                      {message.role === 'assistant' && !continuation && (
                        <div className="ag-message-author">
                          <strong>{agent?.name || t('助理', 'Agent')}</strong>
                          {message.demo && (
                            <span className="ag-message-demo">
                              {t('示例回复', 'Example response')}
                            </span>
                          )}
                        </div>
                      )}
                      {message.replyToMessageId &&
                        (() => {
                          const quoted = room.messages.find(
                            item => item.id === message.replyToMessageId,
                          );
                          return quoted ? (
                            <ReplyReference
                              message={quoted}
                              author={messageAuthor(quoted)}
                              onOpen={() => onRevealMessage(quoted.id)}
                            />
                          ) : (
                            <small>
                              {t('引用的消息已不可用', 'The referenced message is unavailable')}
                            </small>
                          );
                        })()}
                      {message.role === 'user' ? (
                        <MessageRevision
                          key={`${room.id}:${message.taskId}:${message.taskMessageId}`}
                          task={messageTask}
                          messageId={message.taskMessageId}
                          content={message.content}
                          busy={busy}
                          roomBusy={working || waitingApproval}
                          example={example}
                          onRefresh={onRefresh}
                          onNavigate={result => {
                            if (result.room) {
                              onSelectRoom(result.room.id);
                              if (result.startError)
                                onSetActionError({
                                  roomId: result.room.id,
                                  message: result.startError.message,
                                });
                            } else onOpenTask(result.task.id);
                          }}
                        >
                          {({ editor, editAction }) => (
                            <>
                              <div className="ag-message-bubble">
                                <MessageAttachments
                                  attachments={(data.attachments || []).filter(item =>
                                    message.attachmentIds?.includes(item.id),
                                  )}
                                />
                                {editor ||
                                  (message.content && (
                                    <RichText>
                                      {workflowLaunchText(message.content, messageTask)}
                                    </RichText>
                                  ))}
                              </div>
                              {!editor && (
                                <div className="ag-message-actions">
                                  <MessageReactions
                                    roomId={room.id}
                                    message={message}
                                    onRefresh={onRefresh}
                                  />
                                  {replyButton}
                                  {editAction}
                                </div>
                              )}
                            </>
                          )}
                        </MessageRevision>
                      ) : (
                        <>
                          <div className="ag-message-bubble">
                            <MessageAttachments
                              attachments={(data.attachments || []).filter(item =>
                                message.attachmentIds?.includes(item.id),
                              )}
                            />
                            {message.content && (
                              <RichText>
                                {messageTask?.teamRuns?.length
                                  ? workflowReplyText(
                                      message.content,
                                      data.artifacts.filter(file => file.taskId === message.taskId),
                                    )
                                  : message.content}
                              </RichText>
                            )}
                          </div>
                          {!message.progress && (
                            <div
                              className={`ag-message-followup${files.length ? ' has-files' : ''}`}
                            >
                              {messageTask && files.length > 0 && (
                                <div
                                  className="ag-message-files"
                                  aria-label={t('本次任务文件', 'Files from this task')}
                                >
                                  {files.map(file => (
                                    <ArtifactCard
                                      key={file.id}
                                      artifact={file}
                                      onOpen={() =>
                                        onChangeWorkbench({
                                          roomId: room.id,
                                          taskId: messageTask.id,
                                          tab: 'files',
                                          artifactId: file.id,
                                        })
                                      }
                                    />
                                  ))}
                                </div>
                              )}
                              <div className="ag-message-actions">
                                {message.content && (
                                  <CopyButton
                                    copyValue={message.content}
                                    color="secondary"
                                    variant="ghost"
                                    uniform
                                    size="sm"
                                    aria-label={t('复制答复', 'Copy response')}
                                    title={t('复制', 'Copy')}
                                  />
                                )}
                                <MessageReactions
                                  roomId={room.id}
                                  message={message}
                                  onRefresh={onRefresh}
                                />
                                {replyButton}
                                {message.role === 'assistant' &&
                                  messageTask &&
                                  message.taskMessageId &&
                                  !example && (
                                    <FeedbackAction
                                      task={messageTask}
                                      messageId={message.taskMessageId}
                                      artifacts={data.artifacts.filter(
                                        item => item.taskId === messageTask.id,
                                      )}
                                      onRefresh={onRefresh}
                                    />
                                  )}
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                )}
                {messageTask &&
                  !displayMessages.slice(index + 1).some(item => item.taskId === message.taskId) &&
                  messageTask.approvals
                    .filter(item => item.status !== 'pending')
                    .map(approval => (
                      <TaskApproval key={approval.id} approval={approval} onDecision={() => {}} />
                    ))}
                {messageTask &&
                  anchoredRuns.map(run => (
                    <WorkflowCard
                      key={run.id}
                      task={messageTask}
                      runId={run.id}
                      data={data}
                      onOpen={selection =>
                        onOpenWorkbench(messageTask, 'workflow', undefined, selection)
                      }
                      onRefresh={onRefresh}
                    />
                  ))}
                {messageTask &&
                  deliveredRuns.map(run => (
                    <CollaborationDeliverables
                      key={run.id}
                      run={run}
                      artifacts={data.artifacts}
                      onOpen={id =>
                        onChangeWorkbench({
                          roomId: room.id,
                          taskId: messageTask.id,
                          tab: 'files',
                          artifactId: id,
                        })
                      }
                    />
                  ))}{' '}
                {message.role !== 'assistant' && messageTask && files.length > 0 && (
                  <div
                    className="ag-message-files"
                    aria-label={t('本次任务文件', 'Files from this task')}
                  >
                    {files.map(file => (
                      <ArtifactCard
                        key={file.id}
                        artifact={file}
                        onOpen={() =>
                          onChangeWorkbench({
                            roomId: room.id,
                            taskId: messageTask.id,
                            tab: 'files',
                            artifactId: file.id,
                          })
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {room.team?.program && !pending && (
            <SavedWorkflowLauncher
              key={room.id}
              room={room}
              disabled={busy}
              onStart={() => {
                if (!draft.trim())
                  onEditDraft(
                    t(`请沿用「${room.title}」的流程。`, `Use the saved workflow “${room.title}”.`),
                  );
                requestAnimationFrame(() => {
                  composer.current?.focus({ preventScroll: true });
                  composer.current?.setSelectionRange(
                    composer.current.value.length,
                    composer.current.value.length,
                  );
                });
              }}
            />
          )}
          {task && (
            <RoomTask
              task={task}
              data={data}
              busy={busy || example}
              onEvent={event =>
                onOpenWorkbench(
                  task,
                  task.teamRuns?.length ? 'workflow' : 'activity',
                  event,
                  task.teamRuns?.length
                    ? { stageId: '', view: 'graph', runId: task.teamRuns.at(-1)?.id }
                    : undefined,
                )
              }
              onDecision={(approvalId, decision) => {
                if (!example)
                  void onAct(() => write(`/tasks/${task.id}/approval`, { approvalId, decision }));
              }}
              onRun={() => {
                if (!example) void onAct(() => write(`/tasks/${task.id}/run`));
              }}
            />
          )}
          {!task && lastTask && (
            <RoomTask
              task={lastTask}
              data={data}
              busy={busy || example}
              onEvent={event =>
                onOpenWorkbench(
                  lastTask,
                  lastTask.teamRuns?.length ? 'workflow' : 'activity',
                  event,
                  lastTask.teamRuns?.length
                    ? { stageId: '', view: 'graph', runId: lastTask.teamRuns.at(-1)?.id }
                    : undefined,
                )
              }
              onDecision={() => {}}
              onRun={() => {
                if (!example) void onAct(() => write(`/tasks/${lastTask.id}/run`));
              }}
            />
          )}
        </div>
      </div>
      {newMessages && (
        <div className="ag-new-messages">
          <Button color="secondary" variant="outline" size="sm" onClick={onScrollToLatest}>
            {t('查看最新消息', 'View latest messages')}
            <ChevronDown />
          </Button>
        </div>
      )}
    </>
  );
}
