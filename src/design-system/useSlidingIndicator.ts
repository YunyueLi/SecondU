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
 * sliding indicator. Snaps on first paint and container resize, and animates only
 * on intentional selection changes.
 */
export function useSlidingIndicator<T extends HTMLElement = HTMLDivElement>(activeKey: string) {
  const containerRef = useRef<T>(null);
  const measuredOnceRef = useRef(false);
  const lastContainerWidthRef = useRef<number | null>(null);
  const [state, setState] = useState<IndicatorState>({
    x: 0,
    width: 0,
    ready: false,
    animated: false,
  });

  const measure = useCallback((allowAnimate: boolean) => {
    const container = containerRef.current;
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
    lastContainerWidthRef.current = container.offsetWidth;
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
  }, []);

  useLayoutEffect(() => {
    measure(true);
  }, [activeKey, measure]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const syncOnResize = () => {
      const currentWidth = container.offsetWidth;
      if (
        lastContainerWidthRef.current !== null &&
        currentWidth === lastContainerWidthRef.current
      ) {
        return;
      }
      measure(false);
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(syncOnResize) : null;
    observer?.observe(container);
    let cancelled = false;
    document.fonts?.ready
      ?.then(() => {
        if (!cancelled) measure(false);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [measure]);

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
