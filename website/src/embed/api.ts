import { getLocale, t } from '../../../src/i18n';
import { createWebsiteExample, loadWebsiteDevelopment, type ExampleLanguage } from './fixture';
import { ExampleRuntime, ExampleError } from './memory-runtime.mjs';
import type { Bootstrap } from '../../../shared/contracts';
import type { TwinProactiveSettings } from '../../../shared/twin-building';
import { decisionExampleTaskId } from '../../../shared/demo-decision.mjs';

const stores = new Map<ExampleLanguage, ExampleRuntime>();
const developmentLoads = new Map<ExampleLanguage, Promise<void>>();
const downloads = new Map<string, string>();
const downloadNames = new Map<string, string>();
const exportContents = new Map<string, string>();
export const exampleDownloadName = (url: string) => downloadNames.get(url);
const language = (): ExampleLanguage => (getLocale() === 'en' ? 'en' : 'zh');
const runtime = (lang = language()) => {
  if (!stores.has(lang)) {
    const example = new ExampleRuntime(createWebsiteExample(lang));
    // Website presentation only: these two capabilities are visible from arrival.
    example.response('/settings/navigation', 'PUT', {
      migrate: { pinned: ['agents', 'finance'], financeExpanded: false, agentsExpanded: false },
    });
    stores.set(lang, example);
  }
  return stores.get(lang)!;
};
let lastBootstrap: Bootstrap | undefined;
let websiteThemePreference: 'light' | 'dark' | 'system' = 'system';
export function setWebsiteThemePreference(value: 'light' | 'dark' | 'system') {
  websiteThemePreference = value;
}
export function exampleChatRoute(lang = language()) {
  return `task/${runtime(lang).chooseChat()}`;
}
export function exampleDecisionRoute(lang = language()) {
  return `task/${decisionExampleTaskId(lang)}`;
}
export function syncExampleLanguage(next: ExampleLanguage) {
  const target = runtime(next);
  if (lastBootstrap) Object.assign(lastBootstrap, structuredClone(target.data));
}
export class APIError extends Error {
  rawMessage: string;
  constructor(
    message: string,
    public status = 403,
    public code = 'website_demo_only',
  ) {
    super(message);
    this.rawMessage = message;
  }
}
const unavailable = () =>
  new APIError(
    t(
      '官网示例保留本页修改。实际执行、连接账户和访问本机文件，请使用桌面版。',
      'Changes remain in this page. Use the desktop app to run tasks, connect accounts or access local files.',
    ),
    403,
    'showcase_read_only',
  );
export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : unavailable().message;

