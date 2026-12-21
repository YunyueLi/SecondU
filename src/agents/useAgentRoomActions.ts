import { useEffect, useRef, useState, type RefObject } from 'react';
import type {
  AgentProfile,
  AgentRoom,
  AgentRoomTaskResult,
  ApprovalMode,
  Bootstrap,
  Task,
} from '../../shared/contracts';
import { conversationText } from '../../shared/conversation-intent.mjs';
import { selectDigitalTwinContext } from '../contextSelection';
import { useUnsavedChanges } from '../useUnsavedChanges';
import type { useAttachments } from '../composer/attachments';
import { messageOf, write } from '../api';
import { updateInlineMentions, mentionRecipientIds, type InlineMention } from './mentionQuery';
import { isSelfAgent } from './agentProfiles';
import {
  readDraft,
  writeDraft,
  removeDraft,
  readMessageTarget,
  writeMessageTarget,
  removeMessageTarget,
  type MessageTarget,
} from './agentRoomStorage';

export function useAgentRoomActions({
  data,
  rooms,
  room,
  members,
  task,
  mobile,
  example,
  contextEnabled,
  contextLocked,
  working,
  waitingApproval,
  canContinue,
  viewport,
  composer,
  stickyBottom,
  attachments,
  onRefresh,
  onSelectRoom,
  onOpenTask,
  onClearIdentity,
  onShowExampleNotice,
}: {
  data: Bootstrap;
  rooms: AgentRoom[];
  room?: AgentRoom;
  members: AgentProfile[];
  task?: Task;
  mobile: boolean;
  example: boolean;
  contextEnabled: boolean;
  contextLocked: boolean;
  working: boolean;
  waitingApproval: boolean;
  canContinue: boolean;
  viewport: RefObject<HTMLDivElement | null>;
  composer: RefObject<HTMLTextAreaElement | null>;
  stickyBottom: RefObject<boolean>;
  attachments: ReturnType<typeof useAttachments>;
  onRefresh: () => Promise<void>;
  onSelectRoom: (id: string) => void;
  onOpenTask: (id: string) => void;
  onClearIdentity: () => void;
  onShowExampleNotice: () => void;
}) {
  const [messageTargets, setMessageTargets] = useState<Record<string, MessageTarget>>({});
  const [revealedMessageId, setRevealedMessageId] = useState<string>();
  const revealTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<{ roomId?: string; message: string }>();
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;

  const draft = room ? (drafts[room.id] ?? readDraft(room.id)) : '';
  useUnsavedChanges({
    unsaved: !!draft.trim() || Object.values(drafts).some(value => !!value.trim()),
    busy,
  });
  const messageTarget = room
    ? (messageTargets[room.id] ?? readMessageTarget(room.id))
    : { recipientIds: [], mentions: [] };
  const replyMessage = room?.messages.find(
    message => message.id === messageTarget.replyToMessageId,
  );

  useEffect(() => {
    setRevealedMessageId(undefined);
    return () => clearTimeout(revealTimer.current);
  }, [room?.id]);

  function setMessageTarget(next: MessageTarget) {
    if (!room) return;
    setMessageTargets(previous => ({ ...previous, [room.id]: next }));
    writeMessageTarget(room.id, next);
  }

  function revealMessage(id: string) {
    const element = document.getElementById(`room-message-${id}`);
    if (!element) return;
    if (mobile && viewport.current) {
      const container = viewport.current;
      container.scrollTop +=
        element.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        container.clientHeight / 2;
    } else element.scrollIntoView({ block: 'center', behavior: 'auto' });
    element.focus({ preventScroll: true });
    clearTimeout(revealTimer.current);
    setRevealedMessageId(id);
    revealTimer.current = setTimeout(() => setRevealedMessageId(undefined), 1600);
  }

  async function act(operation: () => Promise<unknown>, roomId = room?.id) {
    if (busy) return;
    setBusy(true);
    setActionError(undefined);
    try {
      await operation();
      await onRefresh();
      return true;
    } catch (err) {
      setActionError({ roomId, message: messageOf(err) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function setRuntimeConfiguration(body: {
    digitalTwinEnabled?: boolean;
    connectorIds?: string[];
    mode?: 'demo' | 'live';
    approvalMode?: ApprovalMode | null;
  }) {
    if (!room || contextLocked) return;
    if (example && body.mode) body = { ...body, mode: 'demo' };
    const target = room,
      continuation = task;
    await act(async () => {
      if (continuation) await write(`/tasks/${continuation.id}`, body, 'PUT');
      try {
        await write(`/agent-rooms/${target.id}`, body, 'PUT');
      } catch (error) {
        await onRefresh();
        throw error;
      }
    }, target.id);
  }

  async function chooseDirectConnection(id: string | undefined) {
    if (!room || room.kind !== 'direct' || !members[0] || contextLocked) return false;
    const target = room,
      continuation = task,
      member = members[0];
    return act(async () => {
      await write(`/agents/${member.id}`, { connectionId: id || null }, 'PUT');
      if (continuation)
        await write(
          `/tasks/${continuation.id}`,
          { connectionId: id || null, mode: example ? 'demo' : 'live' },
          'PUT',
        );
      await write(`/agent-rooms/${target.id}`, { mode: example ? 'demo' : 'live' }, 'PUT');
    }, target.id);
  }

  function editDraft(value: string, chosen?: InlineMention) {
    if (!room) return;
    const mentions = updateInlineMentions(draft, value, messageTarget.mentions);
    if (chosen) mentions.push(chosen);
    if (chosen || messageTarget.mentions.length)
      setMessageTarget({
        ...messageTarget,
        mentions,
        recipientIds: mentionRecipientIds(value, mentions),
      });
    draftsRef.current = { ...draftsRef.current, [room.id]: value };
    setDrafts(previous => ({ ...previous, [room.id]: value }));
    writeDraft(room.id, value);
  }

  async function direct(agent: AgentProfile) {
    if (busy) return;
    onClearIdentity();
    if (isSelfAgent(agent)) {
      location.hash = 'assistant';
      return;
    }
    const existing = rooms.find(item => item.kind === 'direct' && item.agentIds[0] === agent.id);
    if (existing) {
      onSelectRoom(existing.id);
      return;
    }
    await act(async () => {
      const created = await write<AgentRoom>('/agent-rooms', {
        kind: 'direct',
        agentIds: [agent.id],
        mode: example ? 'demo' : 'live',
        title: agent.name,
      });
      onSelectRoom(created.id);
    }, undefined);
  }

  async function send(asTask = false) {
    if (
      !room ||
      (!draft.trim() && !attachments.items.length) ||
      busy ||
      attachments.busy ||
      attachments.hasErrors ||
      working ||
      waitingApproval ||
      task?.status === 'queued'
    )
      return;
    if (example) {
      onShowExampleNotice();
      return;
    }
    const target = room;
    const submittedAttachments = attachments.items.map(item => item.id);
    const content = draft.trim();
    const targetSnapshot = messageTarget;
    const targetFields = {
      digitalTwinEnabled: contextEnabled,
      attachmentIds: attachments.attachmentIds,
      recipientIds: mentionRecipientIds(draft, messageTarget.mentions),
      replyToMessageId: messageTarget.replyToMessageId,
    };
    const selectedFacts = contextEnabled
      ? selectDigitalTwinContext(
          data.facts,
          conversationText(
            content,
            members.map(member => member.name),
          ),
        )
      : [];
    setBusy(true);
    setActionError(undefined);
    try {
      if (canContinue && task && !asTask)
        await write(`/tasks/${task.id}/message`, {
          content,
          attachmentIds: attachments.attachmentIds,
        });
      else {
        const result = await write<AgentRoomTaskResult>(
          `/agent-rooms/${target.id}/${asTask ? 'tasks' : 'messages'}`,
          asTask
            ? { prompt: content, contextFactIds: selectedFacts, run: false, ...targetFields }
            : { content, contextFactIds: selectedFacts, ...targetFields },
        );
        if (asTask) onOpenTask(result.task.id);
      }
      submittedAttachments.forEach(attachments.remove);
      if (
        (!canContinue || asTask) &&
        (draftsRef.current[target.id] ?? readDraft(target.id)).trim() === content
      )
        setMessageTargets(previous => {
          const current = previous[target.id] ?? readMessageTarget(target.id);
          if (JSON.stringify(current) !== JSON.stringify(targetSnapshot)) return previous;
          removeMessageTarget(target.id);
          return { ...previous, [target.id]: { recipientIds: [], mentions: [] } };
        });
      if ((draftsRef.current[target.id] ?? readDraft(target.id)).trim() === content) {
        // Persist the acknowledgement before a route change can unmount the
        // composer; a sent session draft must not block the next app restart.
        removeDraft(target.id);
        draftsRef.current = { ...draftsRef.current, [target.id]: '' };
        setDrafts(previous => ({ ...previous, [target.id]: '' }));
      }
      await onRefresh();
      stickyBottom.current = true;
      composer.current?.focus({ preventScroll: true });
    } catch (err) {
      setActionError({ roomId: target.id, message: messageOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    draft,
    actionError,
    setActionError,
    messageTarget,
    setMessageTarget,
    replyMessage,
    revealedMessageId,
    revealMessage,
    act,
    setRuntimeConfiguration,
    chooseDirectConnection,
    editDraft,
    direct,
    send,
  };
}
