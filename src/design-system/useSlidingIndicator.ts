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

/**
 * Tracks the active `[role="tab"][aria-selected="true"]` element inside a tablist
 * container and returns GPU-composited style variables (`--indicator-x`, `--indicator-w`)
 * for a fluid sliding indicator. Snaps on first paint and animates only on subsequent
 * selection changes.
 */
export function useSlidingIndicator(activeKey: string) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measuredOnceRef = useRef(false);
  const [state, setState] = useState<IndicatorState>({
    x: 0,
    width: 0,
    ready: false,
    animated: false,
  });

  const measure = useCallback((allowAnimate: boolean) => {
    const container = containerRef.current;
    if (!container) return;
    const activeTab = container.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!activeTab) {
      setState(prev => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const x = activeTab.offsetLeft;
    const width = activeTab.offsetWidth;
    if (width <= 0) return;
    const animated = allowAnimate && measuredOnceRef.current;
    measuredOnceRef.current = true;
    setState(prev =>
      prev.x === x && prev.width === width && prev.ready && prev.animated === animated
        ? prev
        : { x, width, ready: true, animated },
    );
  }, []);

  useLayoutEffect(() => {
    measure(true);
  }, [activeKey, measure]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const sync = () => measure(false);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    observer?.observe(container);
    for (const tab of container.querySelectorAll<HTMLElement>('[role="tab"]')) {
      observer?.observe(tab);
    }
    let cancelled = false;
    document.fonts?.ready
      ?.then(() => {
        if (!cancelled) sync();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [activeKey, measure]);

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
