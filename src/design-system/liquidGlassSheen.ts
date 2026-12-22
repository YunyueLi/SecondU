/**
 * Lightweight delegated pointer-tracking specular sheen for `.lg-surface` glass controls.
 * Uses rAF throttling and writes only `--gx` / `--gy` CSS variables on the hovered glass surface.
 */
let installed = false;

export function installLiquidGlassSheen(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  installed = true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  let pendingEvent: PointerEvent | null = null;
  let rafId = 0;

  const flush = () => {
    rafId = 0;
    const event = pendingEvent;
    pendingEvent = null;
    if (!event) return;
    const target = event.target as HTMLElement | null;
    const surface = target?.closest?.('.lg-surface') as HTMLElement | null;
    if (!surface) return;
    const rect = surface.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    surface.style.setProperty('--gx', `${Math.round(event.clientX - rect.left)}px`);
    surface.style.setProperty('--gy', `${Math.round(event.clientY - rect.top)}px`);
  };

  document.addEventListener(
    'pointermove',
    event => {
      if (event.pointerType === 'touch') return;
      if (document.documentElement.dataset.surface === 'classic') return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest?.('.lg-surface')) return;
      pendingEvent = event;
      if (!rafId) rafId = window.requestAnimationFrame(flush);
    },
    { passive: true },
  );
}
