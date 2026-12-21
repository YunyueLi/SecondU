import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AgentRoom, Bootstrap, Task, TaskEvent } from '../../shared/contracts';
import { t } from '../i18n';
import type { WorkbenchTab } from '../TaskWorkbench';
import type { RoomWorkbenchSelection } from './RoomWorkbenchPanel';
import type { WorkflowSelection } from './workflowModel';

export function useAgentRoomViewport({
  data,
  room,
  task,
  workflowReviewId,
  workspaceActive,
}: {
  data: Bootstrap;
  room?: AgentRoom;
  task?: Task;
  workflowReviewId?: string;
  workspaceActive: boolean;
}) {
  const [workbench, setWorkbench] = useState<RoomWorkbenchSelection>();
  const [workbenchVisible, setWorkbenchVisible] = useState(false);
  const workbenchOpener = useRef<HTMLElement | null>(null);
  const chatPosition = useRef(0);
  const previousPanelOpen = useRef(false);
  const [artifactDirty, setArtifactDirty] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const stickyBottom = useRef(true);
  const [newMessages, setNewMessages] = useState(false);

  const workbenchTask =
    workbenchVisible && workbench && workbench.roomId === room?.id
      ? data.tasks.find(item => item.id === workbench.taskId)
      : undefined;
  const panelOpen = !!workbenchTask;

  useLayoutEffect(() => {
    if (previousPanelOpen.current && !panelOpen && viewport.current)
      viewport.current.scrollTop = chatPosition.current;
    previousPanelOpen.current = panelOpen;
  }, [panelOpen]);

  useEffect(() => {
    stickyBottom.current = true;
    setNewMessages(false);
    requestAnimationFrame(() => {
      if (workspaceActive && viewport.current)
        viewport.current.scrollTop = viewport.current.scrollHeight;
    });
  }, [room?.id, workspaceActive]);

  useEffect(() => {
    if (!workspaceActive) return;
    if (stickyBottom.current) {
      requestAnimationFrame(() => {
        if (viewport.current) {
          const review = viewport.current.querySelector('.workflow-review');
          if (workflowReviewId && review)
            viewport.current.scrollTop +=
              review.getBoundingClientRect().top -
              viewport.current.getBoundingClientRect().top -
              16;
          else viewport.current.scrollTop = viewport.current.scrollHeight;
        }
      });
    } else setNewMessages(true);
  }, [
    room?.messages.length,
    task?.events.length,
    task?.approvals.length,
    workflowReviewId,
    workspaceActive,
  ]);

  function changeWorkbench(next: RoomWorkbenchSelection | undefined) {
    const leavingDocument =
      !next || next.taskId !== workbench?.taskId || next.artifactId !== workbench?.artifactId;
    if (
      leavingDocument &&
      artifactDirty &&
      !window.confirm(t('还有未保存的修改，仍然切换？', 'You have unsaved changes. Switch anyway?'))
    )
      return;
    if (next && !panelOpen) {
      chatPosition.current = viewport.current?.scrollTop ?? 0;
      const active = document.activeElement;
      workbenchOpener.current =
        active instanceof HTMLElement && !active.closest('[data-radix-popper-content-wrapper]')
          ? active
          : document.querySelector<HTMLElement>('[data-task-resources-trigger]');
    }
    if (leavingDocument) setArtifactDirty(false);
    setWorkbenchVisible(!!next);
    if (next) setWorkbench(next);
    else
      requestAnimationFrame(() => {
        if (viewport.current) viewport.current.scrollTop = chatPosition.current;
        if (workbenchOpener.current?.isConnected)
          workbenchOpener.current.focus({ preventScroll: true });
      });
  }

  function openWorkbench(
    target: Task,
    tab: WorkbenchTab = 'activity',
    event?: TaskEvent,
    workflowSelection?: WorkflowSelection,
  ) {
    if (room)
      changeWorkbench({
        ...(workbench?.taskId === target.id ? workbench : {}),
        roomId: room.id,
        taskId: target.id,
        tab,
        artifactId: tab === 'files' ? workbench?.artifactId : undefined,
        eventId: event?.id,
        workflowSelection,
      });
  }

  function onScroll() {
    const element = viewport.current;
    if (element) {
      stickyBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100;
      if (stickyBottom.current) setNewMessages(false);
    }
  }

  function onScrollToLatest() {
    stickyBottom.current = true;
    setNewMessages(false);
    viewport.current?.scrollTo({
      top: viewport.current.scrollHeight,
      behavior:
        document.documentElement.dataset.motion === 'reduced' ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
    });
  }

  return {
    viewport,
    stickyBottom,
    newMessages,
    workbench,
    setWorkbench,
    workbenchTask,
    panelOpen,
    setArtifactDirty,
    changeWorkbench,
    openWorkbench,
    onScroll,
    onScrollToLatest,
  };
}
