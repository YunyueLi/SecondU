/// <reference path="../../../src/desktop.d.ts" />
import React, { lazy, Suspense, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { AppsSDKUIProvider } from '@openai/apps-sdk-ui/components/AppsSDKUIProvider';
import { App } from '../../../src/App';
import { ErrorBoundary } from '../../../src/components';
import { setLocale, getLocale, subscribeLocale } from '../../../src/i18n';
import {
  syncExampleLanguage,
  exampleDownloadName,
  exampleChatRoute,
  exampleDecisionRoute,
  setWebsiteThemePreference,
} from './api';
import { isDecisionExampleTask } from '../../../shared/demo-decision.mjs';
import { isProductRoute } from '../product-navigation';
import { replaceExampleRoute } from './navigation.mjs';
import { scrollableWithin } from './scroll.mjs';
import { installFinancePresentation } from './finance-presentation';
import './finance-presentation.css';
import '../../../src/styles.css';
import '../../../src/desktop-refinement.css';
import '../../../src/composer/conversation-composer.css';
import '../../../src/agents/conversation-bubbles.css';
import '../../../src/design-system/page-layout.css';
import './standalone.css';
import '../../../src/mobile/mobile.css';

const query = new URLSearchParams(location.search);
const mobile = query.get('surface') === 'mobile';
document.body.classList.toggle('mobile-root', mobile);
const MobileSurface = lazy(() =>
  import('../../../src/mobile/MobileApp').then(module => ({ default: module.MobileApp })),
);
const standalone = parent === window;
const stopFinancePresentation = installFinancePresentation(window);
addEventListener('pagehide', stopFinancePresentation, { once: true });
let expanded = standalone;
let standalonePreference: 'light' | 'dark' | 'system' =
  query.get('theme') === 'dark' ? 'dark' : query.get('theme') === 'light' ? 'light' : 'system';
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
let activeTheme =
  standalonePreference === 'system'
    ? systemTheme.matches
      ? 'dark'
      : 'light'
    : standalonePreference;
systemTheme.addEventListener('change', () => {
  if (standalone && standalonePreference === 'system') {
    activeTheme = systemTheme.matches ? 'dark' : 'light';
    applyTheme();
  }
});
function applyTheme() {
  if (document.documentElement.dataset.theme !== activeTheme)
    document.documentElement.dataset.theme = activeTheme;
  document.documentElement.style.colorScheme = activeTheme;
}
function syncLanguage(value: 'zh' | 'en') {
  const nextSpace = value === 'en' ? 'demo-us-v1' : 'demo-cn-v1';
  const url = new URL(location.href),
    previous = url.searchParams.get('space');
  url.searchParams.set('space', nextSpace);
  url.searchParams.set('lang', value);
  history.replaceState(null, '', url);
  syncExampleLanguage(value);
  if (mobile) {
    if (!location.hash) replaceExampleRoute(window, 'new');
    return;
  }
  if (
    location.hash === '#example-decision' ||
    isDecisionExampleTask(location.hash.replace(/^#task\//, ''))
  )
    replaceExampleRoute(window, exampleDecisionRoute(value));
  else if (!location.hash) replaceExampleRoute(window, 'assistant');
  else if (
    location.hash === '#example-chat' ||
    (previous !== nextSpace && /^#(?:task|agents|projects|artifacts)\//.test(location.hash))
  )
    replaceExampleRoute(window, exampleChatRoute(value));
}
function applyLanguage(value: 'zh' | 'en') {
  syncLanguage(value);
  setLocale(value === 'en' ? 'en' : 'zh-CN');
}
applyTheme();
applyLanguage(query.get('lang') === 'en' ? 'en' : 'zh');
subscribeLocale(() => syncLanguage(getLocale() === 'en' ? 'en' : 'zh'));
// The product's appearance effect remains intact; the website owns this frame's theme.
const themeObserver = new MutationObserver(applyTheme);
themeObserver.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
function StandaloneExample() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale),
    english = locale === 'en';
  if (mobile)
    return (
      <div className="website-mobile-product">
        <Suspense
          fallback={
            <div role="status" className="website-mobile-loading">
              {english ? 'Opening SecondU…' : '正在打开 SecondU…'}
            </div>
          }
        >
          <MobileSurface />
        </Suspense>
      </div>
    );
  return (
    <div className="website-standalone-example">
      <nav
        className="website-example-navigation"
        aria-label={english ? 'Example navigation' : '示例导航'}
      >
        <a href={`../?lang=${english ? 'en' : 'zh'}`}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path d="m10 5-7 7 7 7M3 12h18" />
          </svg>
          {english ? 'SecondU home' : '返回官网'}
        </a>
        <span>{english ? 'Explore the example workspace' : '探索示例空间'}</span>
        <a
          href="https://github.com/YunyueLi/SecondU/releases/latest"
          target="_blank"
          rel="noopener noreferrer"
        >
          {english ? 'Download for desktop' : '下载桌面版'}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
          </svg>
        </a>
      </nav>
      <div className="website-standalone-product">
        <App />
      </div>
    </div>
  );
}
let started = false;
let buildingPreviewTimer: ReturnType<typeof setInterval> | undefined;
function setBuildingPreview(playing: boolean) {
  clearInterval(buildingPreviewTimer);
  buildingPreviewTimer = undefined;
  const portrait = document.querySelector<HTMLButtonElement>('.twin-portrait figcaption > button');
  const label = portrait?.getAttribute('aria-label') || '';
  if (
    portrait &&
    ((playing && /^(恢复|Resume)/.test(label)) || (!playing && /^(暂停|Pause)/.test(label)))
  )
    portrait.click();
  if (!playing || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  buildingPreviewTimer = setInterval(() => {
    const items = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.material-gallery-indicator'),
    );
    const current = items.findIndex(item => item.getAttribute('aria-current') === 'true');
    if (items.length) items[(current + 1) % items.length].click();
  }, 4200);
}
function startProduct() {
  if (started) return;
  started = true;
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <AppsSDKUIProvider linkComponent="a">
        <ErrorBoundary>{standalone ? <StandaloneExample /> : <App />}</ErrorBoundary>
      </AppsSDKUIProvider>
    </React.StrictMode>,
  );
}
window.addEventListener('message', event => {
  if (
    !standalone &&
    query.get('presentation') === 'building' &&
    event.source === parent &&
    event.origin === location.origin &&
    event.data?.type === 'secondu-building-preview'
  ) {
    setBuildingPreview(event.data.playing === true);
    return;
  }
  if (
    standalone &&
    event.source === window &&
    event.origin === location.origin &&
    event.data?.type === 'secondu-example-preferences'
  ) {
    const value = event.data;
    if (value.theme === 'dark' || value.theme === 'light' || value.theme === 'system') {
      standalonePreference = value.theme;
      setWebsiteThemePreference(value.theme);
      activeTheme =
        value.theme === 'system' ? (systemTheme.matches ? 'dark' : 'light') : value.theme;
      applyTheme();
    }
    if (value.language === 'zh' || value.language === 'en') applyLanguage(value.language);
    return;
  }
  if (
    event.source !== parent ||
    event.origin !== location.origin ||
    event.data?.type !== 'secondu-website-example'
  )
    return;
  const value = event.data;
  if (typeof value.expanded === 'boolean') expanded = value.expanded;
  if (['light', 'dark', 'system'].includes(value.themePreference))
    setWebsiteThemePreference(value.themePreference);
  if (value.theme === 'light' || value.theme === 'dark') {
    activeTheme = value.theme;
    applyTheme();
  }
  if (value.language === 'zh' || value.language === 'en') applyLanguage(value.language);
  if (isProductRoute(value.route))
    replaceExampleRoute(
      window,
      value.route === 'example-chat'
        ? exampleChatRoute()
        : value.route === 'example-decision'
          ? exampleDecisionRoute()
          : value.route,
    );
  // The first API read must see the host's preference, not the product's
  // default system theme. Later messages update this same mounted instance.
  startProduct();
  // The host also sends initialization on iframe load. A requested acknowledgement
  // recovers a missed initial announcement without polling or remounting drafts.
  if (value.requestReady === true)
    parent.postMessage({ type: 'secondu-example-ready' }, location.origin);
});
addEventListener(
  'click',
  event => {
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    const name = link && exampleDownloadName(link.href);
    if (link && name) link.download = name;
  },
  { capture: true },
);
addEventListener('keydown', event => {
  // Product dialogs and workbench panels receive Escape first (document phase).
  if (!standalone && expanded && event.key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault();
    parent.postMessage({ type: 'secondu-example-collapse' }, location.origin);
  }
});
function takeOverExample() {
  if (!standalone) parent.postMessage({ type: 'secondu-example-interaction' }, location.origin);
}
addEventListener('pointerdown', takeOverExample);
addEventListener('keydown', takeOverExample);
function continuePage(deltaY: number) {
  parent.postMessage(
    { type: 'secondu-example-scroll', deltaY: Math.max(-1000, Math.min(1000, deltaY)) },
    location.origin,
  );
}
addEventListener(
  'wheel',
  event => {
    if (standalone || expanded || event.ctrlKey || event.metaKey) return;
    if (
      (event.target as Element | null)?.closest(
        '.workbench-surface,[role=dialog],textarea,[contenteditable=true]',
      ) &&
      scrollableWithin(event.target, event.deltaY)
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    continuePage(event.deltaY);
  },
  { passive: false, capture: true },
);
let touchY: number | undefined;
addEventListener(
  'touchstart',
  event => {
    touchY = event.touches.length === 1 ? event.touches[0].clientY : undefined;
  },
  { passive: true },
);
addEventListener(
  'touchmove',
  event => {
    if (standalone || expanded || touchY === undefined || event.touches.length !== 1) return;
    const next = event.touches[0].clientY,
      deltaY = touchY - next;
    touchY = next;
    if (
      (event.target as Element | null)?.closest(
        '.workbench-surface,[role=dialog],textarea,[contenteditable=true]',
      ) &&
      scrollableWithin(event.target, deltaY)
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    continuePage(deltaY);
  },
  { passive: false, capture: true },
);
addEventListener(
  'touchend',
  () => {
    touchY = undefined;
  },
  { passive: true },
);
// Files open on user input. Opening one on load would focus the real workbench
// and scroll the host page away from its hero before the visitor takes over.
if (standalone) {
  setWebsiteThemePreference(standalonePreference);
  startProduct();
}
parent.postMessage({ type: 'secondu-example-ready' }, location.origin);
