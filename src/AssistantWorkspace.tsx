import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ApprovalMode, Bootstrap } from '../shared/contracts';
import { t } from './i18n';
import { WorkbenchPane } from './workbench/WorkbenchPane';
import { Empty } from './components';
import { AssistantComposer } from './AssistantComposer';
import { AssistantHeader, AssistantTaskThread, AssistantWelcome } from './AssistantConversation';
import { useAssistantController } from './useAssistantController';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { ArrowRight, ArrowUp } from '@openai/apps-sdk-ui/components/Icon';
import './composer/home-composer.css';
import './composer/personal-context.css';
import './composer/home-context-bar.css';
import './assistant-conversation.css';

const WorkbenchPanel = lazy(() =>
  import('./WorkbenchPanel').then(m => ({ default: m.WorkbenchPanel })),
);

export type TaskComposition = {
  projectId?: string;
  id: string;
  prompt: string;
  factIds?: string[];
  agentIds: string[];
  draftFiles?: Array<{ name: string; content: string; mime: string }>;
};

type Props = {
  presentation?: 'desktop' | 'mobile';
  active?: boolean;
  connected?: boolean;
  headerActions?: ReactNode;
  navigation?: ReactNode;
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
};

export function AssistantWorkspace({
  presentation = 'desktop',
  active = true,
  connected = true,
  headerActions,
  navigation,
  data,
  taskId,
  composition,
  onRefresh,
  onCreateTask,
}: Props) {
  const mobile = presentation === 'mobile';
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [unread, setUnread] = useState(false);

  const ctrl = useAssistantController({
    mobile,
    connected,
    data,
    taskId,
    composition,
    onRefresh,
    onCreateTask,
    onTaskChanged: () => {
      followLatest.current = true;
      setUnread(false);
    },
  });

  useEffect(() => {
    if (!active) return;
    if (mobile) {
      if (followLatest.current) {
        const viewport = scrollRef.current;
        if (viewport) viewport.scrollTop = viewport.scrollHeight;
        setUnread(false);
      } else setUnread(true);
    } else
      endRef.current?.scrollIntoView({
        behavior:
          document.documentElement.dataset.motion === 'reduced' ||
          matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'auto'
            : 'smooth',
        block: 'end',
      });
  }, [
    ctrl.task?.messages.length,
    ctrl.task?.messages.at(-1)?.content,
    ctrl.task?.approvals.length,
    active,
  ]);

  const composer = (
    <AssistantComposer
      data={data}
      task={ctrl.task}
      taskId={taskId}
      project={ctrl.project}
      projectId={ctrl.projectId}
      mobile={mobile}
      connected={connected}
      example={ctrl.example}
      exampleRevision={ctrl.exampleRevision}
      working={ctrl.working}
      busy={ctrl.busy}
      controlsLocked={ctrl.controlsLocked}
      modelReady={ctrl.modelReady}
      configurationMissing={ctrl.configurationMissing}
      prompt={ctrl.prompt}
      error={ctrl.error}
      exampleNotice={ctrl.exampleNotice}
      connectorIds={ctrl.connectorIds}
      digitalTwinEnabled={ctrl.digitalTwinEnabled}
      approvalMode={ctrl.approvalMode}
      currentMode={ctrl.currentMode}
      currentConnectionId={ctrl.currentConnectionId}
      agentModels={ctrl.agentModels}
      attachments={ctrl.attachments}
      composerRef={ctrl.composerRef}
      onDismissExampleNotice={() => ctrl.setExampleNotice(false)}
      onReplacePrompt={ctrl.replacePrompt}
      onSetProjectId={ctrl.setProjectId}
      onSetConnectorIds={ctrl.setConnectorIds}
      onSetDigitalTwinEnabled={ctrl.setDigitalTwinEnabled}
      onSetAutomaticContext={ctrl.setAutomaticContext}
      onSetApprovalMode={ctrl.setApprovalMode}
      onUpdateTaskConfig={ctrl.updateTaskConfig}
      onChooseConnection={ctrl.chooseConnection}
      onChooseMode={ctrl.chooseMode}
      onSend={ctrl.send}
      onStop={() => ctrl.action('cancel')}
    />
  );

  return (
    <div
      className={`assistant-workspace ${mobile ? 'is-mobile' : ''} ${ctrl.panelOpen ? 'with-artifact' : ''} ${ctrl.task ? 'has-task' : 'is-home'}`}
    >
      {!ctrl.task && <div className="assistant-home-drag" aria-hidden="true" />}
      <div className="conversation-pane">
        {(ctrl.task || navigation) && (
          <AssistantHeader
            data={data}
            task={ctrl.task}
            mobile={mobile}
            navigation={navigation}
            headerActions={headerActions}
            onRefresh={onRefresh}
            onOpenArtifact={ctrl.openArtifact}
            onOpenWorkbench={ctrl.openWorkbench}
          />
        )}
        <div
          ref={scrollRef}
          className="conversation-scroll"
          onScroll={() => {
            if (!mobile) return;
            const element = scrollRef.current;
            if (element) {
              followLatest.current =
                element.scrollHeight - element.scrollTop - element.clientHeight < 80;
              if (followLatest.current) setUnread(false);
            }
          }}
        >
          {!ctrl.task ? (
            <AssistantWelcome
              data={data}
              mobile={mobile}
              busy={ctrl.busy}
              composer={composer}
              onDraftSuggestion={(suggestion, nextProjectId) => {
                ctrl.replacePrompt(
                  ctrl.prompt.trim() ? `${ctrl.prompt.trimEnd()}\n\n${suggestion}` : suggestion,
                );
                if (nextProjectId && !ctrl.prompt.trim()) ctrl.setProjectId(nextProjectId);
                requestAnimationFrame(() =>
                  ctrl.composerRef.current?.focus({ preventScroll: true }),
                );
              }}
            />
          ) : (
            <AssistantTaskThread
              data={data}
              task={ctrl.task}
              project={ctrl.project}
              taskArtifacts={ctrl.taskArtifacts}
              mobile={mobile}
              busy={ctrl.busy}
              example={ctrl.example}
              exampleRevision={ctrl.exampleRevision}
              financeReport={ctrl.financeReport}
              configurationMissing={ctrl.configurationMissing}
              onRefresh={onRefresh}
              onOpenEvent={ctrl.openEvent}
              onOpenArtifact={ctrl.openArtifact}
              onOpenWorkbench={ctrl.openWorkbench}
              onAction={ctrl.action}
              onReviseReply={content => {
                const quote = content.slice(0, 4000) + (content.length > 4000 ? '…' : '');
                ctrl.replacePrompt(
                  `${ctrl.prompt ? `${ctrl.prompt}\n\n` : ''}${t('请修改以下答复：', 'Please revise the following reply:')}\n${quote
                    .split('\n')
                    .map(line => `> ${line}`)
                    .join('\n')}\n\n${t('修改要求：', 'Requested changes: ')}`,
                );
                ctrl.composerRef.current?.focus({ preventScroll: true });
              }}
              endSlot={<div ref={endRef} />}
            />
          )}
        </div>
        {mobile && unread && (
          <Button
            color="secondary"
            variant="outline"
            className="mobile-latest"
            onClick={() => {
              followLatest.current = true;
              scrollRef.current?.scrollTo({
                top: scrollRef.current.scrollHeight,
                behavior: 'smooth',
              });
              setUnread(false);
            }}
          >
            {t('查看最新消息', 'Latest messages')}
            <ArrowUp />
          </Button>
        )}
        {ctrl.financeReport ? (
          <div className="finance-report-actions">
            <span>{t('本机财务摘要', 'Local finance summary')}</span>
            <ButtonLink href="#automations" color="secondary" variant="outline" pill={false}>
              {t('管理自动化', 'Manage automation')}
              <ArrowRight />
            </ButtonLink>
          </div>
        ) : (
          (ctrl.task || mobile) && composer
        )}
      </div>
      {ctrl.panelOpen && ctrl.task && (
        <WorkbenchPane
          presentation={mobile ? 'mobile' : 'desktop'}
          title={t('任务工作区', 'Task workspace')}
          onClose={ctrl.closeWorkbench}
        >
          <Suspense fallback={null}>
            <WorkbenchPanel
              data={data}
              task={ctrl.task}
              tab={ctrl.workbenchTab || 'files'}
              artifactId={ctrl.openArtifactId}
              eventId={ctrl.workbenchEventId}
              workflowSelection={ctrl.workflowSelection}
              onEvent={ctrl.openEvent}
              onTab={tab => {
                ctrl.setWorkbenchTab(tab);
                ctrl.setWorkflowSelection(undefined);
              }}
              onClose={ctrl.closeWorkbench}
              onArtifact={ctrl.openArtifact}
              onDirtyChange={ctrl.setArtifactDirty}
              onRefresh={onRefresh}
            />
          </Suspense>
        </WorkbenchPane>
      )}
      {taskId && !ctrl.task && (
        <div className="missing-task">
          <Empty
            title={t('找不到这个任务', 'Task not found')}
            description={t('它可能不属于当前本地空间。', 'It may belong to another workspace.')}
            action={
              <ButtonLink as="a" color="primary" href="#assistant">
                {t('回到助理', 'New chat')}
              </ButtonLink>
            }
          />
        </div>
      )}
    </div>
  );
}
