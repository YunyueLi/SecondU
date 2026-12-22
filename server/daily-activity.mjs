import brand from '../shared/brand.json' with { type: 'json' };

export function dailyActivity(store) {
  const showcase = store.meta('profile').demo;
  const rooms = new Map(store.list('agentRooms').map(room => [room.id, room])),
    sources = new Map(store.list('sources').map(source => [source.id, source]));
  const tasks = store
    .list('tasks')
    .filter(task => !showcase || !task.archived)
    .map(task => {
      const room = task.roomId && rooms.get(task.roomId),
        finished = [...task.events]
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
        app: `${brand.name}`,
        status: task.status,
        taskId: task.id,
        ...(room ? { roomId: room.id, roomTitle: room.title } : {}),
        sourceIds: [],
        demo: task.mode === 'demo',
      };
    });
  const notes = store
    .list('events')
    .filter(event => event.scope === 'note')
    .map(event => ({
      id: `activity-note-${event.id}`,
      kind: 'manual',
      lifeEventId: event.id,
      title: event.title,
      summary: event.description,
      date: event.date,
      ...(event.endDate ? { endDate: event.endDate } : {}),
      status: 'recorded',
      sourceIds: event.sourceIds,
      demo: !!event.sourceIds.length && event.sourceIds.every(id => sources.get(id)?.demo),
    }));
  return [...tasks, ...notes, ...store.list('dailyActivities')].sort((a, b) =>
    (b.startAt || b.date).localeCompare(a.startAt || a.date),
  );
}
