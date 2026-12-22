import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApprovalMode, Bootstrap, Task, TaskEvent } from '../shared/contracts';
import type { WorkflowSelection } from './agents/workflowModel';
import type { TaskComposition } from './AssistantWorkspace';
import { spaceStorageKey } from './space';
import { readComposerDrafts, saveComposerDrafts } from './composer/draft-storage.mjs';
import { useUnsavedChanges } from './useUnsavedChanges';
import { useAttachments } from './composer/attachments';
import { type WorkbenchTab } from './TaskWorkbench';
import { selectDigitalTwinContext } from './contextSelection';
import { t, useLocale } from './i18n';
import { write, messageOf } from './api';

export function useAssistantController({
  mobile,
  connected,
  data,
  taskId,
  composition,
  onRefresh,
  onCreateTask,
  onTaskChanged,
}: {
  mobile: boolean;
  connected: boolean;
  data: Bootstrap;
  taskId?: string;
  composition?: TaskComposition;
  onRefresh: () => Promise<void>;
  onCreateTask: (
    prompt: string,
    facts?: string[],
    agents?: string[],
    mode?: 'demo' | 'live',
    connectionId?: string,
    projectId?: string,
    attachmentIds?: string[],
    connectorIds?: string[],
    digitalTwinEnabled?: boolean,
    approvalMode?: ApprovalMode | null,
  ) => Promise<void>;
  onTaskChanged: () => void;
}) {
  const locale = useLocale();
  const draftsKey = spaceStorageKey(
    mobile ? 'secondu.mobile.shared-drafts' : 'secondu.desktop.shared-drafts',
  );
  const savedDrafts = useRef<Record<string, string>>(
    (() => {
      try {
        return readComposerDrafts(sessionStorage, draftsKey);
      } catch (storageError) {
        console.warn('Could not read composer drafts from sessionStorage:', storageError);
        return {};
      }
    })(),
  );
  const draftContext = useRef(taskId || 'new');
  const persistDraft = (key: string, value: string) => {
    savedDrafts.current[key] = value;
    try {
      saveComposerDrafts(sessionStorage, draftsKey, savedDrafts.current);
    } catch (storageError) {
      console.warn('Could not save composer drafts to sessionStorage:', storageError);
    }
  };

  const task = data.tasks.find(item => item.id === taskId);
  const financeReport = Boolean(task?.financeWeekly);
  const attachments = useAttachments({ contextKey: taskId || composition?.id || 'new' });
  const [prompt, setPrompt] = useState(() => savedDrafts.current[draftContext.current] || '');
  const promptRevision = useRef(0);
  function replacePrompt(value: string) {
    promptRevision.current += 1;
    setPrompt(value);
    persistDraft(draftContext.current, value);
  }

  const [mode, setMode] = useState<'demo' | 'live'>('live');
  const [connectionId, setConnectionId] = useState<string>();
  const [approvalMode, setApprovalMode] = useState<ApprovalMode | null>(null);
  const [connectorIds, setConnectorIds] = useState<string[]>([]);
  const [projectId, setProjectId] = useState<string>();
  const project = (data.projects || []).find(p => p.id === (task ? task.projectId : projectId));
  const [factIds, setFactIds] = useState<string[]>(() =>
    data.facts.filter(fact => fact.status === 'confirmed').map(fact => fact.id),
  );
  const [agentIds, setAgentIds] = useState<string[]>([]);
  const [automaticContext, setAutomaticContext] = useState(true);
  const [digitalTwinEnabled, setDigitalTwinEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  useUnsavedChanges({ unsaved: prompt.trim().length > 0, busy });
  const [error, setError] = useState('');
  const [exampleNotice, setExampleNotice] = useState(false);
  const [artifactDirty, setArtifactDirty] = useState(false);
  const [openArtifactId, setOpenArtifactId] = useState<string | undefined>();
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>();
  const [workbenchEventId, setWorkbenchEventId] = useState<string>();
  const [workflowSelection, setWorkflowSelection] = useState<WorkflowSelection>();
  const artifactOpenerRef = useRef<HTMLElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const initialTask = useRef(taskId);
  const appliedComposition = useRef<string | undefined>(undefined);

  const exampleRevision = !!task?.forkedFrom && (!!data.profile.demo || task.mode === 'demo');
  const working = !exampleRevision && (task?.status === 'running' || task?.status === 'queued');
  const currentMode = task?.mode || mode;
  const example = !!data.profile.demo || task?.mode === 'demo';
  const currentConnectionId = task ? task.connectionId : connectionId;
  const selectedConnection = currentConnectionId
    ? data.modelConnections?.find(item => item.id === currentConnectionId)
    : data.settings;
  const activeAgentIds = task?.agentIds ?? agentIds;
  const selectedAgents = useMemo(
    () => activeAgentIds.flatMap(id => data.agents.find(agent => agent.id === id) || []),
    [activeAgentIds, data.agents],
  );
  const agentModels = useMemo(
    () =>
      selectedAgents.map(agent => {
        const conn = agent.connectionId
          ? data.modelConnections?.find(item => item.id === agent.connectionId)
          : selectedConnection;
        return {
          id: agent.id,
          name: agent.name,
          model: conn?.model || t('连接已不可用', 'Connection unavailable'),
          connectionName: agent.connectionId
            ? data.modelConnections?.find(item => item.id === agent.connectionId)?.name ||
              t('连接已移除', 'Connection removed')
            : currentConnectionId
              ? t('本次任务模型', 'Task model')
              : t('默认连接', 'Default connection'),
          hasKey: !!conn?.hasKey,
        };
      }),
    [selectedAgents, data.modelConnections, selectedConnection, currentConnectionId, locale],
  );
  const modelReady = agentModels.length
    ? agentModels.every(agent => agent.hasKey)
    : !!selectedConnection?.hasKey;
  const configurationMissing =
    (mobile && !connected) ||
    (!example &&
      ((currentMode === 'live' && (!modelReady || !data.computer.codexAvailable)) ||
        (!!project && project.execution.status !== 'ready')));
  const artifact = data.artifacts.find(item => item.id === openArtifactId);
  const panelOpen = workbenchOpen && (!!artifact || !!workbenchTab);
  const taskArtifacts = useMemo(
    () =>
      data.artifacts.filter(
        item => item.taskId === task?.id && item.classification !== 'reply_snapshot',
      ),
    [data.artifacts, task?.id],
  );
  const controlsLocked =
    busy || working || task?.status === 'awaiting_approval' || (mobile && !connected);

  const panelOpenRef = useRef(panelOpen);
  panelOpenRef.current = panelOpen;
  const artifactDirtyRef = useRef(artifactDirty);
  artifactDirtyRef.current = artifactDirty;
  const openArtifactIdRef = useRef(openArtifactId);
  openArtifactIdRef.current = openArtifactId;

  const rememberWorkbenchOpener = useCallback(() => {
    if (panelOpenRef.current) return;
    const activeElement = document.activeElement;
    artifactOpenerRef.current =
      activeElement instanceof HTMLElement &&
      !activeElement.closest('[data-radix-popper-content-wrapper]')
        ? activeElement
        : document.querySelector<HTMLElement>('[data-task-resources-trigger]');
  }, []);

  const openWorkbench = useCallback(
    (tab: WorkbenchTab, selection?: WorkflowSelection) => {
      setWorkflowSelection(selection);
      rememberWorkbenchOpener();
      setWorkbenchOpen(true);
      setWorkbenchTab(tab);
      if (tab === 'activity') setWorkbenchEventId(undefined);
    },
    [rememberWorkbenchOpener],
  );

  const closeWorkbench = useCallback(() => {
    if (
      artifactDirtyRef.current &&
      !window.confirm(t('还有未保存的修改，仍然关闭？', 'You have unsaved changes. Close anyway?'))
    )
      return;
    setWorkbenchOpen(false);
    requestAnimationFrame(() => {
      if (artifactOpenerRef.current?.isConnected)
        artifactOpenerRef.current.focus({ preventScroll: true });
    });
  }, []);

  const openEvent = useCallback(
    (event: TaskEvent) => {
      openWorkbench('activity');
      setWorkbenchEventId(event.id);
    },
    [openWorkbench],
  );

  const openArtifact = useCallback(
    (id?: string) => {
      if (
        id !== openArtifactIdRef.current &&
        artifactDirtyRef.current &&
        !window.confirm(
          t('还有未保存的修改，仍然切换？', 'You have unsaved changes. Switch anyway?'),
        )
      )
        return;
      rememberWorkbenchOpener();
      setWorkbenchTab('files');
      setWorkbenchOpen(true);
      setOpenArtifactId(id);
    },
    [rememberWorkbenchOpener],
  );

  useEffect(() => {
    if (initialTask.current !== taskId) {
      draftContext.current = taskId || 'new';
      replacePrompt(savedDrafts.current[draftContext.current] || '');
      onTaskChanged();
      setError('');
      const nextTask = taskId ? data.tasks.find(item => item.id === taskId) : undefined;
      const nextArtifacts = nextTask
        ? data.artifacts.filter(
            item => item.taskId === nextTask.id && item.classification !== 'reply_snapshot',
          )
        : [];
      const shouldAutoOpenArtifact =
        !mobile &&
        typeof window !== 'undefined' &&
        window.innerWidth >= 1100 &&
        nextArtifacts.length > 0 &&
        !!nextTask?.messages.some(
          message =>
            message.role === 'assistant' &&
            (message.content.includes('右侧') || message.content.includes('right')),
        );
      if (shouldAutoOpenArtifact) {
        setOpenArtifactId(nextArtifacts[0].id);
        setWorkbenchTab('files');
        setWorkbenchOpen(true);
      } else {
        setOpenArtifactId(undefined);
        setWorkbenchTab(undefined);
        setWorkbenchOpen(false);
      }
      initialTask.current = taskId;
    }
  }, [taskId]);

  useEffect(() => {
    if (composition && !taskId && appliedComposition.current !== composition.id) {
      appliedComposition.current = composition.id;
      setProjectId(composition.projectId);
      setConnectorIds([]);
      setDigitalTwinEnabled(true);
      replacePrompt(composition.prompt);
      if (composition.draftFiles?.length)
        void attachments.addFiles(
          composition.draftFiles.map(
            file => new File([file.content], file.name, { type: file.mime }),
          ),
        );
      setFactIds(
        composition.factIds ?? data.facts.filter(f => f.status === 'confirmed').map(f => f.id),
      );
      setAutomaticContext(composition.factIds === undefined);
      setAgentIds(composition.agentIds);
      setError('');
      composerRef.current?.focus({ preventScroll: true });
    }
  }, [composition?.id, taskId]);

  async function send() {
    if (
      financeReport ||
      (!prompt.trim() && !attachments.items.length) ||
      busy ||
      attachments.busy ||
      attachments.hasErrors ||
      configurationMissing
    )
      return;
    if (example) {
      setExampleNotice(true);
      return;
    }
    const submittedRevision = promptRevision.current;
    const submittedContext = draftContext.current;
    const submittedAttachments = attachments.items.map(item => item.id);
    setBusy(true);
    setError('');
    try {
      if (task) {
        await write<Task>(`/tasks/${task.id}/message`, {
          content: prompt.trim(),
          attachmentIds: attachments.attachmentIds,
        });
        await onRefresh();
      } else {
        await onCreateTask(
          prompt.trim(),
          digitalTwinEnabled
            ? automaticContext
              ? selectDigitalTwinContext(data.facts, prompt)
              : factIds
            : [],
          agentIds,
          mode,
          connectionId,
          projectId,
          attachments.attachmentIds,
          connectorIds,
          digitalTwinEnabled,
          approvalMode,
        );
      }
      submittedAttachments.forEach(attachments.remove);
      persistDraft(submittedContext, '');
      if (promptRevision.current === submittedRevision) replacePrompt('');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const actionStateRef = useRef({ task, busy, financeReport, example, onRefresh });
  actionStateRef.current = { task, busy, financeReport, example, onRefresh };

  const action = useCallback(async (path: string, body?: unknown) => {
    const state = actionStateRef.current;
    if (!state.task || state.busy || state.financeReport) return;
    if (state.example) {
      setExampleNotice(true);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await write<Task>(`/tasks/${state.task.id}/${path}`, body);
      await state.onRefresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }, []);

  async function updateTaskConfig(body: Record<string, unknown>) {
    if (!task || controlsLocked) return false;
    setBusy(true);
    setError('');
    try {
      await write(`/tasks/${task.id}`, body, 'PUT');
      await onRefresh();
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function chooseConnection(id: string | undefined) {
    if (task) return updateTaskConfig({ connectionId: id || null });
    setConnectionId(id);
    setMode('live');
  }

  async function chooseMode(value: 'live' | 'demo') {
    if (example) return;
    if (task) {
      if (task.mode !== value) return updateTaskConfig({ mode: value });
      return;
    }
    setMode(value);
  }

  return {
    task,
    project,
    projectId,
    setProjectId,
    financeReport,
    attachments,
    prompt,
    replacePrompt,
    approvalMode,
    setApprovalMode,
    connectorIds,
    setConnectorIds,
    digitalTwinEnabled,
    setDigitalTwinEnabled,
    setAutomaticContext,
    busy,
    error,
    exampleNotice,
    setExampleNotice,
    setArtifactDirty,
    openArtifactId,
    workbenchTab,
    setWorkbenchTab,
    workbenchEventId,
    workflowSelection,
    setWorkflowSelection,
    composerRef,
    exampleRevision,
    working,
    currentMode,
    example,
    currentConnectionId,
    agentModels,
    modelReady,
    configurationMissing,
    panelOpen,
    taskArtifacts,
    controlsLocked,
    openWorkbench,
    closeWorkbench,
    openEvent,
    openArtifact,
    send,
    action,
    updateTaskConfig,
    chooseConnection,
    chooseMode,
  };
}
