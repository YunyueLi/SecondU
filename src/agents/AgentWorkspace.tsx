import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AgentProfile, AgentRoom, Bootstrap, Task } from '../../shared/contracts';
import type { AgentResourceKind } from '../../shared/agent-resources';
import { agentSection, isAgentRoomRoute } from '../agents-navigation-model.mjs';
import { useWorkspaceVisible } from '../shared/WorkspaceVisibility';
import { ExampleExecutionNotice } from '../ExampleExecutionNotice';
import { useAttachments } from '../composer/attachments';
import { ErrorNotice } from '../components';
import { t } from '../i18n';
import { conversationMessages } from './conversationModel';
import { AgentDirectory } from './AgentDirectory';
import type { AgentPanelView } from './AgentWorkPanel';
import { selfAgent, isSelfAgent, professionalAgent, SELF_AGENT_ID } from './agentProfiles';
import { RoomWorkbenchPanel } from './RoomWorkbenchPanel';
import { roomRuntimeControls } from './roomRuntimeControls';
import { readSelectedRoomId, writeSelectedRoomId } from './agentRoomStorage';
import { useAgentRoomActions } from './useAgentRoomActions';
import { useAgentRoomViewport } from './useAgentRoomViewport';
import { AgentRoomHeader } from './AgentRoomHeader';
import { AgentRoomThread } from './AgentRoomThread';
import { AgentRoomComposer } from './AgentRoomComposer';
import { AgentRoomWelcome, AgentRoomDialogs } from './AgentRoomPanels';
import '../composer/personal-context.css';
import './agents.css';

export type AgentWorkspaceProps = {
  presentation?: 'desktop' | 'mobile';
  navigation?: ReactNode;
  data: Bootstrap;
  onRefresh: () => Promise<void>;
  onCreateTask?: (
    prompt: string,
    contextFactIds?: string[],
    agentIds?: string[],
  ) => void | Promise<void>;
  onTask?: (id: string) => void;
  initialRoomId?: string;
};

const inProgress = new Set<Task['status']>([
  'queued',
  'running',
  'awaiting_approval',
  'needs_input',
]);

