import { lazy, Suspense } from 'react';
import type { ApprovalMode, Bootstrap, Task } from '../shared/contracts';
import type { Appearance, AppearanceStatus } from './appearance';
import type { FinanceQuestion } from './finance/FinanceWorkspace';
import type { Theme } from './SettingsWorkspace';
import { AssistantWorkspace, type TaskComposition } from './AssistantWorkspace';
import { WorkspaceVisibility } from './shared/WorkspaceVisibility';
import { Dialog, PageNavigation } from './components';
import { t } from './i18n';

const RemoteTaskWorkspace = lazy(() =>
  import('./remote/RemoteTaskWorkspace').then(m => ({ default: m.RemoteTaskWorkspace })),
);
const ProjectWorkspace = lazy(() =>
  import('./ProjectWorkspace').then(m => ({ default: m.ProjectWorkspace })),
);
const ProjectEditor = lazy(() =>
  import('./ProjectWorkspace').then(m => ({ default: m.ProjectEditor })),
);
const AgentWorkspace = lazy(() =>
  import('./agents/AgentWorkspace').then(m => ({ default: m.AgentWorkspace })),
);
const ArtifactWorkspace = lazy(() =>
  import('./ArtifactWorkspace').then(m => ({ default: m.ArtifactWorkspace })),
);
const FinanceWorkspace = lazy(() =>
  import('./finance/FinanceWorkspace').then(m => ({ default: m.FinanceWorkspace })),
);
const AutomationWorkspace = lazy(() =>
  import('./AutomationWorkspace').then(m => ({ default: m.AutomationWorkspace })),
);
const ComponentCatalogue = lazy(() =>
  import('./ComponentCatalogue').then(m => ({ default: m.ComponentCatalogue })),
);
const DevelopmentWorkspace = lazy(() =>
  import('./development/DevelopmentWorkspace').then(m => ({ default: m.DevelopmentWorkspace })),
);
const DeviceSimulator = lazy(() =>
  import('./DeviceSimulator').then(m => ({ default: m.DeviceSimulator })),
);
const CognitionWorkspace = lazy(() =>
  import('./cognition/CognitionWorkspace').then(m => ({ default: m.CognitionWorkspace })),
);
const SettingsWorkspace = lazy(() =>
  import('./SettingsWorkspace').then(m => ({ default: m.SettingsWorkspace })),
);
const ProductGuide = lazy(() =>
  import('./onboarding/ProductGuide').then(m => ({ default: m.ProductGuide })),
);
const AppGraphLab = lazy(() => import('./AppGraphLab').then(m => ({ default: m.AppGraphLab })));

type RouteState = { view: string; id?: string };

