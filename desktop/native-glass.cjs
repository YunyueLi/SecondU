const fs = require('node:fs');
const path = require('node:path');

const SOLID_LIGHT_BG = '#ffffff';
const SOLID_DARK_BG = '#07070c';

function loadNativeGlassAddon({ rootDir = path.resolve(__dirname, '..'), loadAddon } = {}) {
  if (process.platform !== 'darwin') return null;
  if (typeof loadAddon === 'function') {
    try {
      return loadAddon();
    } catch {
      return null;
    }
  }
  const candidates = [
    path.join(__dirname, 'native', 'native_glass.node'),
    path.join(rootDir, '.local', 'native', 'native_glass.node'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      return require(file);
    } catch (error) {
      console.warn('[secondu] could not load native_glass addon:', error.message || error);
    }
  }
  return null;
}

function normalizeTheme(theme) {
  return theme === 'dark' || theme === 'light' ? theme : 'system';
}

function normalizeSurfaceStyle(surfaceStyle) {
  return surfaceStyle === 'classic' ? 'classic' : 'liquid-glass';
}

function resolveDark(theme, nativeTheme) {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return Boolean(nativeTheme?.shouldUseDarkColors);
}

function solidFallbackBackground(theme, nativeTheme) {
  return resolveDark(theme, nativeTheme) ? SOLID_DARK_BG : SOLID_LIGHT_BG;
}

