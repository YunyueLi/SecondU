import type { AgentProfile, AgentRoom, Bootstrap } from '../../shared/contracts';
import type { AgentResourceKind } from '../../shared/agent-resources';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Plus, ArrowRight, Chat } from '@openai/apps-sdk-ui/components/Icon';
import { ErrorNotice } from '../components';
import { t } from '../i18n';
import { AgentAvatar, AgentIdentityDrawer } from './AgentIdentity';
import { AgentEditor, AgentCardDialog, RoomEditor } from './AgentDialogs';
import { AgentWorkDialog } from './AgentDirectory';
import type { AgentPanelView } from './AgentWorkPanel';
import { isSelfAgent } from './agentProfiles';

export function AgentRoomWelcome({
  isRoomRoute,
  data,
  visibleError,
  onCreateRoom,
  onCreateAgent,
  onDirect,
}: {
  isRoomRoute: boolean;
  data: Bootstrap;
  visibleError: string;
  onCreateRoom: () => void;
  onCreateAgent: () => void;
  onDirect: (agent: AgentProfile) => void;
}) {
  if (isRoomRoute) {
    return (
      <div className="ag-welcome">
        <h2>{t('这段会话已不可用', 'This conversation is unavailable')}</h2>
        <p>
          {t(
            '它可能已被移除，或属于另一个本地空间。',
            'It may have been removed or belong to another local space.',
          )}
        </p>
        <Button
          color="secondary"
          variant="outline"
          onClick={() => {
            location.hash = 'agents';
          }}
        >
          {t('返回助理列表', 'Back to agents')}
        </Button>
      </div>
    );
  }
  return (
    <div className="ag-welcome">
      <div className="ag-welcome-portraits">
        {data.agents.slice(0, 3).map(agent => (
          <AgentAvatar key={agent.id} agent={agent} size={64} />
        ))}
      </div>
      <h2>{t('找一位助理聊聊', 'Start a conversation')}</h2>
      <p>
        {t(
          '日常交流留在私聊里，需要不同角色一起思考时，开一个群聊。',
          'Use a direct chat for ongoing conversations, or bring multiple roles into a group.',
        )}
      </p>
      <div className="ag-welcome-actions">
        <Button color="primary" size="lg" disabled={!data.agents.length} onClick={onCreateRoom}>
          <Chat />
          {t('开始会话', 'Start a chat')}
        </Button>
        <Button color="secondary" variant="outline" size="lg" onClick={onCreateAgent}>
          <Plus />
          {t('创建助理', 'Create agent')}
        </Button>
      </div>
      <ErrorNotice error={visibleError} />
      <div className="ag-welcome-roster">
        {data.agents.slice(0, 4).map(agent => (
          <Button
            color="secondary"
            variant="ghost"
            className="ag-welcome-person"
            key={agent.id}
            onClick={() => onDirect(agent)}
          >
            <AgentAvatar agent={agent} size={36} />
            <span>
              <strong>{agent.name}</strong>
              <small>{agent.role}</small>
            </span>
            <ArrowRight />
          </Button>
        ))}
      </div>
    </div>
  );
}

export type AgentRoomDialogsProps = {
  data: Bootstrap;
  workAgent?: AgentProfile;
  creatingRoom: boolean;
  createRoomKind: 'direct' | 'group';
  editingRoom?: AgentRoom;
  editingAgent?: { agent?: AgentProfile };
  card?: { agent?: AgentProfile };
  identity?: AgentProfile;
  identityView: AgentPanelView;
  identityResourceKind?: AgentResourceKind;
  onRefresh: () => Promise<void>;
  onCloseWorkAgent: () => void;
  onSelectRoom: (id: string) => void;
  onOpenTask: (id: string) => void;
  onCloseCreateRoom: () => void;
  onCloseEditRoom: () => void;
  onAfterRoom: (saved: AgentRoom) => Promise<void>;
  onCloseEditAgent: () => void;
  onAfterAgent: (saved: AgentProfile) => Promise<void>;
  onCloseCard: () => void;
  onSetIdentityId: (id?: string) => void;
  onDirect: (agent: AgentProfile) => void;
  onSetWorkAgent: (agent?: AgentProfile) => void;
  onSetEditingAgent: (value?: { agent?: AgentProfile }) => void;
  onSetCard: (value?: { agent?: AgentProfile }) => void;
};

export function AgentRoomDialogs({
  data,
  workAgent,
  creatingRoom,
  createRoomKind,
  editingRoom,
  editingAgent,
  card,
  identity,
  identityView,
  identityResourceKind,
  onRefresh,
  onCloseWorkAgent,
  onSelectRoom,
  onOpenTask,
  onCloseCreateRoom,
  onCloseEditRoom,
  onAfterRoom,
  onCloseEditAgent,
  onAfterAgent,
  onCloseCard,
  onSetIdentityId,
  onDirect,
  onSetWorkAgent,
  onSetEditingAgent,
  onSetCard,
}: AgentRoomDialogsProps) {
  return (
    <>
      {workAgent && (
        <AgentWorkDialog
          agent={workAgent}
          data={data}
          onClose={onCloseWorkAgent}
          onCreated={async result => {
            await onRefresh();
            onCloseWorkAgent();
            onSelectRoom(result.room.id);
            onOpenTask(result.task.id);
          }}
        />
      )}
      {creatingRoom && (
        <RoomEditor
          onRefresh={onRefresh}
          data={data}
          initialKind={createRoomKind}
          onClose={onCloseCreateRoom}
          onSaved={onAfterRoom}
        />
      )}
      {editingRoom && (
        <RoomEditor
          onRefresh={onRefresh}
          data={data}
          room={editingRoom}
          onClose={onCloseEditRoom}
          onSaved={onAfterRoom}
        />
      )}
      {editingAgent && (
        <AgentEditor
          onRefresh={onRefresh}
          data={data}
          agent={editingAgent.agent}
          onClose={onCloseEditAgent}
          onSaved={onAfterAgent}
        />
      )}
      {card && (
        <AgentCardDialog
          data={data}
          agent={card.agent}
          onClose={onCloseCard}
          onImported={async agent => {
            await onRefresh();
            onCloseCard();
            onSetIdentityId(agent.id);
          }}
        />
      )}
      {identity && (
        <AgentIdentityDrawer
          agent={identity}
          data={data}
          initialView={identityView}
          resourceKind={identityResourceKind}
          onRefresh={onRefresh}
          onClose={() => onSetIdentityId(undefined)}
          onDirect={() => onDirect(identity)}
          onWork={() => {
            if (isSelfAgent(identity)) location.hash = 'assistant';
            else onSetWorkAgent(identity);
            onSetIdentityId(undefined);
          }}
          onEdit={() => {
            if (isSelfAgent(identity)) location.hash = 'self';
            else onSetEditingAgent({ agent: identity });
            onSetIdentityId(undefined);
          }}
          onShare={() => {
            onSetCard({ agent: identity });
            onSetIdentityId(undefined);
          }}
          onTask={onOpenTask}
        />
      )}
    </>
  );
}