export function AppWorkspaceRoutes({
  data,
  route,
  workspaceRoute,
  assistantRoute,
  previousWorkspace,
  currentTask,
  chatView,
  assistantActive,
  isCognition,
  narrowWindow,
  composition,
  appearance,
  appearanceStatus,
  theme,
  guideOpen,
  creatingProject,
  onRefresh,
  onCreateTask,
  onPrepareTask,
  onPrepareFinanceQuestion,
  onNavigate,
  onTheme,
  onAppearance,
  onSetGuideOpen,
  onSetCreatingProject,
}: {
  data: Bootstrap;
  route: RouteState;
  workspaceRoute: RouteState;
  assistantRoute: RouteState;
  previousWorkspace: RouteState;
  currentTask?: Task;
  chatView: boolean;
  assistantActive: boolean;
  isCognition: boolean;
  narrowWindow: boolean;
  composition?: TaskComposition;
  appearance: Appearance;
  appearanceStatus: AppearanceStatus;
  theme: Theme;
  guideOpen: boolean;
  creatingProject: boolean;
  onRefresh: () => Promise<void>;
  onCreateTask: (
    prompt: string,
    contextFactIds?: string[],
    agentIds?: string[],
    mode?: 'demo' | 'live',
    connectionId?: string,
    projectId?: string,
    attachmentIds?: string[],
    connectorIds?: string[],
    digitalTwinEnabled?: boolean,
    approvalMode?: ApprovalMode | null,
  ) => Promise<void>;
  onPrepareTask: (
    prompt: string,
    contextFactIds?: string[],
    agentIds?: string[],
    projectId?: string,
  ) => Promise<void>;
  onPrepareFinanceQuestion: (question: FinanceQuestion) => void;
  onNavigate: (view: string, id?: string) => void;
  onTheme: (theme: Theme) => void;
  onAppearance: (patch: Partial<Appearance>) => void;
  onSetGuideOpen: (open: boolean) => void;
  onSetCreatingProject: (open: boolean) => void;
}) {
  const isImmersive = [
    'agents',
    'conversations',
    'voice-timeline',
    'relationships',
    'settings',
    'graph-lab',
  ].includes(workspaceRoute.view);
  return (
    <>
      <main
        id="main-workspace"
        tabIndex={-1}
        className={`main-workspace ${chatView ? 'assistant-main' : ''} ${isImmersive ? 'immersive-main' : ''}`}
      >
        <Suspense fallback={null}>
          {chatView && currentTask?.remoteExecution && (
            <RemoteTaskWorkspace
              task={currentTask}
              onRefresh={onRefresh}
              navigation={narrowWindow ? <PageNavigation /> : undefined}
            />
          )}
        </Suspense>
        <WorkspaceVisibility.Provider value={assistantActive}>
          <div className="assistant-chat-host" hidden={!assistantActive}>
            <AssistantWorkspace
              active={assistantActive}
              navigation={narrowWindow && assistantActive ? <PageNavigation /> : undefined}
              data={data}
              composition={composition}
              taskId={assistantRoute.view === 'task' ? assistantRoute.id : undefined}
              onRefresh={onRefresh}
              onCreateTask={onCreateTask}
            />
          </div>
        </WorkspaceVisibility.Provider>
        {!chatView && (
          <div
            key={workspaceRoute.view}
            className={`workspace-view-stage${isImmersive ? ' is-immersive' : ''}`}
          >
            <Suspense fallback={null}>
              {workspaceRoute.view === 'projects' && (
                <ProjectWorkspace
                  key={workspaceRoute.id || 'all'}
                  data={data}
                  id={workspaceRoute.id}
                  onRefresh={onRefresh}
                  onChat={id => void onPrepareTask('', undefined, [], id)}
                />
              )}
              {workspaceRoute.view === 'agents' && (
                <AgentWorkspace
                  navigation={narrowWindow ? <PageNavigation /> : undefined}
                  data={data}
                  initialRoomId={workspaceRoute.id}
                  onRefresh={onRefresh}
                  onTask={id => onNavigate('task', id)}
                />
              )}
              {workspaceRoute.view === 'artifacts' && (
                <ArtifactWorkspace data={data} id={workspaceRoute.id} onRefresh={onRefresh} />
              )}
              {workspaceRoute.view === 'finance' && (
                <FinanceWorkspace
                  section={workspaceRoute.id}
                  onNavigate={(section: string) => onNavigate('finance', section)}
                  presentation="desktop"
                  onAsk={onPrepareFinanceQuestion}
                />
              )}
              {workspaceRoute.view === 'automations' && (
                <AutomationWorkspace
                  initialTemplate={workspaceRoute.id}
                  data={data}
                  onRefresh={onRefresh}
                  onTask={id => onNavigate('task', id)}
                />
              )}
              {workspaceRoute.view === 'components' && (
                <ComponentCatalogue appearance={appearance} />
              )}
              {workspaceRoute.view === 'development' && (
                <DevelopmentWorkspace onExplore={() => onSetGuideOpen(true)} />
              )}
              {workspaceRoute.view === 'devices' && <DeviceSimulator />}
              {workspaceRoute.view === 'graph-lab' && <AppGraphLab />}
              {isCognition && (
                <CognitionWorkspace
                  view={workspaceRoute.view}
                  data={data}
                  onRefresh={onRefresh}
                  onCreateTask={onPrepareTask}
                  showBuildingProfileLink={!narrowWindow}
                />
              )}
            </Suspense>
          </div>
        )}
      </main>
      <Suspense fallback={null}>
        {guideOpen && (
          <ProductGuide
            onClose={() => onSetGuideOpen(false)}
            onNavigate={view => {
              onSetGuideOpen(false);
              onNavigate(view);
            }}
          />
        )}
        {creatingProject && (
          <ProjectEditor
            onClose={() => onSetCreatingProject(false)}
            onSaved={async project => {
              await onRefresh();
              onSetCreatingProject(false);
              onNavigate('projects', project.id);
            }}
          />
        )}
        {route.view === 'settings' && (
          <Dialog
            title={t('设置', 'Settings')}
            className="settings-dialog"
            onClose={() => onNavigate(previousWorkspace.view, previousWorkspace.id)}
          >
            <SettingsWorkspace
              data={data}
              onRefresh={onRefresh}
              theme={theme}
              onTheme={onTheme}
              initialCategory={route.id}
              appearance={appearance}
              appearanceStatus={appearanceStatus}
              onAppearance={onAppearance}
            />
          </Dialog>
        )}
      </Suspense>
    </>
  );
}
