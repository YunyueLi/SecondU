import { getLocale } from '../i18n';
import { spaceStorageKey } from '../space';
import { validInlineMentions, mentionRecipientIds, type InlineMention } from './mentionQuery';

export type MessageTarget = {
  recipientIds: string[];
  mentions: InlineMention[];
  replyToMessageId?: string;
};

export function clockTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
}

export function dayLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(getLocale(), { month: 'long', day: 'numeric' });
}

export function draftKey(roomId: string) {
  return spaceStorageKey(`hither.agent-room.draft.${roomId}`);
}

export function targetKey(roomId: string) {
  return spaceStorageKey(`hither.agent-room.target.${roomId}`);
}

export function selectedRoomKey() {
  return spaceStorageKey('hither.agent-room.selected');
}

export function readDraft(roomId: string) {
  try {
    return sessionStorage.getItem(draftKey(roomId)) || '';
  } catch (error) {
    console.warn('Failed to read room draft from sessionStorage', error);
    return '';
  }
}

export function writeDraft(roomId: string, value: string) {
  try {
    sessionStorage.setItem(draftKey(roomId), value);
  } catch (error) {
    console.warn('Failed to save room draft to sessionStorage', error);
  }
}

export function removeDraft(roomId: string) {
  try {
    sessionStorage.removeItem(draftKey(roomId));
  } catch (error) {
    console.warn('Failed to remove room draft from sessionStorage', error);
  }
}

export function readMessageTarget(roomId: string): MessageTarget {
  try {
    const saved = JSON.parse(sessionStorage.getItem(targetKey(roomId)) || '{}');
    const draft = readDraft(roomId);
    const mentions = validInlineMentions(
      draft,
      Array.isArray(saved.mentions) ? saved.mentions : [],
    );
    return {
      mentions,
      recipientIds: mentionRecipientIds(draft, mentions),
      replyToMessageId:
        typeof saved.replyToMessageId === 'string' ? saved.replyToMessageId : undefined,
    };
  } catch (error) {
    console.warn('Failed to read room message target from sessionStorage', error);
    return { recipientIds: [], mentions: [] };
  }
}

export function writeMessageTarget(roomId: string, next: MessageTarget) {
  try {
    sessionStorage.setItem(targetKey(roomId), JSON.stringify(next));
  } catch (error) {
    console.warn('Failed to save room message target to sessionStorage', error);
  }
}

export function removeMessageTarget(roomId: string) {
  try {
    sessionStorage.removeItem(targetKey(roomId));
  } catch (error) {
    console.warn('Failed to remove room message target from sessionStorage', error);
  }
}

export function readSelectedRoomId() {
  try {
    return sessionStorage.getItem(selectedRoomKey()) || '';
  } catch (error) {
    console.warn('Failed to read selected room ID from sessionStorage', error);
    return '';
  }
}

export function writeSelectedRoomId(id: string) {
  try {
    sessionStorage.setItem(selectedRoomKey(), id);
  } catch (error) {
    console.warn('Failed to save selected room ID to sessionStorage', error);
  }
}
