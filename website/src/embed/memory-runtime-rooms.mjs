import { clone, fail, id, pick, stamp, string, unavailable } from './memory-runtime-shared.mjs';

export function createTask(runtime, body) {
  const prompt = string(body.prompt, 'prompt', 200000),
    at = stamp();
  const task = {
    ...pick(body, ['title', 'projectId', 'connectionId', 'digitalTwinEnabled', 'approvalMode']),
    id: id('task'),
    title: body.title || prompt.slice(0, 80),
    prompt,
    mode: 'demo',
    status: 'queued',
    interaction: 'chat',
    createdAt: at,
    updatedAt: at,
    agentIds: runtime.refs(body.agentIds || [], 'agents'),
    contextFactIds: runtime.refs(body.contextFactIds || [], 'facts'),
    messages: [{ id: id('message'), role: 'user', content: prompt, createdAt: at }],
    events: [],
    artifactIds: [],
    approvals: [],
  };
  runtime.put('tasks', task);
  return clone(task);
}

export function refreshActivity(runtime) {
  const notes = (runtime.data.dailyActivities || []).filter(
    item => item.kind !== 'task' && item.kind !== 'room',
  );
  const tasks = runtime.data.tasks
    .filter(task => !task.archived)
    .map(task => {
      const room = task.roomId && runtime.get('agentRooms', task.roomId);
      const finished = [...task.events]
        .reverse()
        .find(event => ['completed', 'failed', 'cancelled', 'interrupted'].includes(event.type));
      return {
        id: `activity-task-${task.id}`,
        kind: room ? 'room' : 'task',
        title: task.title,
        summary: (
          task.messages.filter(message => message.role === 'user').at(-1)?.content || task.prompt
        ).slice(0, 1000),
        startAt: task.createdAt,
        ...(finished &&
        !['running', 'queued', 'awaiting_approval', 'needs_input'].includes(task.status)
          ? { endAt: finished.createdAt }
          : {}),
        app: 'SecondU',
        status: task.status,
        taskId: task.id,
        ...(room ? { roomId: room.id, roomTitle: room.title } : {}),
        sourceIds: [],
        demo: true,
      };
    });
  runtime.data.dailyActivities = [...tasks, ...notes].sort((a, b) =>
    (b.startAt || b.date).localeCompare(a.startAt || a.date),
  );
}

export function saveRoom(runtime, key, body) {
  const old = key ? runtime.require('agentRooms', key) : undefined;
  const active = old?.activeTaskId && runtime.get('tasks', old.activeTaskId);
  const configurationOnly =
    Object.keys(body).length &&
    Object.keys(body).every(key =>
      ['mode', 'digitalTwinEnabled', 'connectorIds', 'approvalMode'].includes(key),
    );
  if (
    active &&
    ['running', 'awaiting_approval', 'queued', 'needs_input'].includes(active.status) &&
    (!configurationOnly || !['queued', 'needs_input'].includes(active.status))
  )
    fail('会话还有待处理任务。', 409, 'room_busy');
  const value = { ...old, ...clone(body) },
    members = runtime.refs(value.agentIds || [], 'agents');
  const kind = value.kind || (members.length > 1 ? 'group' : 'direct');
  if (
    kind === 'direct'
      ? members.length !== 1
      : kind !== 'group' || members.length < 2 || members.length > 12
  )
    fail('请选择有效的会话成员。');
  if (value.team && (kind !== 'group' || !members.includes(value.team.leadAgentId)))
    fail('负责人必须来自当前成员。', 400, 'invalid_team_lead');
  const next = {
    ...pick(value, [
      'title',
      'projectId',
      'digitalTwinEnabled',
      'connectorIds',
      'approvalMode',
      'archived',
      'forkedFrom',
    ]),
    id: old?.id || id('room'),
    kind,
    agentIds: members,
    mode: 'demo',
    demo: true,
    createdAt: old?.createdAt || stamp(),
    updatedAt: stamp(),
    messages: old?.messages || [],
    taskIds: old?.taskIds || [],
  };
  next.title ||= members.map(member => runtime.require('agents', member).name).join('、');
  if (value.team) next.team = { leadAgentId: value.team.leadAgentId };
  if (old?.activeTaskId) next.activeTaskId = old.activeTaskId;
  if (next.projectId) runtime.require('projects', next.projectId);
  else delete next.projectId;
  return clone(runtime.put('agentRooms', next));
}

