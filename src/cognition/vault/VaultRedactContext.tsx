import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { EyeOff, ShieldLock } from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultMomentItem, TwinVaultPhotoItem } from '../../../shared/contracts';
import { t, useLocale } from '../../i18n';
import './VaultRedact.css';

const REDACT_SESSION_KEY = 'secondu.twinVault.redact.v1';

function readInitialRedact(): boolean {
  try {
    return (
      typeof sessionStorage !== 'undefined' && sessionStorage.getItem(REDACT_SESSION_KEY) === '1'
    );
  } catch {
    return false;
  }
}

let globalRedacted = readInitialRedact();
const listeners = new Set<(next: boolean) => void>();

function syncDocumentRedactAttr(active: boolean) {
  if (typeof document === 'undefined') return;
  if (active) {
    document.documentElement.dataset.vaultRedact = '1';
  } else {
    delete document.documentElement.dataset.vaultRedact;
  }
}

syncDocumentRedactAttr(globalRedacted);

export function getVaultRedacted(): boolean {
  return globalRedacted;
}

export function setVaultRedacted(next: boolean) {
  if (globalRedacted === next) return;
  globalRedacted = next;
  syncDocumentRedactAttr(next);
  try {
    if (next) sessionStorage.setItem(REDACT_SESSION_KEY, '1');
    else sessionStorage.removeItem(REDACT_SESSION_KEY);
  } catch {
    /* ignore storage restrictions */
  }
  for (const fn of listeners) fn(next);
}

export function toggleVaultRedacted() {
  setVaultRedacted(!globalRedacted);
}

