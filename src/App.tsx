import { cloneElement, useCallback, useMemo, useRef, useState } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { ArrowRight, ArrowRotateCw } from '@openai/apps-sdk-ui/components/Icon';
import { getAppNavigation } from './navigation';
import { usePinnedOptionalModules } from './OptionalModulesNavigation';
import { useDesktopFrame } from './useDesktopFrame';
import { UserAvatarContext } from './UserAvatar';
import { StartupScreen } from './StartupScreen';
import { useSidebarWidth } from './SidebarResize';
import { t, useLocale } from './i18n';
import { PageNavigationContext } from './components';
import { AppSidebar, SidebarPanelIcon } from './AppSidebar';
import { AppWorkspaceRoutes } from './AppWorkspaceRoutes';
import { navigate, useAppShell } from './useAppShell';

export function App() {
  const locale = useLocale();
  const desktopFrame = useDesktopFrame();
  const navigation = getAppNavigation();
  const navigationPreference = usePinnedOptionalModules();
  const sidebarSize = useSidebarWidth();
  const shell = useAppShell();
  const [navigationSlots, setNavigationSlots] = useState(0);
  const registerPageNavigation = useCallback(() => {
    setNavigationSlots(value => value + 1);
    return () => setNavigationSlots(value => value - 1);
  }, []);
  const retainedAssistantRoute = useRef<{ view: string; id?: string }>({ view: 'assistant' });
  const sidebarButton = useRef<HTMLButtonElement>(null);
  const shellSidebarButton = useRef<HTMLButtonElement>(null);

  const desktopMode = desktopFrame.native;
  const toggleSidebar = useCallback(() => {
    if (shell.narrowWindow) {
      shell.setSidebarOpen(!shell.sidebarOpen);
      requestAnimationFrame(() => {
        (shell.sidebarOpen
          ? shell.mobileSidebarButton.current || shell.fallbackSidebarButton.current
          : sidebarButton.current
        )?.focus({ preventScroll: true });
      });
      return;
    }
    shell.setSidebarCollapsed(current => !current);
    requestAnimationFrame(() => {
      (desktopMode ? shellSidebarButton : sidebarButton).current?.focus({ preventScroll: true });
    });
  }, [
    desktopMode,
    shell.narrowWindow,
    shell.sidebarOpen,
    shell.setSidebarOpen,
    shell.setSidebarCollapsed,
    shell.mobileSidebarButton,
    shell.fallbackSidebarButton,
  ]);

  const narrowNavigation = useMemo(
    () =>
      shell.narrowWindow ? (
        <Button
          ref={shell.mobileSidebarButton}
          color="secondary"
          variant="ghost"
          uniform
          className="workspace-navigation-button"
          aria-controls="main-navigation-sidebar"
          aria-expanded={shell.sidebarOpen}
          aria-label={t('展开导航', 'Open sidebar')}
          title={t('展开导航', 'Open sidebar')}
          onClick={toggleSidebar}
        >
          <SidebarPanelIcon />
        </Button>
      ) : null,
    [shell.narrowWindow, shell.sidebarOpen, shell.mobileSidebarButton, toggleSidebar, locale],
  );

  const pageNavigationValue = useMemo(
    () =>
      shell.narrowWindow ? { button: narrowNavigation, register: registerPageNavigation } : null,
    [shell.narrowWindow, narrowNavigation, registerPageNavigation],
  );

  if (shell.starting && !shell.data)
    return (
      <StartupScreen
        phase="bootstrap"
        appearance={shell.appearance}
        desktop={desktopFrame.native}
      />
    );
  if (!shell.data)
    return (
      <StartupScreen
        phase="bootstrap"
        appearance={shell.appearance}
        state="error"
        error={shell.error}
        retrying={shell.refreshing}
        onRetry={shell.manualRefresh}
        desktop={desktopFrame.native}
      />
    );

  const data = shell.data;
  const workspaceRoute = shell.route.view === 'settings' ? shell.previousWorkspace : shell.route;
  const currentTask = data.tasks.find(task => task.id === workspaceRoute.id);
  const isCognition =
    navigation.cognition.some(item => item.id === workspaceRoute.view) ||
    workspaceRoute.view === 'sources';
  const collapsed = shell.sidebarCollapsed && !shell.narrowWindow;
  const sidebarHidden = desktopMode && collapsed;
  const rail = !desktopMode && collapsed;

  const chatView = workspaceRoute.view === 'assistant' || workspaceRoute.view === 'task';
  const assistantActive = chatView && !currentTask?.remoteExecution;
  if (assistantActive) retainedAssistantRoute.current = workspaceRoute;
  const assistantRoute = retainedAssistantRoute.current;

  return (
    <UserAvatarContext.Provider value={data.profile.avatarImage}>
      <div
        className={`app-shell ${desktopMode ? 'desktop-mode' : ''} ${collapsed ? 'sidebar-collapsed' : ''} view-${workspaceRoute.view}`}
        data-window-fullscreen={desktopMode ? desktopFrame.fullscreen : undefined}
        style={shell.narrowWindow ? undefined : sidebarSize.style}
      >
        <a
          className="skip-link"
          href="#main-workspace"
          onClick={event => {
            event.preventDefault();
            document.getElementById('main-workspace')?.focus();
          }}
        >
          {t('跳到主内容', 'Skip to content')}
        </a>
        {desktopMode && !shell.narrowWindow && (
          <div className="shell-sidebar-drag" aria-hidden="true" />
        )}
        {shell.sidebarOpen && (
          <button
            className="sidebar-backdrop"
            aria-label={t('关闭导航', 'Close sidebar')}
            onClick={toggleSidebar}
          />
        )}
        <AppSidebar
          data={data}
          workspaceRoute={workspaceRoute}
          desktopMode={desktopMode}
          narrowWindow={shell.narrowWindow}
          collapsed={collapsed}
          sidebarHidden={sidebarHidden}
          rail={rail}
          sidebarOpen={shell.sidebarOpen}
          sidebarWidth={sidebarSize.width}
          knowOpen={shell.knowOpen}
          search={shell.search}
          exploreDismissed={shell.exploreDismissed}
          leavingExample={shell.leavingExample}
          isCognition={isCognition}
          navigationPreference={navigationPreference}
          sidebarButtonRef={sidebarButton}
          searchRef={shell.searchRef}
          onToggleSidebar={toggleSidebar}
          onExpandSidebar={() => shell.setSidebarCollapsed(false)}
          onSetSidebarWidth={sidebarSize.setWidth}
          onToggleKnowOpen={() =>
            shell.setKnowOpen(current => {
              try {
                localStorage.setItem('hither.digitalTwinOpen', String(!current));
              } catch (storageError) {
                console.warn('Could not persist digital twin group state:', storageError);
              }
              return !current;
            })
          }
          onSetSearch={shell.setSearch}
          onPrepareNewTask={() => void shell.prepareTask('')}
          onNavigate={navigate}
          onRefresh={shell.refresh}
          onCreateProject={() => shell.setCreatingProject(true)}
          onOpenGuide={() => shell.setGuideOpen(true)}
          onDismissExplore={shell.dismissExplore}
          onSwitchSpace={shell.switchSpace}
        />
        <div className="app-workspace" inert={shell.narrowWindow && shell.sidebarOpen}>
          {shell.narrowWindow && navigationSlots === 0 && (
            <header className="app-topbar app-navigation-fallback">
              <div className="row">
                {narrowNavigation &&
                  cloneElement(narrowNavigation, { ref: shell.fallbackSidebarButton })}
                <span className="topbar-title">{shell.viewTitles[workspaceRoute.view]}</span>
              </div>
              {workspaceRoute.view === 'building' && (
                <ButtonLink
                  as="a"
                  href="#self"
                  className="app-topbar-action"
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  aria-label={t('查看完整画像', 'View full profile')}
                >
                  {t('查看画像', 'Profile')}
                  <ArrowRight />
                </ButtonLink>
              )}
            </header>
          )}
          {shell.error && (
            <div className="connection-error">
              <Alert
                color="danger"
                variant="soft"
                title={t('与本机的连接中断', 'Connection lost')}
                description={t(
                  '正在显示上一次载入的内容。恢复连接后会自动更新。',
                  'Showing the last saved view. It will refresh when the connection returns.',
                )}
                actions={
                  <Button
                    color="secondary"
                    variant="outline"
                    size="sm"
                    loading={shell.refreshing}
                    onClick={shell.manualRefresh}
                  >
                    <ArrowRotateCw />
                    {t('重试', 'Retry')}
                  </Button>
                }
              />
            </div>
          )}
          {shell.actionError && (
            <div className="connection-error">
              <Alert
                color="danger"
                variant="soft"
                title={t('任务操作没有完成', 'Task action failed')}
                description={shell.actionError}
                actions={
                  <Button
                    color="secondary"
                    variant="ghost"
                    size="sm"
                    onClick={() => shell.setActionError('')}
                  >
                    {t('关闭提示', 'Dismiss')}
                  </Button>
                }
              />
            </div>
          )}
          <PageNavigationContext.Provider value={pageNavigationValue}>
            <AppWorkspaceRoutes
              data={data}
              route={shell.route}
              workspaceRoute={workspaceRoute}
              assistantRoute={assistantRoute}
              previousWorkspace={shell.previousWorkspace}
              currentTask={currentTask}
              chatView={chatView}
              assistantActive={assistantActive}
              isCognition={isCognition}
              narrowWindow={shell.narrowWindow}
              composition={shell.composition}
              appearance={shell.appearance}
              appearanceStatus={shell.appearanceStatus}
              theme={shell.theme}
              guideOpen={shell.guideOpen}
              creatingProject={shell.creatingProject}
              onRefresh={shell.refresh}
              onCreateTask={shell.createTask}
              onPrepareTask={shell.prepareTask}
              onPrepareFinanceQuestion={shell.prepareFinanceQuestion}
              onNavigate={navigate}
              onTheme={shell.setTheme}
              onAppearance={shell.updateAppearance}
              onSetGuideOpen={shell.setGuideOpen}
              onSetCreatingProject={shell.setCreatingProject}
            />
          </PageNavigationContext.Provider>
        </div>
        {/* Apply the native no-drag region after workspace drag surfaces. */}
        {!shell.narrowWindow && desktopMode && (
          <Button
            ref={shellSidebarButton}
            color="secondary"
            variant="ghost"
            uniform
            pill={false}
            className="shell-sidebar-toggle"
            aria-controls="main-navigation-sidebar"
            aria-label={
              sidebarHidden ? t('展开导航', 'Open sidebar') : t('收起导航', 'Close sidebar')
            }
            title={sidebarHidden ? t('展开导航', 'Open sidebar') : t('收起导航', 'Close sidebar')}
            aria-expanded={!sidebarHidden}
            onClick={toggleSidebar}
          >
            <SidebarPanelIcon />
          </Button>
        )}
      </div>
    </UserAvatarContext.Provider>
  );
}
