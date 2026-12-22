import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';

type IndicatorState = {
  x: number;
  width: number;
  ready: boolean;
  animated: boolean;
};

const ACTIVE_TAB_SELECTOR =
  ':scope > [role="tab"][aria-selected="true"], :scope > [aria-pressed="true"], :scope > [data-selected]';

/**
 * Tracks the active tab or segmented pill button inside a container and returns
 * GPU-composited style variables (`--indicator-x`, `--indicator-w`) for a fluid
 * sliding indicator. Uses a callback ref so containers that mount conditionally
 * (e.g. after async loading or inside detail panes) always measure and show the
 * active pill immediately on first paint.
 */
export function useSlidingIndicator<T extends HTMLElement = HTMLDivElement>(activeKey: string) {
  const [container, setContainer] = useState<T | null>(null);
  const measuredOnceRef = useRef(false);
  const lastActiveKeyRef = useRef(activeKey);
  const [state, setState] = useState<IndicatorState>({
    x: 0,
    width: 0,
    ready: false,
    animated: false,
  });

  const containerRef = useCallback((node: T | null) => {
    setContainer(prev => {
      if (prev !== node) {
        measuredOnceRef.current = false;
      }
      return node;
    });
  }, []);

  const measure = useCallback(
    (allowAnimate: boolean) => {
      if (!container) return;
      const activeTab =
        container.querySelector<HTMLElement>(ACTIVE_TAB_SELECTOR) ??
        container.querySelector<HTMLElement>(
          '[role="tab"][aria-selected="true"], [aria-pressed="true"], [data-selected]',
        );
      if (!activeTab) {
        setState(prev => (prev.ready ? { ...prev, ready: false } : prev));
        return;
      }
      const x = activeTab.offsetLeft;
      const width = activeTab.offsetWidth;
      if (width <= 0) return;
      const animated = allowAnimate && measuredOnceRef.current;
      measuredOnceRef.current = true;
      setState(prev => {
        if (!allowAnimate && prev.ready && prev.x === x && prev.width === width) {
          return prev;
        }
        if (prev.x === x && prev.width === width && prev.ready && prev.animated === animated) {
          return prev;
        }
        return { x, width, ready: true, animated };
      });
    },
    [container],
  );

  useLayoutEffect(() => {
    const keyChanged = lastActiveKeyRef.current !== activeKey;
    lastActiveKeyRef.current = activeKey;
    measure(keyChanged);
  }, [activeKey, measure]);

  useEffect(() => {
    if (!container) return;
    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measure(false);
      });
    };
    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleSync) : null;
    if (resizeObserver) {
      resizeObserver.observe(container);
      for (const child of container.children) {
        if (child instanceof HTMLElement && !child.hasAttribute('aria-hidden')) {
          resizeObserver.observe(child);
        }
      }
    }
    const mutationObserver =
      typeof MutationObserver === 'function' ? new MutationObserver(scheduleSync) : null;
    mutationObserver?.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    let cancelled = false;
    document.fonts?.ready
      ?.then(() => {
        if (!cancelled) measure(false);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [container, measure]);

  const indicatorStyle = {
    '--indicator-x': `${state.x}px`,
    '--indicator-w': `${state.width}px`,
  } as CSSProperties;

  return {
    containerRef,
    indicatorProps: {
      'aria-hidden': true as const,
      'data-ready': state.ready ? 'true' : 'false',
      'data-animated': state.animated ? 'true' : 'false',
      style: indicatorStyle,
    },
  };
}
