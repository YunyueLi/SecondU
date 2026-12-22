import { useLayoutEffect, useRef } from 'react';

type RelativeRect = {
  x: number;
  y: number;
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  if (document.documentElement.dataset.motion === 'reduced') return true;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Lightweight, zero-dependency GPU-only FLIP layout reflow hook.
 * Measures container-relative positions of `[data-flip-id]` children across layout
 * or filter changes and smoothly glides surviving items from their previous position
 * to their new position using Web Animations API `translate3d`.
 */
export function useFlipList<T extends HTMLElement = HTMLDivElement>(triggerKey: string) {
  const containerRef = useRef<T>(null);
  const previousRectsRef = useRef<Map<string, RelativeRect>>(new Map());
  const activeAnimationsRef = useRef<Map<string, Animation>>(new Map());

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-flip-id]'));
    const containerRect = container.getBoundingClientRect();
    const reduced = prefersReducedMotion();
    const canAnimate = !reduced && typeof Element !== 'undefined' && 'animate' in Element.prototype;

    // Cancel any in-flight FLIP animations before reading final layout coordinates,
    // while capturing mid-flight positions first for seamless interruption.
    const interruptedRects = new Map<string, RelativeRect>();
    for (const node of nodes) {
      const id = node.dataset.flipId;
      if (!id) continue;
      const running = activeAnimationsRef.current.get(id);
      if (running) {
        const live = node.getBoundingClientRect();
        interruptedRects.set(id, {
          x: live.left - containerRect.left,
          y: live.top - containerRect.top,
        });
        running.cancel();
        activeAnimationsRef.current.delete(id);
      }
    }

    const nextRects = new Map<string, RelativeRect>();
    for (const node of nodes) {
      const id = node.dataset.flipId;
      if (!id) continue;
      const rect = node.getBoundingClientRect();
      nextRects.set(id, {
        x: rect.left - containerRect.left,
        y: rect.top - containerRect.top,
      });
    }

    if (canAnimate && previousRectsRef.current.size > 0) {
      for (const node of nodes) {
        const id = node.dataset.flipId;
        if (!id) continue;
        const prev = interruptedRects.get(id) ?? previousRectsRef.current.get(id);
        const next = nextRects.get(id);
        if (!prev || !next) continue;
        const dx = prev.x - next.x;
        const dy = prev.y - next.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        const animation = node.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          {
            duration: 260,
            easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
          },
        );
        activeAnimationsRef.current.set(id, animation);
        animation.onfinish = () => {
          if (activeAnimationsRef.current.get(id) === animation) {
            activeAnimationsRef.current.delete(id);
          }
        };
      }
    }

    previousRectsRef.current = nextRects;
  }, [triggerKey]);

  return containerRef;
}