function installNativeGlass({
  ipcMain,
  nativeTheme,
  getWindow,
  isTrustedFrame,
  sendToRenderer,
  rootDir,
  loadAddon,
  initialAppearance = {},
} = {}) {
  const addon = loadNativeGlassAddon({ rootDir, loadAddon });
  let capability = {
    supported: false,
    containerSupported: false,
    osMajorVersion: 0,
    osMinorVersion: 0,
    reduceTransparency: false,
  };
  if (addon && typeof addon.isSupported === 'function') {
    try {
      const info = addon.isSupported();
      capability = {
        supported: Boolean(info?.supported),
        containerSupported: Boolean(info?.containerSupported),
        osMajorVersion: Number(info?.osMajorVersion) || 0,
        osMinorVersion: Number(info?.osMinorVersion) || 0,
        reduceTransparency: Boolean(info?.reduceTransparency),
      };
    } catch {
      capability.supported = false;
    }
  }

  let currentSurfaceStyle = normalizeSurfaceStyle(initialAppearance.surfaceStyle);
  let currentTheme = normalizeTheme(initialAppearance.theme);
  let currentActive = false;
  let lastRegions = [];

  function sanitizeRegions(regions) {
    if (!Array.isArray(regions)) return [];
    const safe = [];
    for (const raw of regions.slice(0, 12)) {
      if (!raw || typeof raw !== 'object') continue;
      const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 48) : '';
      const x = Number(raw.x);
      const y = Number(raw.y);
      const width = Number(raw.width);
      const height = Number(raw.height);
      const cornerRadius = Math.max(0, Math.min(64, Number(raw.cornerRadius) || 18));
      if (
        !id ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(width) ||
        !Number.isFinite(height)
      ) {
        continue;
      }
      if (width < 4 || height < 4) continue;
      const style = raw.style === 'clear' ? 'clear' : 'regular';
      const tintHex =
        typeof raw.tintHex === 'string' && /^#[0-9a-fA-F]{6,8}$/.test(raw.tintHex)
          ? raw.tintHex
          : undefined;
      safe.push({ id, x, y, width, height, cornerRadius, style, ...(tintHex ? { tintHex } : {}) });
    }
    return safe;
  }

  function applyRegionsToMainWindow(win = getWindow?.(), regions = lastRegions) {
    if (
      !capability.supported ||
      !currentActive ||
      !addon ||
      typeof addon.setGlassRegions !== 'function' ||
      !win ||
      win.isDestroyed?.() ||
      typeof win.getNativeWindowHandle !== 'function'
    ) {
      return { applied: false, count: 0 };
    }
    try {
      return addon.setGlassRegions(win.getNativeWindowHandle(), sanitizeRegions(regions), {
        spacing: 12,
      });
    } catch (error) {
      console.warn('[secondu] failed to sync native glass regions:', error.message || error);
      return { applied: false, count: 0 };
    }
  }

  function getStatus() {
    return {
      supported: capability.supported,
      containerSupported: capability.containerSupported,
      active: currentActive,
      mode: currentActive ? 'ns-glass' : 'none',
      engine: capability.supported ? 'ns-glass-effect-view' : 'none',
      osMajorVersion: capability.osMajorVersion,
      reduceTransparency: capability.reduceTransparency,
      surfaceStyle: currentSurfaceStyle,
      theme: currentTheme,
    };
  }

  function applyToMainWindow(win = getWindow?.()) {
    if (!win || win.isDestroyed?.()) {
      currentActive = false;
      return getStatus();
    }
    const wantGlass = capability.supported && currentSurfaceStyle !== 'classic';
    const fallbackBg = solidFallbackBackground(currentTheme, nativeTheme);
    let nextActive = false;

    if (
      capability.supported &&
      addon &&
      typeof addon.setWindowGlass === 'function' &&
      typeof win.getNativeWindowHandle === 'function'
    ) {
      try {
        const handle = win.getNativeWindowHandle();
        const isDark = resolveDark(currentTheme, nativeTheme);
        const res = addon.setWindowGlass(handle, {
          enabled: wantGlass,
          style: 'regular',
          cornerRadius: 0,
          theme: currentTheme,
          tintHex: isDark ? '#10111844' : '#f7f8fc48',
          fallbackBackgroundHex: fallbackBg,
          isPopover: false,
        });
        nextActive = Boolean(res?.active);
        if (typeof res?.reduceTransparency === 'boolean') {
          capability.reduceTransparency = res.reduceTransparency;
        }
      } catch (error) {
        console.warn(
          '[secondu] failed to apply native glass to main window:',
          error.message || error,
        );
        nextActive = false;
      }
    }

    if (typeof win.setBackgroundColor === 'function') {
      try {
        win.setBackgroundColor(nextActive ? '#00000000' : fallbackBg);
      } catch {
        /* ignore */
      }
    }

    const changed = nextActive !== currentActive;
    currentActive = nextActive;
    if (currentActive && lastRegions.length > 0) {
      applyRegionsToMainWindow(win, lastRegions);
    }
    const status = getStatus();
    if (changed && typeof sendToRenderer === 'function') {
      sendToRenderer('hither:native-glass-changed', status);
    }
    return status;
  }

  function configureTrayPopover(popoverWin, { theme = currentTheme } = {}) {
    if (
      !capability.supported ||
      !addon ||
      typeof addon.setWindowGlass !== 'function' ||
      !popoverWin ||
      popoverWin.isDestroyed?.() ||
      typeof popoverWin.getNativeWindowHandle !== 'function'
    ) {
      return { active: false };
    }
    try {
      const handle = popoverWin.getNativeWindowHandle();
      const normalizedTheme = normalizeTheme(theme);
      const isDark = resolveDark(normalizedTheme, nativeTheme);
      const res = addon.setWindowGlass(handle, {
        enabled: true,
        style: 'regular',
        cornerRadius: 22,
        theme: normalizedTheme,
        tintHex: isDark ? '#10111834' : '#f7f8fc38',
        isPopover: true,
      });
      if (typeof popoverWin.setBackgroundColor === 'function') {
        popoverWin.setBackgroundColor('#00000000');
      }
      return { active: Boolean(res?.active) };
    } catch {
      return { active: false };
    }
  }

  function mainWindowCreationOptions({ theme } = {}) {
    const normalizedTheme = normalizeTheme(theme ?? currentTheme);
    if (capability.supported) {
      return {
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: true,
      };
    }
    return {
      backgroundColor: solidFallbackBackground(normalizedTheme, nativeTheme),
    };
  }

  function trayPopoverCreationOptions() {
    if (capability.supported) {
      return {
        transparent: true,
        backgroundColor: '#00000000',
      };
    }
    return {
      transparent: true,
      vibrancy: 'popover',
      visualEffectState: 'active',
    };
  }

  const onThemeUpdated = () => {
    if (currentTheme === 'system') {
      applyToMainWindow();
    }
  };
  if (nativeTheme && typeof nativeTheme.on === 'function') {
    nativeTheme.on('updated', onThemeUpdated);
  }

  if (ipcMain && typeof ipcMain.handle === 'function') {
    ipcMain.handle('hither:native-glass-get', event => {
      if (typeof isTrustedFrame === 'function' && !isTrustedFrame(event)) {
        throw new Error('This frame cannot inspect native glass state.');
      }
      return getStatus();
    });
    ipcMain.handle('hither:native-glass-sync', (event, payload) => {
      if (typeof isTrustedFrame === 'function' && !isTrustedFrame(event)) {
        throw new Error('This frame cannot configure native glass state.');
      }
      if (payload && typeof payload === 'object') {
        if (payload.surfaceStyle === 'liquid-glass' || payload.surfaceStyle === 'classic') {
          currentSurfaceStyle = payload.surfaceStyle;
        }
        if (payload.theme === 'light' || payload.theme === 'dark' || payload.theme === 'system') {
          currentTheme = payload.theme;
        }
      }
      const status = applyToMainWindow();
      if (typeof sendToRenderer === 'function') {
        sendToRenderer('hither:native-glass-changed', status);
      }
      return status;
    });
    ipcMain.handle('hither:native-glass-regions', (event, regions) => {
      if (typeof isTrustedFrame === 'function' && !isTrustedFrame(event)) {
        throw new Error('This frame cannot configure native glass regions.');
      }
      lastRegions = sanitizeRegions(regions);
      return applyRegionsToMainWindow(getWindow?.(), lastRegions);
    });
  }

  return {
    isSupported: () => capability.supported,
    getStatus,
    mainWindowCreationOptions,
    trayPopoverCreationOptions,
    applyToMainWindow,
    applyRegionsToMainWindow,
    configureTrayPopover,
    destroy: () => {
      if (nativeTheme && typeof nativeTheme.removeListener === 'function') {
        nativeTheme.removeListener('updated', onThemeUpdated);
      }
      try {
        ipcMain?.removeHandler?.('hither:native-glass-get');
        ipcMain?.removeHandler?.('hither:native-glass-sync');
        ipcMain?.removeHandler?.('hither:native-glass-regions');
      } catch {
        /* ignore */
      }
    },
  };
}

module.exports = {
  installNativeGlass,
  loadNativeGlassAddon,
  solidFallbackBackground,
};
