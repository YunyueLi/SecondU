import type { ReactNode } from 'react';
import type { AgentProfile, AgentRoom, Bootstrap, Task } from '../../shared/contracts';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { Plus, User, Edit, DotsHorizontalMoreMenu } from '@openai/apps-sdk-ui/components/Icon';
import { t } from '../i18n';
import { type WorkbenchTab } from '../TaskWorkbench';
import { TaskResources } from '../TaskResourceMenu';
import { AgentAvatar, AgentGroupAvatar } from './AgentIdentity';
import type { RoomWorkbenchSelection } from './RoomWorkbenchPanel';

export type AgentRoomHeaderProps = {
  navigation?: ReactNode;
  mobile: boolean;
  data: Bootstrap;
  room: AgentRoom;
  members: AgentProfile[];
  pending: boolean;
  showMemberStrip: boolean;
  onShowIdentity: (id: string) => void;
  onEditRoom: (room: AgentRoom) => void;
  onCreateDirectRoom: () => void;
  onSelectIdentityId: (id: string) => void;
  onChangeWorkbench: (next: RoomWorkbenchSelection | undefined) => void;
  onOpenWorkbench: (target: Task, tab?: WorkbenchTab) => void;
};

export function AgentRoomHeader({
  navigation,
  mobile,
  data,
  room,
  members,
  pending,
  showMemberStrip,
  onShowIdentity,
  onEditRoom,
  onCreateDirectRoom,
  onSelectIdentityId,
  onChangeWorkbench,
  onOpenWorkbench,
}: AgentRoomHeaderProps) {
  return (
    <>
      <header className="ag-room-header">
        {navigation}
        <Button
          color="secondary"
          variant="ghost"
          className="ag-room-heading"
          disabled={room.kind === 'group' && pending}
          onClick={() =>
            room.kind === 'direct' && members[0] ? onShowIdentity(members[0].id) : onEditRoom(room)
          }
        >
          {room.kind === 'group' ? (
            <AgentGroupAvatar agents={members} size={36} />
          ) : (
            members[0] && <AgentAvatar agent={members[0]} size={36} />
          )}
          <span>
            <strong>{room.title}</strong>
            <small>
              {room.kind === 'group'
                ? room.team
                  ? t(
                      `${members.find(member => member.id === room.team?.leadAgentId)?.name || 'Agent'} 负责，${members.length} 位成员`,
                      `${members.find(member => member.id === room.team?.leadAgentId)?.name || 'Agent'} leads ${members.length} members`,
                    )
                  : t(
                      `${members.length} 位助理共同参与`,
                      `${members.length} agents working together`,
                    )
                : members[0]?.role || t('个人助理', 'Personal agent')}
            </small>
          </span>
        </Button>
        {room.projectId && (
          <a className="ag-project-reference" href={`#projects/${room.projectId}`}>
            {data.projects?.find(p => p.id === room.projectId)?.name}
          </a>
        )}
        <div className="ag-header-actions">
          <Badge color="secondary" size="sm">
            {room.mode === 'demo' ? t('示例', 'Example') : t('实际运行', 'Live model')}
          </Badge>
          <Menu>
            <Menu.Trigger>
              <Button
                color="secondary"
                variant="ghost"
                uniform
                aria-label={t('会话操作', 'Chat actions')}
              >
                <DotsHorizontalMoreMenu />
              </Button>
            </Menu.Trigger>
            <Menu.Content align="end" minWidth={190}>
              <Menu.Item disabled={pending} onSelect={() => onEditRoom(room)}>
                <Edit />
                {room.kind === 'group'
                  ? t('名称与成员', 'Name and members')
                  : t('会话设置', 'Chat settings')}
              </Menu.Item>
              <Menu.Item
                onSelect={() => {
                  location.hash = 'self';
                }}
              >
                <User />
                {t('管理数字分身', 'Manage digital twin')}
              </Menu.Item>
              <Menu.Separator />
              <Menu.Item onSelect={onCreateDirectRoom}>
                <Plus />
                {t('新的会话', 'New chat')}
              </Menu.Item>
            </Menu.Content>
          </Menu>
          <TaskResources
            presentation={mobile ? 'sheet' : 'popover'}
            data={data}
            tasks={room.taskIds.flatMap(id => data.tasks.find(item => item.id === id) || [])}
            projectId={room.projectId}
            agentIds={room.agentIds}
            onAgent={id => onShowIdentity(id)}
            onOpen={(target, tab, id) => {
              if (id)
                onChangeWorkbench({
                  roomId: room.id,
                  taskId: target.id,
                  tab,
                  artifactId: id,
                });
              else onOpenWorkbench(target, tab);
            }}
          />
        </div>
      </header>
      {showMemberStrip && (
        <div className="ag-member-strip">
          {members.map(agent => (
            <Button
              color="secondary"
              variant="ghost"
              size="sm"
              key={agent.id}
              onClick={() => onSelectIdentityId(agent.id)}
            >
              <AgentAvatar agent={agent} size={23} />
              {agent.name}
            </Button>
          ))}
          <Button
            color="secondary"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => onEditRoom(room)}
          >
            <Plus />
            {t('成员', 'Members')}
          </Button>
        </div>
      )}
    </>
  );
}
