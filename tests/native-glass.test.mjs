import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildNativeGlass } from '../desktop/build-native-glass.mjs';

const require = createRequire(import.meta.url);
const { installNativeGlass } = require('../desktop/native-glass.cjs');

function makeWindow() {
  const handle = Buffer.alloc(8, 1);
  const bgHistory = [];
  return {
    bgHistory,
    isDestroyed: () => false,
    getNativeWindowHandle: () => handle,
    setBackgroundColor: color => bgHistory.push(color),
  };
}

test('native glass activates NSGlassEffectView on macOS 26+ and toggles cleanly with classic mode', () => {
  const handlers = new Map();
  const calls = [];
  const regionCalls = [];
  const sent = [];
  const nativeTheme = Object.assign(new EventEmitter(), { shouldUseDarkColors: false });
  const win = makeWindow();
  const popover = makeWindow();
  const trustedEvent = { trusted: true };

  const glass = installNativeGlass({
    ipcMain: {
      handle: (channel, fn) => handlers.set(channel, fn),
      removeHandler: channel => handlers.delete(channel),
    },
    nativeTheme,
    getWindow: () => win,
    isTrustedFrame: event => event === trustedEvent,
    sendToRenderer: (channel, payload) => sent.push({ channel, payload }),
    loadAddon: () => ({
      isSupported: () => ({
        supported: true,
        containerSupported: true,
        osMajorVersion: 26,
        osMinorVersion: 5,
        reduceTransparency: false,
      }),
      setWindowGlass: (_handle, options) => {
        calls.push(options);
        return { applied: true, active: Boolean(options.enabled), reduceTransparency: false };
      },
      setGlassRegions: (_handle, regions, options) => {
        regionCalls.push({ regions, options });
        return { applied: true, count: regions.length };
      },
    }),
    initialAppearance: { surfaceStyle: 'liquid-glass', theme: 'light' },
  });

  if (process.platform !== 'darwin') {
    assert.equal(glass.isSupported(), false);
    return;
  }

  assert.equal(glass.isSupported(), true);
  assert.deepEqual(glass.mainWindowCreationOptions(), {
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: true,
  });
  assert.deepEqual(glass.trayPopoverCreationOptions(), {
    transparent: true,
    backgroundColor: '#00000000',
  });

  const initial = glass.applyToMainWindow(win);
  assert.equal(initial.active, true);
  assert.equal(initial.mode, 'ns-glass');
  assert.equal(win.bgHistory.at(-1), '#00000000');

  const popoverRes = glass.configureTrayPopover(popover, { theme: 'dark' });
  assert.equal(popoverRes.active, true);
  assert.equal(calls.at(-1).cornerRadius, 22);
  assert.equal(calls.at(-1).isPopover, true);

  assert.throws(
    () => handlers.get('hither:native-glass-get')({ trusted: false }),
    /cannot inspect/,
  );
  assert.throws(
    () => handlers.get('hither:native-glass-sync')({ trusted: false }, { surfaceStyle: 'classic' }),
    /cannot configure/,
  );
  assert.throws(
    () => handlers.get('hither:native-glass-regions')({ trusted: false }, []),
    /cannot configure/,
  );

  const regionResult = handlers.get('hither:native-glass-regions')(trustedEvent, [
    { id: 'sidebar', x: 8, y: 8, width: 236, height: 740, cornerRadius: 18, style: 'regular' },
    { id: 'too-small', x: 0, y: 0, width: 2, height: 2, cornerRadius: 8 },
  ]);
  assert.deepEqual(regionResult, { applied: true, count: 1 });
  assert.equal(regionCalls.at(-1).regions[0].id, 'sidebar');
  assert.equal(regionCalls.at(-1).options.spacing, 12);

  const classicStatus = handlers.get('hither:native-glass-sync')(trustedEvent, {
    surfaceStyle: 'classic',
    theme: 'dark',
  });
  assert.equal(classicStatus.active, false);
  assert.equal(classicStatus.mode, 'none');
  assert.equal(calls.at(-1).enabled, false);
  assert.equal(calls.at(-1).fallbackBackgroundHex, '#07070c');
  assert.equal(win.bgHistory.at(-1), '#07070c');

  const restored = handlers.get('hither:native-glass-sync')(trustedEvent, {
    surfaceStyle: 'liquid-glass',
    theme: 'system',
  });
  assert.equal(restored.active, true);
  assert.equal(restored.mode, 'ns-glass');
  assert.ok(sent.some(entry => entry.channel === 'hither:native-glass-changed'));

  glass.destroy();
  assert.equal(handlers.size, 0);
});

test('native glass degrades cleanly when unsupported (macOS 15 / no addon)', () => {
  const nativeTheme = Object.assign(new EventEmitter(), { shouldUseDarkColors: true });
  const win = makeWindow();
  const glass = installNativeGlass({
    ipcMain: { handle() {}, removeHandler() {} },
    nativeTheme,
    getWindow: () => win,
    loadAddon: () => ({
      isSupported: () => ({
        supported: false,
        osMajorVersion: 15,
        osMinorVersion: 4,
        reduceTransparency: false,
      }),
      setWindowGlass: () => {
        throw new Error('should not activate on macOS 15');
      },
    }),
  });

  assert.equal(glass.isSupported(), false);
  assert.deepEqual(glass.mainWindowCreationOptions(), { backgroundColor: '#07070c' });
  assert.deepEqual(glass.trayPopoverCreationOptions(), {
    transparent: true,
    vibrancy: 'popover',
    visualEffectState: 'active',
  });
  const status = glass.applyToMainWindow(win);
  assert.equal(status.active, false);
  assert.equal(status.mode, 'none');
  glass.destroy();
});

test(
  'native_glass.mm compiles with clang++ and reports runtime OS capability',
  { skip: process.platform !== 'darwin' ? 'requires macOS and clang++' : false },
  async t => {
    try {
      execFileSync('/usr/bin/xcrun', ['--find', 'clang++'], { stdio: 'ignore' });
    } catch {
      return t.skip('Xcode command line tools unavailable');
    }
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'secondu-native-glass-'));
    t.after(() => rm(tmp, { recursive: true, force: true }));
    const outputFile = path.join(tmp, 'native_glass.node');
    const built = await buildNativeGlass({ outputFile });
    const addon = require(built.addon);
    const info = addon.isSupported();
    assert.equal(typeof info.supported, 'boolean');
    assert.equal(typeof info.osMajorVersion, 'number');
    assert.equal(typeof info.reduceTransparency, 'boolean');
    assert.equal(info.supported, info.osMajorVersion >= 26);
  },
);
