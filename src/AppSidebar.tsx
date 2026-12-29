import { type RefObject, useMemo } from 'react';
import type { Bootstrap } from '../shared/contracts';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import {
  ArrowRight,
  CloseBold,
  Code,
  Compass,
  Desktop,
  Document,
  EyeOff,
  Plus,
  Settings,
  ShieldLock,
  Sun,
  User,
} from '@openai/apps-sdk-ui/components/Icon';
import { AgentsNavigation } from './AgentsNavigation';
import { FinanceNavigation } from './FinanceNavigation';
import { HitherMark } from './HitherMark';
import { HitherWordmark } from './HitherWordmark';
import { NavigationGroup } from './NavigationGroup';
import { NavigationPreferenceStatus } from './NavigationPreferences';
import { OptionalModulesMenu, type usePinnedOptionalModules } from './OptionalModulesNavigation';
import { RecentChats } from './RecentChats';
import { SidebarResizeHandle } from './SidebarResize';
import { UpdateIndicator } from './UpdateSettings';
import { UserAvatar } from './UserAvatar';
import { t } from './i18n';
import { useDeveloperMode } from './developerMode';
import { getAppNavigation, isOptionalWorkspace, type NavigationItem } from './navigation';
import { displayProfileName } from './profile';
import { useTwinVaultStatus } from './cognition/vault/useTwinVault';
import { useVaultRedact } from './cognition/vault/VaultRedactContext';

export function SidebarPanelIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </svg>
  );
}

type AppSidebarProps = {
  data: Bootstrap;
  workspaceRoute: { view: string; id?: string };
  desktopMode: boolean;
  narrowWindow: boolean;
  collapsed: boolean;
  sidebarHidden: boolean;
  rail: boolean;
  sidebarOpen: boolean;
  sidebarWidth: number;
  knowOpen: boolean;
  search: string;
  exploreDismissed: boolean;
  leavingExample: boolean;
  isCognition: boolean;
  navigationPreference: ReturnType<typeof usePinnedOptionalModules>;
  sidebarButtonRef: RefObject<HTMLButtonElement | null>;
  searchRef: RefObject<HTMLInputElement | null>;
  onToggleSidebar: () => void;
  onExpandSidebar: () => void;
  onSetSidebarWidth: (width: number) => void;
  onToggleKnowOpen: () => void;
  onSetSearch: (value: string) => void;
  onPrepareNewTask: () => void;
  onNavigate: (view: string, id?: string) => void;
  onRefresh: () => Promise<void>;
  onCreateProject: () => void;
  onOpenGuide: () => void;
  onDismissExplore: () => void;
  onSwitchSpace: () => Promise<void>;
};