export function reviseTask(runtime, taskId, body) {
  string(body.requestId, 'requestId', 100);
  string(body.content, 'content', 200000);
  if (body.run !== false) unavailable();
  const receiptKey = `${taskId}:${body.requestId}`,
    fingerprint = JSON.stringify(pick(body, ['messageId', 'content', 'run']));
  const previous = runtime.receipts.get(receiptKey);
  if (previous) {
    if (previous.fingerprint !== fingerprint)
      fail('此请求已用于其他内容。', 409, 'revision_request_conflict');
    return { ...clone(previous.result), reused: true };
  }
  const original = runtime.require('tasks', taskId);
  if (['running', 'awaiting_approval'].includes(original.status))
    fail('请先停止当前执行。', 409, 'revision_task_active');
  const index = original.messages.findIndex(
    message => message.id === body.messageId && message.role === 'user',
  );
  if (index < 0) fail('原消息不存在。', 400, 'revision_message_scope');
  const at = stamp(),
    edited = {
      ...pick(original.messages[index], ['attachmentIds', 'recipientIds', 'replyToMessageId']),
      id: id('message'),
      role: 'user',
      content: body.content,
      createdAt: at,
    };
  const task = {
    ...pick(original, [
      'title',
      'projectId',
      'connectionId',
      'agentIds',
      'contextFactIds',
      'digitalTwinEnabled',
      'connectorIds',
      'contextRequest',
      'team',
      'interaction',
      'approvalMode',
    ]),
    id: id('task'),
    mode: 'demo',
    status: 'queued',
    prompt:
      original.messages.slice(0, index).find(message => message.role === 'user')?.content ||
      body.content,
    messages: [...clone(original.messages.slice(0, index)), edited],
    events: [],
    artifactIds: [],
    approvals: [],
    createdAt: at,
    updatedAt: at,
    forkedFrom: { taskId, messageId: body.messageId },
  };
  let room;
  Object.assign(task, pick(original, ['roomContext', 'replyContext']));
  if (original.roomId) {
    const source = runtime.require('agentRooms', original.roomId);
    const active = source.activeTaskId && runtime.get('tasks', source.activeTaskId);
    if (active && ['running', 'awaiting_approval'].includes(active.status))
      fail('会话仍在执行，请先停止。', 409, 'revision_room_active');
    const cut = source.messages.findIndex(
      message => message.taskId === taskId && message.taskMessageId === body.messageId,
    );
    if (cut < 0) fail('会话缺少原消息。', 409, 'revision_room_message_missing');
    let roster = original.agentIds;
    try {
      const recorded = JSON.parse(
        original.events.find(event => event.type === 'room')?.detail || '{}',
      );
      if (
        Array.isArray(recorded.agentIds) &&
        recorded.agentIds.length &&
        recorded.agentIds.every(key => runtime.get('agents', key))
      )
        roster = recorded.agentIds;
    } catch {
      /* Legacy examples may predate roster snapshots. */
    }
    if (!roster.length) roster = source.agentIds;
    room = {
      ...pick(source, ['title']),
      ...pick(original, [
        'mode',
        'projectId',
        'digitalTwinEnabled',
        'connectorIds',
        'team',
        'approvalMode',
      ]),
      kind: roster.length > 1 ? 'group' : 'direct',
      agentIds: [...roster],
      id: id('room'),
      demo: true,
      createdAt: at,
      updatedAt: at,
      messages: clone(source.messages.slice(0, cut)),
      taskIds: [],
      forkedFrom: { roomId: source.id, messageId: source.messages[cut].id },
    };
    for (const message of room.messages) if (message.taskId === taskId) message.taskId = task.id;
    room.messages.push({
      ...edited,
      id: `room-${edited.id}`,
      taskId: task.id,
      taskMessageId: edited.id,
      demo: true,
    });
    room.taskIds = [...new Set(room.messages.map(message => message.taskId).filter(Boolean))];
    room.activeTaskId = task.id;
    task.roomId = room.id;
    runtime.put('agentRooms', room);
  }
  runtime.put('tasks', task);
  original.revisionTaskIds = [...(original.revisionTaskIds || []), task.id];
  const result = { task, ...(room ? { room } : {}), reused: false };
  runtime.receipts.set(receiptKey, { fingerprint, result: clone(result) });
  return clone(result);
}
