import type { DesktopUpdatesBridge } from './desktop-updates';

declare global {
  interface Window {
    hitherDesktop?: {
      platform?: string;
      updates?: DesktopUpdatesBridge;
      windowState?: {
        get: () => Promise<{ platform: string; fullscreen: boolean }>;
        onChange: (
          callback: (state: { platform: string; fullscreen: boolean }) => void,
        ) => () => void;
      };
      chooseDirectory: () => Promise<string | null>;
      setLanguage: (language: 'zh-CN' | 'en') => Promise<void>;
      screenShare?: {
        status: () => Promise<{
          available: boolean;
          systemPickerPreferred?: boolean;
          screenPermission?: 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown';
          remoteControl: false;
          selection?: 'idle' | 'selecting' | 'approved' | 'cancelled' | 'error';
          lastError?: { code: string; message: string } | null;
        }>;
      };
      nativeGlass?: {
        get: () => Promise<{
          supported: boolean;
          active: boolean;
          mode: 'ns-glass' | 'none';
          engine: 'ns-glass-effect-view' | 'none';
          osMajorVersion: number;
          reduceTransparency: boolean;
          surfaceStyle: 'liquid-glass' | 'classic';
          theme: 'light' | 'dark' | 'system';
        }>;
        sync: (options: {
          surfaceStyle?: 'liquid-glass' | 'classic';
          theme?: 'light' | 'dark' | 'system';
        }) => Promise<{
          supported: boolean;
          containerSupported?: boolean;
          active: boolean;
          mode: 'ns-glass' | 'none';
          engine: 'ns-glass-effect-view' | 'none';
          osMajorVersion: number;
          reduceTransparency: boolean;
          surfaceStyle: 'liquid-glass' | 'classic';
          theme: 'light' | 'dark' | 'system';
        }>;
        setRegions?: (
          regions: Array<{
            id: string;
            x: number;
            y: number;
            width: number;
            height: number;
            cornerRadius?: number;
            style?: 'regular' | 'clear';
            tintHex?: string;
          }>,
        ) => Promise<{ applied: boolean; count: number }>;
        onChange: (
          callback: (state: {
            supported: boolean;
            active: boolean;
            mode: 'ns-glass' | 'none';
            engine: 'ns-glass-effect-view' | 'none';
            osMajorVersion: number;
            reduceTransparency: boolean;
            surfaceStyle: 'liquid-glass' | 'classic';
            theme: 'light' | 'dark' | 'system';
          }) => void,
        ) => () => void;
      };
    };
  }
}
