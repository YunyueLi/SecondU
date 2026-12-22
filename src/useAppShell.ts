import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApprovalMode, Bootstrap, Task } from '../shared/contracts';
import type { FinanceQuestion } from './finance/FinanceWorkspace';
import type { TaskComposition } from './AssistantWorkspace';
import type { Theme } from './SettingsWorkspace';
import { getAppNavigation } from './navigation';
import { financeSection } from './finance-navigation-model.mjs';
import { useUnsavedChanges } from './useUnsavedChanges';
import { brand } from './brand';
import { useAppearance } from './appearance';
import { enterLocalSpace } from './LocalSpaces';
import { currentSpace, exampleSpaceForLocale, PERSONAL_SPACE } from './space';
import { useArtwork } from './artwork';
import { createStartupRequest, StartupTimeoutError } from './startupRequest';
import { t, useLocale } from './i18n';
import { fetchConditional, write, messageOf, type ConditionalResult } from './api';
import { hasSeenProductGuide } from './onboarding/guideStorage';

export const getViewTitles = (): Record<string, string> => {
  const navigation = getAppNavigation();
  return {
    development: t('构建过程', 'Building SecondU'),
    devices: t('随身 SecondU', 'SecondU on your devices'),
    assistant: 'SecondU',
    task: t('对话', 'Conversations'),
    settings: t('设置', 'Settings'),
    components: t('组件目录', 'Component library'),
    sources: t('资料来源', 'Sources'),
    'graph-lab': t('图谱实验', 'Graph playground'),
    ...Object.fromEntries(
      [...navigation.workspaces, navigation.projects, ...navigation.cognition].map(item => [
        item.id,
        item.label,
      ]),
    ),
  };
};

export function routeNow() {
  const [raw, id] = location.hash.slice(1).split('?')[0].split('/');
  return {
    view: getViewTitles()[raw] ? raw : 'assistant',
    id: raw === 'finance' ? financeSection(id) : id,
  };
}

export const navigate = (view: string, id?: string) => {
  location.hash = id ? `${view}/${id}` : view;
};