// Replaces only the website build's API. There is intentionally no fetch fallback.
export async function api<T>(
  path: string,
  init: RequestInit = {},
  _originalSpace = false,
): Promise<T> {
  if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  try {
    // Only the two public example namespaces may share this language-switched view.
    path = path.replace(/^\/spaces\/(?:demo-cn-v1|demo-us-v1)(?=\/)/, '');
    const method = (init.method || 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
    const requestedLanguage = language(),
      target = runtime(requestedLanguage);
    if (method === 'GET' && path.startsWith('/development/')) {
      let pending = developmentLoads.get(requestedLanguage);
      if (!pending) {
        pending = loadWebsiteDevelopment(requestedLanguage)
          .then(responses => target.loadDevelopmentResponses(responses))
          .catch(error => {
            developmentLoads.delete(requestedLanguage);
            throw error;
          });
        developmentLoads.set(requestedLanguage, pending);
      }
      await pending;
      if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    }
    const value = await target.response(path, method, body);
    if (path === '/bootstrap') lastBootstrap = value as Bootstrap;
    if (
      path === '/settings/appearance' &&
      method === 'PUT' &&
      ['light', 'dark', 'system'].includes(body.theme)
    )
      websiteThemePreference = body.theme;
    if (path === '/settings/appearance' && value && typeof value === 'object')
      Object.assign(value, { language: getLocale(), theme: websiteThemePreference });
    if (path === '/settings/appearance' && method === 'PUT')
      parent.postMessage(
        {
          type: 'secondu-example-preferences',
          ...(['light', 'dark', 'system'].includes(body.theme) ? { theme: body.theme } : {}),
          ...(['zh-CN', 'en'].includes(body.language)
            ? { language: body.language === 'en' ? 'en' : 'zh' }
            : {}),
        },
        location.origin,
      );
    return value as T;
  } catch (error) {
    if (error instanceof ExampleError && error.code === 'showcase_read_only') throw unavailable();
    if (error && typeof error === 'object' && 'status' in error)
      throw new APIError(
        error instanceof Error
          ? error.message
          : t('无法完成这项操作。', 'This action could not be completed.'),
        Number(error.status),
        'code' in error ? String(error.code) : undefined,
      );
    throw error;
  }
}
export type ConditionalResult<T> =
  { notModified: true; etag?: string } | { notModified: false; data: T; etag?: string };

export async function fetchConditional<T>(
  path: string,
  _etag?: string,
  init: RequestInit = {},
  originalSpace = false,
): Promise<ConditionalResult<T>> {
  const data = await api<T>(path, init, originalSpace);
  return { notModified: false, data };
}

export const write = <T>(path: string, body?: unknown, method = 'POST') =>
  api<T>(path, { method, body: JSON.stringify(body ?? {}) });
export const loadProactiveSettings = () => api<TwinProactiveSettings>('/settings/proactive');
export const saveProactiveSettings = (enabled: boolean, baseRevision: number) =>
  write<TwinProactiveSettings>('/settings/proactive', { enabled, baseRevision }, 'PUT');
export async function getArrayBuffer(
  _path: string,
  _mime: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  // Canonical examples contain authored Markdown. Office conversion requires the
  // desktop's local converter, and must never be simulated by invented bytes.
  throw unavailable();
}
export function apiUrl(path: string): string {
  const url = new URL(path, 'https://website.example');
  if (url.origin !== 'https://website.example') return 'about:blank';
  let bytes: BlobPart, name: string, mime: string, key: string;
  if (url.pathname === '/export' || url.pathname === '/digital-twin/export') {
    const twin = url.pathname === '/digital-twin/export',
      markdown = twin && url.searchParams.get('format') === 'markdown';
    const value = twin ? runtime().response(path) : { exportVersion: 1, ...runtime().data };
    const content = markdown ? String(value) : JSON.stringify(value, null, 2);
    name = twin
      ? `secondu-digital-twin.${markdown ? 'md' : 'json'}`
      : `${runtime().data.profile.name}-example.json`;
    mime = markdown ? 'text/markdown' : 'application/json';
    key = `${language()}:${twin ? 'digital-twin' : 'export'}:${markdown ? 'md' : 'json'}`;
    if (exportContents.get(key) !== content) {
      const previous = downloads.get(key);
      if (previous) {
        URL.revokeObjectURL(previous);
        downloadNames.delete(previous);
        downloads.delete(key);
      }
      exportContents.set(key, content);
    }
    bytes = content;
  } else {
    const match = /^\/artifacts\/([^/]+)\/download$/.exec(url.pathname);
    if (
      !match ||
      url.searchParams.getAll('version').length !== 1 ||
      !/^[1-9]\d*$/.test(url.searchParams.get('version') || '')
    )
      return 'about:blank';
    try {
      const file = runtime().download(
        decodeURIComponent(match[1]),
        Number(url.searchParams.get('version')),
      );
      bytes = file.bytes;
      name = file.name;
      mime = file.mime;
      key = `${language()}:${match[1]}:${file.version}`;
    } catch {
      return 'about:blank';
    }
  }
  if (!downloads.has(key)) {
    const href = URL.createObjectURL(new Blob([bytes], { type: mime }));
    downloads.set(key, href);
    downloadNames.set(href, name);
  }
  return downloads.get(key)!;
}
export function downloadExampleFile(path: string) {
  const href = apiUrl(path),
    name = exampleDownloadName(href);
  if (!name) throw unavailable();
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
}
addEventListener('pagehide', () => {
  for (const value of downloads.values()) URL.revokeObjectURL(value);
  downloads.clear();
  downloadNames.clear();
  exportContents.clear();
});