export function AppSidebar({
  data,
  workspaceRoute,
  desktopMode,
  narrowWindow,
  collapsed,
  sidebarHidden,
  rail,
  sidebarOpen,
  sidebarWidth,
  knowOpen,
  search,
  exploreDismissed,
  leavingExample,
  isCognition,
  navigationPreference,
  sidebarButtonRef,
  searchRef,
  onToggleSidebar,
  onExpandSidebar,
  onSetSidebarWidth,
  onToggleKnowOpen,
  onSetSearch,
  onPrepareNewTask,
  onNavigate,
  onRefresh,
  onCreateProject,
  onOpenGuide,
  onDismissExplore,
  onSwitchSpace,
}: AppSidebarProps) {
  const navigation = getAppNavigation();
  const cognitionNav = navigation.cognition;
  const { pinned } = navigationPreference;
  const [developerMode] = useDeveloperMode();
  const { status: vaultStatus } = useTwinVaultStatus(!data.profile.demo);
  const { redacted, toggleRedacted } = useVaultRedact();
  const hideExploreCard = exploreDismissed || Boolean(!data.profile.demo && vaultStatus?.connected);

  const visibleOwnerName = redacted ? t('用户', 'Owner') : displayProfileName(data.profile);

  const sidebarData = useMemo<Bootstrap>(() => {
    if (!redacted) return data;
    return {
      ...data,
      tasks: data.tasks.map((task, idx) => ({
        ...task,
        title: t(`对话 ${idx + 1}`, `Chat ${idx + 1}`),
        prompt: '',
      })),
      agentRooms: data.agentRooms.map((room, idx) => ({
        ...room,
        title: t(`群聊 ${idx + 1}`, `Room ${idx + 1}`),
      })),
    };
  }, [data, redacted]);

  const navLink = ({ id, label, Icon }: NavigationItem) => (
    <ButtonLink
      as="a"
      key={id}
      href={`#${id}`}
      title={rail ? label : undefined}
      aria-label={label}
      color="secondary"
      variant="ghost"
      size="lg"
      pill={false}
      className="nav-item"
      data-nav-id={id}
      aria-current={workspaceRoute.view === id ? 'page' : undefined}
      data-selected={workspaceRoute.view === id ? '' : undefined}
    >
      <Icon />
      <span>{label}</span>
    </ButtonLink>
  );

  return (
    <>
      <aside
        id="main-navigation-sidebar"
        className={`app-sidebar ${sidebarOpen ? 'is-open' : ''}`}
        aria-label={t('主导航', 'Main navigation')}
        inert={sidebarHidden || (narrowWindow && !sidebarOpen)}
      >
        {desktopMode && <div className="desktop-sidebar-drag" aria-hidden="true" />}
        <div className="sidebar-brand">
          {!rail && (
            <a href="#assistant" className="brand">
              <span className="brand-symbol">
                <HitherMark />
              </span>
              <HitherWordmark />
            </a>
          )}
          {(!desktopMode || narrowWindow) && (
            <Button
              ref={sidebarButtonRef}
              color="secondary"
              variant="ghost"
              uniform
              className="sidebar-toggle"
              aria-controls="main-navigation-sidebar"
              aria-label={rail ? t('展开导航', 'Open sidebar') : t('收起导航', 'Close sidebar')}
              title={rail ? t('展开导航', 'Open sidebar') : t('收起导航', 'Close sidebar')}
              aria-expanded={!rail}
              onClick={onToggleSidebar}
            >
              {rail ? (
                <span className="rail-brand-switch">
                  <span className="rail-brand-mark">
                    <HitherMark />
                  </span>
                  <span className="rail-panel-icon">
                    <SidebarPanelIcon />
                  </span>
                </span>
              ) : (
                <SidebarPanelIcon />
              )}
            </Button>
          )}
        </div>

        <div className="sidebar-scroll-body">
          <nav className="main-navigation" aria-label={t('工作区', 'Workspace')}>
            <Button
              color="secondary"
              variant="ghost"
              size="lg"
              pill={false}
              className="new-task-button"
              data-nav-id="new-chat"
              selected={workspaceRoute.view === 'assistant'}
              aria-current={workspaceRoute.view === 'assistant' ? 'page' : undefined}
              title={rail ? navigation.newChat.label : undefined}
              aria-label={navigation.newChat.label}
              aria-keyshortcuts="Meta+K Control+K"
              onClick={onPrepareNewTask}
            >
              <navigation.newChat.Icon />
              <span>{navigation.newChat.label}</span>
              {!rail && <kbd className="new-chat-shortcut">⌘ K</kbd>}
            </Button>
            {rail ? (
              <Menu>
                <Menu.Trigger>
                  <Button
                    color="secondary"
                    variant="ghost"
                    size="lg"
                    className="nav-item"
                    selected={isCognition}
                    aria-label={navigation.digitalTwin.label}
                    title={navigation.digitalTwin.label}
                  >
                    <navigation.digitalTwin.Icon />
                  </Button>
                </Menu.Trigger>
                <Menu.Content side="right" align="start" minWidth={180}>
                  {cognitionNav.map(item => (
                    <Menu.Item key={item.id} onSelect={() => onNavigate(item.id)}>
                      <item.Icon />
                      {item.label}
                    </Menu.Item>
                  ))}
                </Menu.Content>
              </Menu>
            ) : (
              <NavigationGroup
                label={navigation.digitalTwin.label}
                Icon={navigation.digitalTwin.Icon}
                active={isCognition}
                expanded={knowOpen}
                onToggle={onToggleKnowOpen}
              >
                {cognitionNav.map(item => (
                  <ButtonLink
                    as="a"
                    key={item.id}
                    color="secondary"
                    variant="ghost"
                    size="md"
                    pill={false}
                    href={`#${item.id}`}
                    className="nav-item"
                    data-nav-id={item.id}
                    aria-current={workspaceRoute.view === item.id ? 'page' : undefined}
                    data-selected={workspaceRoute.view === item.id ? '' : undefined}
                  >
                    <item.Icon />
                    <span>{item.label}</span>
                  </ButtonLink>
                ))}
              </NavigationGroup>
            )}
            {navigation.optionalWorkspaces
              .filter(
                item =>
                  pinned.includes(item.id) ||
                  (['finance', 'agents'].includes(item.id) && workspaceRoute.view === item.id),
              )
              .map(item =>
                item.id === 'finance' ? (
                  <FinanceNavigation
                    key={item.id}
                    active={workspaceRoute.view === 'finance'}
                    section={workspaceRoute.id}
                    presentation={rail ? 'rail' : 'desktop'}
                  />
                ) : item.id === 'agents' ? (
                  <AgentsNavigation
                    key={item.id}
                    active={workspaceRoute.view === 'agents'}
                    section={workspaceRoute.id}
                    presentation={rail ? 'rail' : 'desktop'}
                  />
                ) : (
                  navLink(item)
                ),
              )}
            {navigation.workspaces.filter(item => !isOptionalWorkspace(item.id)).map(navLink)}
            <OptionalModulesMenu workspace={workspaceRoute.view} rail={rail} />
          </nav>
          {rail ? (
            navLink(navigation.projects)
          ) : (
            <section className="sidebar-projects" aria-label={navigation.projects.label}>
              <div className="sidebar-projects-header">
                <a href="#projects">{navigation.projects.label}</a>
                <Button
                  color="secondary"
                  variant="ghost"
                  uniform
                  size="sm"
                  aria-label={t('新建项目', 'New project')}
                  onClick={onCreateProject}
                >
                  <Plus />
                </Button>
              </div>
              {(data.projects || [])
                .filter(p => !p.archived)
                .slice(0, 4)
                .map((p, idx) => {
                  const projectLabel = redacted
                    ? t(`工作区 ${idx + 1}`, `Workspace ${idx + 1}`)
                    : p.name;
                  return (
                    <a
                      className="sidebar-project-link"
                      href={`#projects/${p.id}`}
                      title={projectLabel}
                      key={p.id}
                      aria-current={
                        workspaceRoute.view === 'projects' && workspaceRoute.id === p.id
                          ? 'page'
                          : undefined
                      }
                    >
                      <navigation.projects.Icon />
                      <span>{projectLabel}</span>
                    </a>
                  );
                })}
              {!(data.projects || []).some(p => !p.archived) ? (
                <button className="sidebar-project-link" onClick={onCreateProject}>
                  <navigation.projects.Icon />
                  <span>{t('添加文件夹或仓库', 'Add a folder or repository')}</span>
                </button>
              ) : (
                (data.projects || []).filter(p => !p.archived).length > 4 && (
                  <a href="#projects" className="sidebar-project-more">
                    {t('所有项目', 'All projects')}
                  </a>
                )
              )}
            </section>
          )}
          {rail ? (
            <Button
              color="secondary"
              variant="ghost"
              uniform
              aria-label={navigation.search.label}
              title={navigation.search.label}
              onClick={() => {
                onExpandSidebar();
                requestAnimationFrame(() => searchRef.current?.focus());
              }}
            >
              <navigation.search.Icon />
            </Button>
          ) : (
            <div className="task-navigation">
              <div className="sidebar-section-label">{navigation.recentChats}</div>
              {(data.tasks.some(task => !task.archived) ||
                data.agentRooms.some(room => !room.archived)) && (
                <Input
                  ref={searchRef}
                  size="sm"
                  variant="soft"
                  startAdornment={<navigation.search.Icon />}
                  aria-label={navigation.search.label}
                  placeholder={navigation.search.label}
                  value={search}
                  onChange={event => onSetSearch(event.target.value)}
                />
              )}
              <RecentChats
                data={sidebarData}
                query={search}
                view={workspaceRoute.view}
                id={workspaceRoute.id}
                onRefresh={onRefresh}
              />
            </div>
          )}
        </div>
        <div className="sidebar-bottom">
          {!hideExploreCard &&
            (rail ? (
              <Button
                color="secondary"
                variant="ghost"
                size="sm"
                className="sidebar-explore"
                aria-label={t('探索 SecondU', 'Explore SecondU')}
                onClick={onOpenGuide}
              >
                <HitherMark />
              </Button>
            ) : (
              <div className="sidebar-explore-card">
                <Button
                  className="explore-dismiss"
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  uniform
                  aria-label={t('收起介绍卡片', 'Dismiss introduction card')}
                  onClick={onDismissExplore}
                >
                  <CloseBold />
                </Button>
                <strong>{t('完善个人资料', 'Set up your profile')}</strong>
                <p>
                  {t(
                    '补充背景与偏好，提升协作准确度。',
                    'Add background and preferences for more accurate assistance.',
                  )}
                </p>
                <Button color="secondary" variant="outline" size="sm" onClick={onOpenGuide}>
                  {t('探索 SecondU', 'Explore SecondU')}
                  <ArrowRight />
                </Button>
              </div>
            ))}
          <NavigationPreferenceStatus state={navigationPreference} rail={rail} />
          <Button
            color="secondary"
            variant="ghost"
            size={rail ? 'lg' : 'md'}
            uniform={rail}
            pill={false}
            className={`nav-item sidebar-redact-btn${redacted ? ' is-redacted' : ''}`}
            data-nav-id="global-redact"
            aria-pressed={redacted}
            aria-label={
              redacted
                ? t('全局脱敏已开启（点击关闭）', 'Global Redact on (click to turn off)')
                : t('一键全局脱敏', 'One-click Global Redact')
            }
            title={
              redacted
                ? t(
                    '全局脱敏已开启：隐藏全站隐私与姓名（点击关闭）',
                    'Global Redact active (click to turn off)',
                  )
                : t(
                    '一键全局脱敏：录屏或截图时隐藏全站隐私',
                    'Enable Global Redact for screen sharing',
                  )
            }
            onClick={toggleRedacted}
          >
            {redacted ? <ShieldLock /> : <EyeOff />}
            {!rail && (
              <span>
                {redacted ? t('全局脱敏中', 'Redact on') : t('全局脱敏', 'Global redact')}
              </span>
            )}
          </Button>
          <div className="profile-update-row">
            <Menu>
              <Menu.Trigger>
                <button
                  type="button"
                  className="profile-trigger"
                  aria-label={t(
                    `${visibleOwnerName}的个人菜单`,
                    `${visibleOwnerName} profile menu`,
                  )}
                  title={rail ? t('个人菜单', 'Profile menu') : undefined}
                >
                  <UserAvatar size={33} />
                  {!rail && (
                    <span className="profile-copy">
                      <strong>{visibleOwnerName}</strong>
                      <small>
                        {data.profile.demo
                          ? t('示例空间', 'Demo workspace')
                          : t('个人空间', 'Personal workspace')}
                      </small>
                    </span>
                  )}
                </button>
              </Menu.Trigger>
              <Menu.Content side="top" align="start" minWidth={240}>
                <div className="profile-menu-heading">
                  <strong>{visibleOwnerName}</strong>
                  <span>
                    {data.profile.demo
                      ? t('虚构资料演示', 'Fictional sample data')
                      : t('本地个人空间', 'Local workspace')}
                  </span>
                </div>
                <Menu.Item onSelect={() => onNavigate('settings', 'personal')}>
                  <User />
                  {t('个人资料', 'Profile')}
                </Menu.Item>
                <Menu.Item onSelect={() => onNavigate('settings', 'appearance')}>
                  <Sun />
                  {t('外观与个性化', 'Appearance')}
                </Menu.Item>
                <Menu.Item onSelect={() => onNavigate('settings', 'general')}>
                  <Settings />
                  {t('设置', 'Settings')}
                </Menu.Item>
                <Menu.Item disabled={leavingExample} onSelect={() => void onSwitchSpace()}>
                  <Compass />
                  {data.profile.demo
                    ? t('退出示例', 'Exit example')
                    : t('查看示例', 'View example')}
                </Menu.Item>
                <Menu.Separator />
                <Menu.Item onSelect={() => onNavigate('settings', 'computer')}>
                  <Desktop />
                  {t('我的电脑', 'My computer')}
                  <span className="menu-online">
                    {data.computer.status === 'online' ? t('在线', 'Online') : t('离线', 'Offline')}
                  </span>
                </Menu.Item>
                {developerMode && (
                  <>
                    <Menu.Separator />
                    <Menu.Item onSelect={() => onNavigate('development')}>
                      <Document />
                      {t('构建过程与开发记录', 'Development history')}
                    </Menu.Item>
                    <Menu.Item onSelect={() => onNavigate('components')}>
                      <Code />
                      {t('组件与设计规范', 'Design system')}
                    </Menu.Item>
                  </>
                )}
              </Menu.Content>
            </Menu>
            <UpdateIndicator compact={rail} />
          </div>
        </div>
      </aside>
      {!collapsed && !narrowWindow && (
        <SidebarResizeHandle width={sidebarWidth} onChange={onSetSidebarWidth} />
      )}
    </>
  );
}