export function useAppShell() {
  const locale = useLocale();
  useEffect(() => {
    void window.hitherDesktop?.setLanguage?.(locale).catch(err => {
      console.warn('Could not sync language to desktop shell:', err);
    });
  }, [locale]);

  const viewTitles = getViewTitles();
  const [data, setData] = useState<Bootstrap | null>(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [starting, setStarting] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [appearance, updateAppearance, appearanceStatus] = useAppearance();
  useUnsavedChanges({ unsaved: appearanceStatus.pendingChanges, busy: appearanceStatus.saving });

  const customArtwork = useArtwork();
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--hither-custom-artwork',
      customArtwork.url ? `url("${customArtwork.url}")` : 'none',
    );
    document.documentElement.style.setProperty('--hither-artwork-ink', customArtwork.ink);
  }, [customArtwork.url, customArtwork.ink]);

  const [guideOpen, setGuideOpen] = useState(() => !hasSeenProductGuide() && !location.hash);
  const [leavingExample, setLeavingExample] = useState(false);
  const [exploreDismissed, setExploreDismissed] = useState(() => {
    try {
      return localStorage.getItem('hither.exploreDismissed') === 'true';
    } catch {
      return false;
    }
  });
  const dismissExplore = () => {
    setExploreDismissed(true);
    try {
      localStorage.setItem('hither.exploreDismissed', 'true');
    } catch (storageError) {
      console.warn('Could not persist explore dismissal:', storageError);
    }
  };
  const [creatingProject, setCreatingProject] = useState(false);
  const [composition, setComposition] = useState<TaskComposition>();
  const [narrowWindow, setNarrowWindow] = useState(() => matchMedia('(max-width:800px)').matches);
  const [route, setRoute] = useState(routeNow);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('hither.sidebarCollapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [knowOpen, setKnowOpen] = useState(() => {
    try {
      return localStorage.getItem('hither.digitalTwinOpen') === 'true';
    } catch {
      return false;
    }
  });
  const [search, setSearch] = useState('');
  const previousWorkspace = useRef<{ view: string; id?: string }>(
    route.view === 'settings' ? { view: 'assistant' } : route,
  );
  useEffect(() => {
    if (route.view !== 'settings') previousWorkspace.current = route;
  }, [route]);

  const theme = appearance.theme;
  const setTheme = (nextTheme: Theme) => updateAppearance({ theme: nextTheme });
  const sequence = useRef(0);
  const mounted = useRef(true);
  const bootstrapEtag = useRef<string | undefined>(undefined);
  const bootstrapSpace = useRef(currentSpace());
  const pendingRefresh = useRef<ReturnType<
    typeof createStartupRequest<ConditionalResult<Bootstrap>>
  > | null>(null);
  const mobileSidebarButton = useRef<HTMLButtonElement>(null);
  const fallbackSidebarButton = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const seq = ++sequence.current;
    pendingRefresh.current?.abort();
    const space = currentSpace();
    if (space !== bootstrapSpace.current) {
      bootstrapSpace.current = space;
      bootstrapEtag.current = undefined;
    }
    const request = createStartupRequest(signal =>
      fetchConditional<Bootstrap>('/bootstrap', bootstrapEtag.current, { signal }),
    );
    pendingRefresh.current = request;
    try {
      const result = await request.promise;
      if (mounted.current && seq === sequence.current) {
        bootstrapEtag.current = result.etag;
        if (!result.notModified) {
          setData(result.data);
        }
        setError('');
      }
    } catch (e) {
      if (!mounted.current || seq !== sequence.current) return;
      const message =
        e instanceof StartupTimeoutError
          ? t(
              '本机服务响应超时，请重试。',
              'The local service took too long to respond. Please try again.',
            )
          : messageOf(e);
      setError(message);
      throw e;
    } finally {
      if (pendingRefresh.current === request) pendingRefresh.current = null;
      if (mounted.current && seq === sequence.current) setStarting(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh().catch(err => {
      console.warn('Initial bootstrap refresh failed:', err);
    });
    return () => {
      mounted.current = false;
      ++sequence.current;
      pendingRefresh.current?.abort();
      pendingRefresh.current = null;
    };
  }, [refresh]);

  useEffect(() => {
    if (!data) return;
    const delay = data.tasks.some(task => task.status === 'running' || task.status === 'queued')
      ? 1200
      : 10000;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => void poll(), delay);
    };
    const poll = async () => {
      if (disposed) return;
      if (!document.hidden)
        await refresh().catch(err => {
          console.warn('Background bootstrap poll failed:', err);
        });
      if (!disposed) schedule();
    };
    schedule();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [
    refresh,
    !!data,
    data?.tasks.some(task => task.status === 'running' || task.status === 'queued'),
  ]);

  useEffect(() => {
    const update = () => {
      setRoute(routeNow());
      setSidebarOpen(false);
    };
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    const media = matchMedia('(max-width:800px)');
    const update = () => {
      setNarrowWindow(media.matches);
      if (!media.matches) setSidebarOpen(false);
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('hither.sidebarCollapsed', String(sidebarCollapsed));
    } catch (storageError) {
      console.warn('Could not persist sidebar state:', storageError);
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    document.title =
      route.view === 'assistant' ? brand.name : `${viewTitles[route.view]} — ${brand.name}`;
  }, [route.view, locale]);

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    };
    apply();
    try {
      localStorage.setItem('hither.theme', theme);
    } catch (storageError) {
      console.warn('Could not persist theme preference:', storageError);
    }
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  async function prepareTask(
    prompt: string,
    contextFactIds?: string[],
    agentIds: string[] = [],
    projectId?: string,
  ) {
    setComposition({
      id: crypto.randomUUID(),
      prompt,
      factIds: contextFactIds,
      agentIds,
      projectId,
    });
    navigate('assistant');
  }

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        void prepareTask('');
      }
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setSidebarCollapsed(false);
        setSidebarOpen(narrowWindow);
        requestAnimationFrame(() => searchRef.current?.focus());
      }
      if (event.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false);
        requestAnimationFrame(() =>
          (mobileSidebarButton.current || fallbackSidebarButton.current)?.focus({
            preventScroll: true,
          }),
        );
      }
    };
    addEventListener('keydown', shortcut);
    return () => removeEventListener('keydown', shortcut);
  }, [sidebarOpen, narrowWindow]);

  async function createTask(
    prompt: string,
    contextFactIds?: string[],
    agentIds: string[] = [],
    mode: 'demo' | 'live' = 'live',
    connectionId?: string,
    projectId?: string,
    attachmentIds?: string[],
    connectorIds?: string[],
    digitalTwinEnabled?: boolean,
    approvalMode?: ApprovalMode | null,
  ) {
    if (data?.profile.demo) return;
    const selectedFacts =
      contextFactIds ??
      data?.facts.filter(fact => fact.status === 'confirmed').map(fact => fact.id) ??
      [];
    setActionError('');
    try {
      const task = await write<Task>('/tasks', {
        prompt,
        contextFactIds: selectedFacts,
        agentIds,
        mode,
        connectionId,
        projectId,
        attachmentIds,
        connectorIds,
        digitalTwinEnabled,
        approvalMode,
      });
      await refresh();
      navigate('task', task.id);
      try {
        await write<Task>(`/tasks/${task.id}/run`);
      } finally {
        await refresh();
      }
    } catch (e) {
      setActionError(messageOf(e));
      throw e;
    }
  }

  const prepareFinanceQuestion = (question: FinanceQuestion) => {
    setComposition({
      id: crypto.randomUUID(),
      prompt: question.prompt,
      factIds: [],
      agentIds: [],
      draftFiles: [{ ...question.snapshot, mime: 'application/json' }],
    });
    navigate('assistant');
  };

  async function manualRefresh() {
    setRefreshing(true);
    try {
      await refresh();
    } catch (err) {
      console.warn('Manual bootstrap refresh failed:', err);
    } finally {
      setRefreshing(false);
    }
  }

  async function switchSpace() {
    setLeavingExample(true);
    setActionError('');
    try {
      await enterLocalSpace(data?.profile.demo ? PERSONAL_SPACE : exampleSpaceForLocale(locale));
    } catch (switchError) {
      setActionError(messageOf(switchError));
      setLeavingExample(false);
    }
  }

  return {
    viewTitles,
    data,
    error,
    actionError,
    setActionError,
    starting,
    refreshing,
    appearance,
    updateAppearance,
    appearanceStatus,
    theme,
    setTheme,
    guideOpen,
    setGuideOpen,
    leavingExample,
    exploreDismissed,
    dismissExplore,
    creatingProject,
    setCreatingProject,
    composition,
    narrowWindow,
    route,
    previousWorkspace: previousWorkspace.current,
    sidebarCollapsed,
    setSidebarCollapsed,
    sidebarOpen,
    setSidebarOpen,
    knowOpen,
    setKnowOpen,
    search,
    setSearch,
    mobileSidebarButton,
    fallbackSidebarButton,
    searchRef,
    refresh,
    manualRefresh,
    createTask,
    prepareTask,
    prepareFinanceQuestion,
    switchSpace,
  };
}
