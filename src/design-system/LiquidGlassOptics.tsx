import {
  Component,
  createContext,
  useContext,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { GlassSceneProps, GlassSurfaceProps } from '@moerat/liquid-glass/react';
import './liquid-glass-optics.css';

type LiquidGlassModule = typeof import('@moerat/liquid-glass/react');

interface OpticsEnvState {
  enabled: boolean;
  appearance: 'light' | 'dark';
}

let cachedModule: LiquidGlassModule | null = null;
let moduleLoadPromise: Promise<LiquidGlassModule | null> | null = null;
let cachedWebGL2Support: boolean | null = null;

function hasWebGL2Support(): boolean {
  if (cachedWebGL2Support !== null) return cachedWebGL2Support;
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    cachedWebGL2Support = false;
    return false;
  }
  if (typeof WebGL2RenderingContext === 'undefined' || typeof Worker === 'undefined') {
    cachedWebGL2Support = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    cachedWebGL2Support = Boolean(gl);
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    cachedWebGL2Support = false;
  }
  return cachedWebGL2Support;
}

function readOpticsEnv(): OpticsEnvState {
  if (typeof document === 'undefined') {
    return { enabled: false, appearance: 'light' };
  }
  const root = document.documentElement;
  const surface = root.dataset.surface || 'liquid-glass';
  const motion = root.dataset.motion || 'full';
  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const appearance = root.dataset.theme === 'dark' ? 'dark' : 'light';
  const enabled =
    surface !== 'classic' && motion !== 'reduced' && !prefersReduced && hasWebGL2Support();
  return { enabled, appearance };
}

function loadLiquidGlassModule(): Promise<LiquidGlassModule | null> {
  if (cachedModule) return Promise.resolve(cachedModule);
  if (!moduleLoadPromise) {
    moduleLoadPromise = import('@moerat/liquid-glass/react')
      .then(mod => {
        cachedModule = mod;
        return mod;
      })
      .catch(() => null);
  }
  return moduleLoadPromise;
}

export function useLiquidGlassOptics(): OpticsEnvState & { mod: LiquidGlassModule | null } {
  const [env, setEnv] = useState<OpticsEnvState>(readOpticsEnv);
  const [mod, setMod] = useState<LiquidGlassModule | null>(() => cachedModule);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setEnv(readOpticsEnv());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-surface', 'data-motion', 'data-theme'],
    });
    const media =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    media?.addEventListener?.('change', sync);
    return () => {
      observer.disconnect();
      media?.removeEventListener?.('change', sync);
    };
  }, []);

  useEffect(() => {
    if (!env.enabled || mod) return;
    let active = true;
    void loadLiquidGlassModule().then(loaded => {
      if (active && loaded) setMod(loaded);
    });
    return () => {
      active = false;
    };
  }, [env.enabled, mod]);

  return { ...env, mod };
}

const OpticsSceneActiveContext = createContext(false);

interface BoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}
interface BoundaryState {
  failed: boolean;
}

class GlassOpticsBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };
  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }
  render() {
    if (this.state.failed) return this.props.fallback;
    return this.props.children;
  }
}

export interface OpticsGlassSceneProps {
  className?: string;
  style?: CSSProperties;
  appearance?: GlassSceneProps['appearance'];
  material?: GlassSceneProps['material'];
  tintAmount?: GlassSceneProps['tintAmount'];
  backdrop?: string;
  adaptive?: boolean;
  specular?: boolean;
  children: ReactNode;
}

export function OpticsGlassScene({
  className,
  style,
  appearance,
  material = 'regular',
  tintAmount,
  backdrop,
  adaptive = true,
  specular = true,
  children,
}: OpticsGlassSceneProps) {
  const { enabled, appearance: appAppearance, mod } = useLiquidGlassOptics();
  const plain = (
    <div className={className} style={style}>
      {children}
    </div>
  );
  if (!enabled || !mod) return plain;

  const GlassScene = mod.GlassScene;
  return (
    <GlassOpticsBoundary fallback={plain}>
      <OpticsSceneActiveContext.Provider value={true}>
        <GlassScene
          className={className}
          style={style}
          appearance={appearance ?? appAppearance}
          material={material}
          tintAmount={tintAmount}
          backdrop={backdrop}
          adaptive={adaptive}
          specular={specular}
        >
          {children}
        </GlassScene>
      </OpticsSceneActiveContext.Provider>
    </GlassOpticsBoundary>
  );
}

export interface OpticsGlassSurfaceProps {
  className?: string;
  style?: CSSProperties;
  material?: GlassSurfaceProps['material'];
  radius?: GlassSurfaceProps['radius'];
  floating?: boolean;
  appearance?: GlassSurfaceProps['appearance'];
  adaptive?: boolean;
  specular?: boolean;
  tint?: string | null;
  children: ReactNode;
}

export function OpticsGlassSurface({
  className,
  style,
  material,
  radius = 'capsule',
  floating = true,
  appearance,
  adaptive,
  specular,
  tint,
  children,
}: OpticsGlassSurfaceProps) {
  const inScene = useContext(OpticsSceneActiveContext);
  const { enabled, mod } = useLiquidGlassOptics();
  const plain = (
    <div className={className} style={style}>
      {children}
    </div>
  );
  if (!inScene || !enabled || !mod) return plain;

  const GlassSurface = mod.GlassSurface;
  return (
    <GlassOpticsBoundary fallback={plain}>
      <GlassSurface
        className={`secondu-optics-surface${className ? ` ${className}` : ''}`}
        style={style}
        material={material}
        radius={radius}
        floating={floating}
        appearance={appearance}
        adaptive={adaptive}
        specular={specular}
        tint={tint}
      >
        {children}
      </GlassSurface>
    </GlassOpticsBoundary>
  );
}