export function AgentWorkspace({
  presentation = 'desktop',
  navigation,
  data: originalData,
  onRefresh,
  onTask,
  initialRoomId,
}: AgentWorkspaceProps) {
  const mobile = presentation === 'mobile';
  const workspaceActive = useWorkspaceVisible();
  const data = useMemo(
    () => ({ ...originalData, agents: originalData.agents.map(professionalAgent) }),
    [originalData],
  );
  const directoryTab = agentSection(initialRoomId);
  const isRoomRoute = isAgentRoomRoute(initialRoomId);
  const [workspaceView, setWorkspaceView] = useState(isRoomRoute ? 'chat' : 'directory');
  const [workAgent, setWorkAgent] = useState<AgentProfile>();
  const rooms = useMemo(
    () => [...(data.agentRooms || [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [data.agentRooms],
  );
  const [selectedId, setSelectedId] = useState<string>(readSelectedRoomId);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [createRoomKind, setCreateRoomKind] = useState<'direct' | 'group'>('direct');
  const [editingRoom, setEditingRoom] = useState<AgentRoom>();
  const [editingAgent, setEditingAgent] = useState<{ agent?: AgentProfile }>();
  const [card, setCard] = useState<{ agent?: AgentProfile }>();
  const [identityId, setIdentityId] = useState<string>();
  const [identityView, setIdentityView] = useState<AgentPanelView>('model');
  const [identityResourceKind, setIdentityResourceKind] = useState<AgentResourceKind>();
  const [exampleNotice, setExampleNotice] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);

  const requestedRoomId = isRoomRoute ? initialRoomId : selectedId;
  const room =
    rooms.find(item => item.id === requestedRoomId) || (!isRoomRoute ? rooms[0] : undefined);
  const displayMessages = useMemo(() => conversationMessages(room, data.tasks), [room, data.tasks]);
  const attachments = useAttachments({ contextKey: room?.id || 'no-room' });
  const members = room
    ? room.agentIds
        .map(id => data.agents.find(agent => agent.id === id))
        .filter((agent): agent is AgentProfile => !!agent)
    : [];
  const identity =
    identityId === SELF_AGENT_ID
      ? selfAgent(data)
      : data.agents.find(agent => agent.id === identityId);
  function showIdentity(id: string, view: AgentPanelView = 'model', kind?: AgentResourceKind) {
    setIdentityView(view);
    setIdentityResourceKind(kind);
    setIdentityId(id);
  }
  const groupModels =
    room?.kind === 'group'
      ? members.map(agent => {
          const connection = data.modelConnections.find(
            item => item.id === (agent.connectionId || data.defaultConnectionId),
          );
          return {
            id: agent.id,
            name: agent.name,
            model: connection?.model || t('未选择模型', 'No model selected'),
            connectionName: agent.connectionId
              ? connection?.name || t('连接不可用', 'Connection unavailable')
              : t('继承默认', 'Use default'),
            hasKey: !!connection?.hasKey,
            provider: connection?.provider,
          };
        })
      : undefined;

  const activeTask = data.tasks.find(task => task.id === room?.activeTaskId);
  const lastTask = data.tasks.find(task => task.id === room?.taskIds.at(-1));
  const task = activeTask || (lastTask?.status === 'interrupted' ? lastTask : undefined);
  const progressTask = task || lastTask;
  const example = !!data.profile.demo || room?.mode === 'demo' || task?.mode === 'demo';
  const pending = !!activeTask && inProgress.has(activeTask.status);
  const workflowReview = task?.workflowPlans?.filter(plan => plan.status === 'pending').at(-1);
  const working = task?.status === 'running';
  const waitingApproval = task?.status === 'awaiting_approval';
  const canContinue = task?.status === 'needs_input' || task?.status === 'interrupted';

  const vp = useAgentRoomViewport({
    data,
    room,
    task,
    workflowReviewId: workflowReview?.id,
    workspaceActive,
  });

  const selectRoomRef = useRef<(id: string) => void>(() => {});
  function openTask(id: string) {
    setIdentityId(undefined);
    if (onTask) onTask(id);
    else location.hash = `task/${id}`;
  }
  const { digitalTwinEnabled: contextEnabled, locked: baseContextLocked } = roomRuntimeControls(
    room,
    task,
    false,
  );
  const actions = useAgentRoomActions({
    data,
    rooms,
    room,
    members,
    task,
    mobile,
    example,
    contextEnabled,
    contextLocked: baseContextLocked,
    working,
    waitingApproval,
    canContinue,
    viewport: vp.viewport,
    composer,
    stickyBottom: vp.stickyBottom,
    attachments,
    onRefresh,
    onSelectRoom: id => selectRoomRef.current(id),
    onOpenTask: openTask,
    onClearIdentity: () => setIdentityId(undefined),
    onShowExampleNotice: () => setExampleNotice(true),
  });
  const contextLocked = baseContextLocked || actions.busy;
  const targetingLocked = actions.busy || (!!task && (pending || task.status === 'interrupted'));

  function selectRoom(id: string) {
    setWorkspaceView('chat');
    setSelectedId(id);
    if (location.hash !== `#agents/${id}`) location.hash = `agents/${id}`;
    actions.setActionError(undefined);
    writeSelectedRoomId(id);
    vp.stickyBottom.current = true;
  }
  selectRoomRef.current = selectRoom;

  useEffect(() => {
    if (isRoomRoute && initialRoomId) {
      setSelectedId(initialRoomId);
      setWorkspaceView('chat');
    } else setWorkspaceView('directory');
  }, [initialRoomId, isRoomRoute]);

  function messageAuthor(message: AgentRoom['messages'][number]) {
    return message.role === 'user'
      ? data.profile.name
      : data.agents.find(agent => agent.id === message.agentId)?.name || t('助理', 'Agent');
  }
  const afterRoom = async (saved: AgentRoom) => {
    await onRefresh();
    setCreatingRoom(false);
    setEditingRoom(undefined);
    selectRoom(saved.id);
  };
  const afterAgent = async (saved: AgentProfile) => {
    await onRefresh();
    setEditingAgent(undefined);
    showIdentity(saved.id);
  };
  const visibleError =
    actions.actionError && (!actions.actionError.roomId || actions.actionError.roomId === room?.id)
      ? actions.actionError.message
      : '';

  return (
    <div className={`ag-hub ${mobile ? 'ag-hub-mobile' : ''}`}>
      {exampleNotice && <ExampleExecutionNotice onClose={() => setExampleNotice(false)} />}{' '}
      {workspaceView === 'directory' ? (
        <>
          <ErrorNotice error={visibleError} />
          <AgentDirectory
            navigation={mobile ? navigation : undefined}
            initialTab={directoryTab}
            data={data}
            onRefresh={onRefresh}
            onExpertCreated={afterAgent}
            onOpen={(agent, view, kind) => showIdentity(agent.id, view, kind)}
            onTrial={agent => void actions.direct(agent)}
            onWork={agent =>
              isSelfAgent(agent) ? (location.hash = 'assistant') : setWorkAgent(agent)
            }
            onCreate={() => setEditingAgent({})}
            onImport={() => setCard({})}
            onGroup={() => {
              setCreateRoomKind('group');
              setCreatingRoom(true);
            }}
          />
        </>
      ) : (
        <div
          className={`ag-workspace ag-chat-only ag-room-open ${vp.panelOpen ? 'with-workbench' : ''}`}
        >
          <section className="ag-conversation">
            {room ? (
              <>
                <AgentRoomHeader
                  navigation={navigation}
                  mobile={mobile}
                  data={data}
                  room={room}
                  members={members}
                  pending={pending}
                  showMemberStrip={room.kind === 'group' && !progressTask?.teamRuns?.length}
                  onShowIdentity={id => showIdentity(id)}
                  onEditRoom={setEditingRoom}
                  onCreateDirectRoom={() => {
                    setCreateRoomKind('direct');
                    setCreatingRoom(true);
                  }}
                  onSelectIdentityId={setIdentityId}
                  onChangeWorkbench={vp.changeWorkbench}
                  onOpenWorkbench={vp.openWorkbench}
                />
                <AgentRoomThread
                  viewport={vp.viewport}
                  composer={composer}
                  data={data}
                  room={room}
                  members={members}
                  displayMessages={displayMessages}
                  task={task}
                  lastTask={lastTask}
                  busy={actions.busy}
                  pending={pending}
                  working={working}
                  waitingApproval={waitingApproval}
                  example={example}
                  draft={actions.draft}
                  revealedMessageId={actions.revealedMessageId}
                  targetingLocked={targetingLocked}
                  messageTarget={actions.messageTarget}
                  newMessages={vp.newMessages}
                  onScroll={vp.onScroll}
                  onScrollToLatest={vp.onScrollToLatest}
                  messageAuthor={messageAuthor}
                  onRevealMessage={actions.revealMessage}
                  onSelectIdentityId={setIdentityId}
                  onSetMessageTarget={actions.setMessageTarget}
                  onEditDraft={actions.editDraft}
                  onSelectRoom={selectRoom}
                  onOpenTask={openTask}
                  onSetActionError={actions.setActionError}
                  onChangeWorkbench={vp.changeWorkbench}
                  onOpenWorkbench={vp.openWorkbench}
                  onAct={actions.act}
                  onRefresh={onRefresh}
                />
                <AgentRoomComposer
                  mobile={mobile}
                  data={data}
                  room={room}
                  members={members}
                  groupModels={groupModels}
                  task={task}
                  lastTask={lastTask}
                  workflowReview={workflowReview}
                  busy={actions.busy}
                  pending={pending}
                  working={working}
                  waitingApproval={waitingApproval}
                  canContinue={canContinue}
                  example={example}
                  contextEnabled={contextEnabled}
                  contextLocked={contextLocked}
                  targetingLocked={targetingLocked}
                  draft={actions.draft}
                  visibleError={visibleError}
                  composer={composer}
                  attachments={attachments}
                  messageTarget={actions.messageTarget}
                  replyMessage={actions.replyMessage}
                  messageAuthor={messageAuthor}
                  onRevealMessage={actions.revealMessage}
                  onSetMessageTarget={actions.setMessageTarget}
                  onEditDraft={actions.editDraft}
                  onSend={actions.send}
                  onSetRuntimeConfiguration={actions.setRuntimeConfiguration}
                  onChooseDirectConnection={actions.chooseDirectConnection}
                  onShowIdentity={id => showIdentity(id)}
                  onAct={actions.act}
                />
              </>
            ) : (
              <AgentRoomWelcome
                isRoomRoute={isRoomRoute}
                data={data}
                visibleError={visibleError}
                onCreateRoom={() => setCreatingRoom(true)}
                onCreateAgent={() => setEditingAgent({})}
                onDirect={agent => void actions.direct(agent)}
              />
            )}
          </section>
          {vp.workbenchTask && vp.workbench && (
            <RoomWorkbenchPanel
              presentation={presentation}
              data={data}
              task={vp.workbenchTask}
              selection={vp.workbench}
              onChange={tab =>
                vp.setWorkbench({ ...vp.workbench!, tab, workflowSelection: undefined })
              }
              onClose={() => vp.changeWorkbench(undefined)}
              onEvent={event => vp.openWorkbench(vp.workbenchTask!, 'activity', event)}
              onArtifact={id =>
                vp.workbench &&
                vp.changeWorkbench({ ...vp.workbench, tab: 'files', artifactId: id })
              }
              onDirtyChange={vp.setArtifactDirty}
              onRefresh={onRefresh}
            />
          )}
        </div>
      )}
      <AgentRoomDialogs
        data={data}
        workAgent={workAgent}
        creatingRoom={creatingRoom}
        createRoomKind={createRoomKind}
        editingRoom={editingRoom}
        editingAgent={editingAgent}
        card={card}
        identity={identity}
        identityView={identityView}
        identityResourceKind={identityResourceKind}
        onRefresh={onRefresh}
        onCloseWorkAgent={() => setWorkAgent(undefined)}
        onSelectRoom={selectRoom}
        onOpenTask={openTask}
        onCloseCreateRoom={() => setCreatingRoom(false)}
        onCloseEditRoom={() => setEditingRoom(undefined)}
        onAfterRoom={afterRoom}
        onCloseEditAgent={() => setEditingAgent(undefined)}
        onAfterAgent={afterAgent}
        onCloseCard={() => setCard(undefined)}
        onSetIdentityId={setIdentityId}
        onDirect={agent => void actions.direct(agent)}
        onSetWorkAgent={setWorkAgent}
        onSetEditingAgent={setEditingAgent}
        onSetCard={setCard}
      />
    </div>
  );
}