export function subscribeVaultRedact(listener: (next: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Append `redact=1` to a URLSearchParams instance when Redact Share Mode is active
 * (or explicitly requested).
 */
export function applyRedactSearchParam(
  sp: URLSearchParams,
  redacted: boolean = globalRedacted,
): URLSearchParams {
  if (redacted) {
    sp.set('redact', '1');
  }
  return sp;
}

/**
 * Append `?redact=1` / `&redact=1` to any relative or absolute API/media URL when Redact Mode is active.
 */
export function appendRedactParam(url: string, redacted: boolean = globalRedacted): string {
  if (!redacted || !url) return url;
  if (/(?:[?&])redact=1(?:&|$)/u.test(url)) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}redact=1`;
}

/**
 * Localize neutral redacted stand-in labels (`Circle 1`, `Relation 1`, `Org 1`, etc.)
 * into natural Chinese when viewing in Chinese locale, while leaving raw API values intact.
 */
export function localizeRedactedLabel(raw: string, redacted: boolean = globalRedacted): string {
  if (!redacted || !raw) return raw;
  return raw
    .replace(/\bCircle\s+(\d+)\b/gu, (_, n: string) => t(`圈层 ${n}`, `Circle ${n}`))
    .replace(/\bRelation\s+(\d+)\b/gu, (_, n: string) => t(`关系 ${n}`, `Relation ${n}`))
    .replace(/\bOrg\s+(\d+)\b/gu, (_, n: string) => t(`机构 ${n}`, `Org ${n}`))
    .replace(/\bGroup\s+(\d+)\b/gu, (_, n: string) => t(`分组 ${n}`, `Group ${n}`))
    .replace(/\bTask\s+(\d+)\b/gu, (_, n: string) => t(`待办 ${n}`, `Task ${n}`))
    .replace(/\bPlace\s+(\d+)\b/gu, (_, n: string) => t(`地点 ${n}`, `Place ${n}`));
}

export function redactPhotoItem(
  photo: TwinVaultPhotoItem,
  redacted: boolean = globalRedacted,
): TwinVaultPhotoItem {
  if (!redacted) return photo;
  return {
    ...photo,
    thumbnailUrl: appendRedactParam(photo.thumbnailUrl, true),
    previewUrl: appendRedactParam(photo.previewUrl, true),
    ...(photo.originalUrl ? { originalUrl: appendRedactParam(photo.originalUrl, true) } : {}),
    ...(photo.videoUrl ? { videoUrl: appendRedactParam(photo.videoUrl, true) } : {}),
  };
}

export function redactPhotoItems(
  photos: TwinVaultPhotoItem[],
  redacted: boolean = globalRedacted,
): TwinVaultPhotoItem[] {
  if (!redacted) return photos;
  return photos.map(photo => redactPhotoItem(photo, true));
}

export function redactMomentItem(
  moment: TwinVaultMomentItem,
  redacted: boolean = globalRedacted,
): TwinVaultMomentItem {
  if (!redacted) return moment;
  return {
    ...moment,
    ...(moment.authorAvatarUrl
      ? { authorAvatarUrl: appendRedactParam(moment.authorAvatarUrl, true) }
      : {}),
    ...(moment.media
      ? {
          media: moment.media.map(m => ({
            ...m,
            thumbUrl: appendRedactParam(m.thumbUrl, true),
            previewUrl: appendRedactParam(m.previewUrl, true),
          })),
        }
      : {}),
  };
}

export interface VaultRedactContextValue {
  redacted: boolean;
  setRedacted: (next: boolean) => void;
  toggleRedacted: () => void;
  appendRedact: (url: string) => string;
  mediaBlurClass: string;
  avatarBlurClass: string;
}

const VaultRedactContext = createContext<VaultRedactContextValue | null>(null);

export function useVaultRedact(): VaultRedactContextValue {
  const ctx = useContext(VaultRedactContext);
  const [localRedacted, setLocalRedacted] = useState<boolean>(globalRedacted);

  useEffect(() => {
    if (ctx) return;
    setLocalRedacted(globalRedacted);
    const listener = (next: boolean) => setLocalRedacted(next);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [ctx]);

  const setRedacted = useCallback((next: boolean) => {
    setVaultRedacted(next);
  }, []);

  const toggleRedacted = useCallback(() => {
    toggleVaultRedacted();
  }, []);

  const effectiveRedacted = ctx ? ctx.redacted : localRedacted;

  return useMemo<VaultRedactContextValue>(() => {
    if (ctx) return ctx;
    return {
      redacted: effectiveRedacted,
      setRedacted,
      toggleRedacted,
      appendRedact: (url: string) => appendRedactParam(url, effectiveRedacted),
      mediaBlurClass: effectiveRedacted ? 'vault-redact-blur' : '',
      avatarBlurClass: effectiveRedacted ? 'vault-redact-avatar-blur' : '',
    };
  }, [ctx, effectiveRedacted, setRedacted, toggleRedacted]);
}

export function VaultRedactProvider({ children }: { children: ReactNode }) {
  const [redacted, setRedactedState] = useState<boolean>(globalRedacted);

  useEffect(() => {
    syncDocumentRedactAttr(globalRedacted);
    const listener = (next: boolean) => setRedactedState(next);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const value = useMemo<VaultRedactContextValue>(
    () => ({
      redacted,
      setRedacted: setVaultRedacted,
      toggleRedacted: toggleVaultRedacted,
      appendRedact: (url: string) => appendRedactParam(url, redacted),
      mediaBlurClass: redacted ? 'vault-redact-blur' : '',
      avatarBlurClass: redacted ? 'vault-redact-avatar-blur' : '',
    }),
    [redacted],
  );

  return <VaultRedactContext.Provider value={value}>{children}</VaultRedactContext.Provider>;
}

/**
 * Quiet optical Liquid Glass topbar pill for One-Click Redact Share Mode.
 * Consistent across Hub, People, Photos, Timeline, and Conversations.
 */
export function VaultRedactToggle({
  compact = false,
  className = '',
  useBasePillClass = true,
}: {
  compact?: boolean;
  className?: string;
  useBasePillClass?: boolean;
}) {
  useLocale();
  const { redacted, toggleRedacted } = useVaultRedact();
  const label = redacted
    ? compact
      ? t('脱敏中', 'Redacted')
      : t('脱敏分享中', 'Redact on')
    : compact
      ? t('脱敏', 'Redact')
      : t('脱敏分享', 'Redact share');

  const tooltip = redacted
    ? t(
        '脱敏分享模式已开启：姓名、联系方式、摘录已匿名化且缩略图已模糊（点击关闭）',
        'Redact Share Mode active: names, contacts, and excerpts anonymized; thumbnails blurred (click to turn off)',
      )
    : t(
        '一键开启脱敏分享模式：用于录屏、演示或截图，不改动任何本地原始数据',
        'One-click Redact Share Mode for screenshots or demos without altering local data',
      );

  const classes = [
    useBasePillClass ? 'vault-pill-btn' : '',
    'vault-redact-pill',
    redacted ? 'is-active is-redacted' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={classes}
      onClick={toggleRedacted}
      aria-pressed={redacted}
      title={tooltip}
    >
      {redacted ? <ShieldLock aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}
