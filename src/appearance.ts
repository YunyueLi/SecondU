import { spaceStorageKey, currentSpace, isExampleSpace } from './space';
import { useEffect, useRef, useState } from 'react';
import { api, write, messageOf } from './api';
import { getLocale, setLocale, subscribeLocale } from './i18n';
import {
  appearanceAfterPatch,
  createAppearancePendingChanges,
  reconcileAppearanceLoad,
} from './appearanceState';
import {
  isAppearanceAccent,
  appearanceAccentColor,
  appearanceChoices,
  defaultAppearance,
  type AppearancePreferences,
} from '../shared/appearance-options.mjs';
import './appearance-decoration.css';
export type Appearance = AppearancePreferences;
export { defaultAppearance } from '../shared/appearance-options.mjs';
export type AppearanceStatus = { saving: boolean; error: string; pendingChanges: boolean };
const key = spaceStorageKey('hither.appearance.v2');
function read(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    const theme = saved.theme || localStorage.getItem('hither.theme');
    return {
      theme: ['light', 'dark'].includes(theme) ? theme : 'system',
      surfaceStyle: saved.surfaceStyle === 'classic' ? 'classic' : defaultAppearance.surfaceStyle,
      atmosphere: ['plain', 'pencil', 'tidal', 'night', 'custom'].includes(saved.atmosphere)
        ? saved.atmosphere
        : defaultAppearance.atmosphere,
      decorativeArtwork: saved.decorativeArtwork === true,
      accent: isAppearanceAccent(saved.accent) ? saved.accent : defaultAppearance.accent,
      activityEffect: appearanceChoices.activityEffect.includes(saved.activityEffect)
        ? saved.activityEffect
        : defaultAppearance.activityEffect,
      opacity: Math.max(70, Math.min(100, Number(saved.opacity) || 96)),
      fontSize: Math.max(12, Math.min(18, Number(saved.fontSize) || 14)),
      motion: saved.motion === 'reduced' ? 'reduced' : 'system',
      sendKey: saved.sendKey === 'modifier' ? 'modifier' : 'enter',
      language: getLocale(),
    };
  } catch {
    return { ...defaultAppearance, language: getLocale() };
  }
}
export function useAppearance() {
  const [appearance, setAppearance] = useState<Appearance>(read);
  const current = useRef(appearance);
  const changed = useRef<Partial<Appearance>>({});
  const localeChanged = useRef(false);
  const [status, setStatus] = useState<AppearanceStatus>({
    saving: false,
    error: '',
    pendingChanges: false,
  });
  const ready = useRef(false);
  const queue = useRef(Promise.resolve());
  const revision = useRef(0);
  const [pending] = useState(createAppearancePendingChanges);
  function persist(value: Partial<Appearance>) {
    pending.stage(value);
    const version = ++revision.current;
    setStatus({ saving: true, error: '', pendingChanges: pending.dirty });
    queue.current = queue.current
      .catch(err => {
        console.warn('Previous appearance save failed:', err);
      })
      .then(async () => {
        try {
          const patch = pending.snapshot(getLocale());
          if (Object.keys(patch).length) await write('/settings/appearance', patch, 'PUT');
          pending.acknowledge(patch);
          if (version === revision.current)
            setStatus({ saving: false, error: '', pendingChanges: pending.dirty });
        } catch (error) {
          if (version === revision.current)
            setStatus({ saving: false, error: messageOf(error), pendingChanges: pending.dirty });
        }
      });
  }
  useEffect(
    () =>
      subscribeLocale(() => {
        const language = getLocale();
        if (current.current.language === language) return;
        localeChanged.current = true;
        current.current = appearanceAfterPatch(current.current, {}, language);
        setAppearance(current.current);
      }),
    [],
  );
  useEffect(() => {
    let disposed = false;
    api<Partial<Appearance> | null>('/settings/appearance')
      .then(saved => {
        if (disposed) return;
        const result = reconcileAppearanceLoad(
          defaultAppearance,
          saved && isExampleSpace(currentSpace()) ? { ...saved, language: getLocale() } : saved,
          current.current,
          changed.current,
          getLocale(),
          localeChanged.current,
        );
        current.current = result.appearance;
        setAppearance(result.appearance);
        setLocale(result.appearance.language);
        ready.current = true;
        changed.current = {};
        if (Object.keys(result.patch).length) persist(result.patch);
      })
      .catch(error => {
        if (!disposed) {
          ready.current = true;
          setStatus({ saving: false, error: messageOf(error), pendingChanges: pending.dirty });
        }
      });
    return () => {
      disposed = true;
    };
  }, []);
  useEffect(() => {
    // Cache accelerates first paint; the local service is the durable source across desktop ports.
    try {
      localStorage.setItem(key, JSON.stringify(appearance));
    } catch (storageError) {
      console.warn('Could not cache appearance settings locally:', storageError);
    }
    const root = document.documentElement;
    const nextSurface = appearance.surfaceStyle || defaultAppearance.surfaceStyle;
    root.dataset.surface = nextSurface;
    if (!root.dataset.nativeGlass) root.dataset.nativeGlass = 'none';
    root.dataset.atmosphere = appearance.atmosphere;
    root.dataset.accent = appearance.accent;
    root.dataset.motion = appearance.motion;
    root.dataset.sendKey = appearance.sendKey;
    root.dataset.activityEffect = appearance.activityEffect;
    delete root.dataset.activityPalette;
    root.style.setProperty('--hither-accent', appearanceAccentColor(appearance.accent));
    root.dataset.decorativeArtwork = String(appearance.decorativeArtwork);
    root.style.setProperty('--hither-panel-opacity', `${appearance.opacity}%`);
    for (const [name, offset] of [
      ['body', 0],
      ['label', 0],
      ['caption', -1],
      ['meta', -2],
    ] as const)
      root.style.setProperty(
        `--hither-font-${name}`,
        `${Math.max(12, appearance.fontSize + offset)}px`,
      );
    root.style.setProperty('--hither-user-font-size', `${appearance.fontSize}px`);

    const nativeGlassBridge =
      typeof window !== 'undefined' ? window.hitherDesktop?.nativeGlass : undefined;
    if (!nativeGlassBridge) return;
    let active = true;
    void nativeGlassBridge
      .sync({ surfaceStyle: nextSurface, theme: appearance.theme })
      .then(state => {
        if (!active) return;
        root.dataset.nativeGlass = state?.mode === 'ns-glass' ? 'ns-glass' : 'none';
      })
      .catch(() => {
        if (active) root.dataset.nativeGlass = 'none';
      });
    const stop = nativeGlassBridge.onChange?.(state => {
      if (!active) return;
      root.dataset.nativeGlass = state?.mode === 'ns-glass' ? 'ns-glass' : 'none';
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [appearance]);
  return [
    appearance,
    (update: Partial<Appearance>) => {
      pending.stage(update);
      setStatus(previous => ({ ...previous, pendingChanges: pending.dirty }));
      changed.current = { ...changed.current, ...update };
      const next = appearanceAfterPatch(current.current, update, getLocale());
      current.current = next;
      setAppearance(next);
      if (update.language) setLocale(update.language);
      if (ready.current) {
        const patch = changed.current;
        changed.current = {};
        persist(patch);
      }
    },
    status,
  ] as const;
}
export function shouldSend(event: {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  nativeEvent: { isComposing: boolean };
}) {
  return (
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.nativeEvent.isComposing &&
    (document.documentElement.dataset.sendKey !== 'modifier' || event.metaKey || event.ctrlKey)
  );
}
