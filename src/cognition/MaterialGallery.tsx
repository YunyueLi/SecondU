import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type WheelEvent,
} from 'react';
import {
  ArrowRight,
  Calendar,
  Chat,
  Check,
  Clock,
  Document,
  Edit,
  Folder,
  Images,
  Link,
  Nodes,
  SettingsSlider,
  Voice5BarsSoundwave,
} from '@openai/apps-sdk-ui/components/Icon';
import { t } from '../i18n';
import './material-gallery.css';

export type MaterialGalleryKind =
  | 'sources'
  | 'text'
  | 'media'
  | 'conversation'
  | 'connector'
  | 'write'
  | 'voice'
  | 'activity'
  | 'people'
  | 'moments'
  | 'todos'
  | 'settings';

export interface MaterialGalleryItem {
  id: string;
  title: string;
  description: string;
  kind: MaterialGalleryKind;
  disabled?: boolean;
  availability?: 'material' | 'connected';
  metric?: string;
  metricUnit?: string;
  badge?: string;
  actionLabel?: string;
  artSrc?: string;
  icon?: ReactNode;
}

const KIND_ICONS: Record<MaterialGalleryKind, typeof Folder> = {
  sources: Folder,
  text: Document,
  media: Images,
  conversation: Chat,
  connector: Link,
  write: Edit,
  voice: Voice5BarsSoundwave,
  activity: Clock,
  people: Nodes,
  moments: Images,
  todos: Calendar,
  settings: SettingsSlider,
};

const DEFAULT_ART_BY_KIND: Record<MaterialGalleryKind, string> = {
  sources: '/art/arc-documents.jpg',
  text: '/art/arc-documents.jpg',
  media: '/art/arc-photos.jpg',
  conversation: '/art/arc-chat.jpg',
  connector: '/art/arc-vault.jpg',
  write: '/art/arc-todos.jpg',
  voice: '/art/arc-voice.jpg',
  activity: '/art/arc-activity.jpg',
  people: '/art/arc-people.jpg',
  moments: '/art/arc-moments.jpg',
  todos: '/art/arc-todos.jpg',
  settings: '/art/arc-vault.jpg',
};

function computeSlot(position: number, activeIndex: number, total: number): number {
  let offset = position - activeIndex;
  const half = Math.floor(total / 2);
  if (offset > half) offset -= total;
  if (offset < -half) offset += total;
  if (total % 2 === 0 && offset === -half) offset = half;
  return offset;
}

/** Curved arc source & memory showcase adapted from Auday's inverted-arch motion physics
 *  and tactile botanical halftone + micro-specimen card craft. */
export function MaterialGallery({
  items,
  onOpen,
  initialActiveId,
}: {
  items: MaterialGalleryItem[];
  onOpen: (id: string) => void;
  initialActiveId?: string;
}) {
  const [activeId, setActiveId] = useState(() => initialActiveId || items[0]?.id);
  const [drag, setDrag] = useState(0);
  const gesture = useRef<{ x: number; y: number; pointer: number; swiping: boolean } | undefined>(
    undefined,
  );
  const wheelState = useRef<{ acc: number; turned: boolean; timer: number | null }>({
    acc: 0,
    turned: false,
    timer: null,
  });
  const suppressClick = useRef(false);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const prevSlotsRef = useRef(new Map<string, number>());
  const keyboardTarget = useRef<string | undefined>(undefined);
  const stageId = useId();

  const index = Math.max(
    0,
    items.findIndex(item => item.id === activeId),
  );
  const current = items[index];

  useEffect(() => {
    if (!items.some(item => item.id === activeId)) {
      setActiveId(initialActiveId || items[0]?.id);
    }
  }, [items, activeId, initialActiveId]);

  useEffect(() => {
    const wheel = wheelState.current;
    return () => {
      if (wheel.timer !== null) window.clearTimeout(wheel.timer);
    };
  }, []);

  const choose = (next: number, keyboard = false) => {
    const id = items[next]?.id;
    if (!id) return;
    if (keyboard) keyboardTarget.current = id;
    setActiveId(id);
  };

  const move = (step: number, keyboard = false) => {
    if (items.length) choose((index + step + items.length) % items.length, keyboard);
  };

  useEffect(() => {
    if (keyboardTarget.current === activeId) {
      cards.current.get(activeId)?.focus({ preventScroll: true });
      keyboardTarget.current = undefined;
    }
  }, [activeId]);

  const half = Math.floor(items.length / 2);
  const slotMeta = items.map((item, position) => {
    const slot = computeSlot(position, index, items.length);
    const prevSlot = prevSlotsRef.current.get(item.id);
    const isJump = prevSlot !== undefined && Math.abs(slot - prevSlot) > Math.max(1, half);
    return { item, position, slot, isJump };
  });

  useEffect(() => {
    const nextMap = new Map<string, number>();
    for (const entry of slotMeta) nextMap.set(entry.item.id, entry.slot);
    prevSlotsRef.current = nextMap;
  });

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    suppressClick.current = false;
    gesture.current = {
      x: event.clientX,
      y: event.clientY,
      pointer: event.pointerId,
      swiping: false,
    };
  }

  function slide(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (!start || start.pointer !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.swiping && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
      gesture.current = undefined;
      return;
    }
    if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
      start.swiping = true;
      suppressClick.current = true;
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    }
    if (start.swiping) setDrag(Math.max(-160, Math.min(160, dx * 0.65)));
  }

  function end(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const start = gesture.current;
    if (!start || start.pointer !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!cancelled && start.swiping && Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      move(dx < 0 ? 1 : -1);
    }
    gesture.current = undefined;
    setDrag(0);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    const dx = Math.abs(event.deltaX) > 0 ? event.deltaX : event.shiftKey ? event.deltaY : 0;
    const dy = event.shiftKey ? 0 : event.deltaY;
    if (!dx || Math.abs(dx) < Math.abs(dy) * 1.3) return;
    event.preventDefault();

    const state = wheelState.current;
    if (state.timer !== null) window.clearTimeout(state.timer);
    state.timer = window.setTimeout(() => {
      state.acc = 0;
      state.turned = false;
      state.timer = null;
    }, 180);

    if (state.turned) return;
    state.acc += dx;
    if (Math.abs(state.acc) >= 28) {
      state.turned = true;
      move(state.acc > 0 ? 1 : -1);
    }
  }

  if (!current) return null;

  return (
    <section
      className="material-gallery"
      aria-label={t('资料接入画廊', 'Source gallery')}
      aria-roledescription={t('可左右切换的环形卡片画廊', 'Curved arc carousel')}
    >
      <div
        id={stageId}
        className={`material-gallery-stage${drag ? ' is-dragging' : ''}`}
        onPointerDown={begin}
        onPointerMove={slide}
        onPointerUp={event => end(event)}
        onPointerCancel={event => end(event, true)}
        onWheel={handleWheel}
        onKeyDown={event => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            move(event.key === 'ArrowRight' ? 1 : -1, true);
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            choose(event.key === 'Home' ? 0 : items.length - 1, true);
          }
        }}
      >
        <div
          className={`material-arc-track${drag ? ' is-dragging' : ''}`}
          style={{ '--arc-drag': `${drag}px` } as CSSProperties}
        >
          {slotMeta.map(({ item, slot, isJump }) => {
            const selected = slot === 0;
            const clampedSlot = Math.max(-4, Math.min(4, slot));
            const Icon = KIND_ICONS[item.kind] || Folder;
            const status =
              item.availability === 'connected'
                ? t('已连接', 'Connected')
                : item.availability === 'material'
                  ? t('已有资料', 'Materials added')
                  : '';

            return (
              <button
                key={item.id}
                type="button"
                className={
                  `material-gallery-cover is-${item.kind}` +
                  (selected ? ' is-current' : '') +
                  (item.availability ? ' has-connection' : '')
                }
                data-slot={String(clampedSlot)}
                data-jump={isJump ? 'true' : undefined}
                ref={node => {
                  if (node) cards.current.set(item.id, node);
                  else cards.current.delete(item.id);
                }}
                tabIndex={selected ? 0 : -1}
                aria-label={
                  (selected
                    ? t(`打开${item.title}`, `Open ${item.title}`)
                    : t(`切换到${item.title}`, `Show ${item.title}`)) +
                  (item.metric ? ` ${item.metric}${item.metricUnit || ''}` : '') +
                  (status ? t(`，${status}`, `, ${status}`) : '')
                }
                aria-current={selected ? 'true' : undefined}
                aria-disabled={selected && item.disabled ? true : undefined}
                onClick={() => {
                  if (suppressClick.current) {
                    suppressClick.current = false;
                    return;
                  }
                  if (!selected) setActiveId(item.id);
                  else if (!item.disabled) onOpen(item.id);
                }}
              >
                <img
                  className="material-gallery-art"
                  src={item.artSrc || DEFAULT_ART_BY_KIND[item.kind]}
                  alt=""
                  draggable={false}
                  decoding="async"
                />
                <span className="material-gallery-scrim" aria-hidden="true" />

                <span className="material-gallery-face">
                  <span className="material-gallery-top">
                    <span className="material-gallery-mark" aria-hidden="true">
                      {item.icon || <Icon />}
                    </span>
                    {item.badge && <span className="material-gallery-badge">{item.badge}</span>}
                  </span>

                  <span className="material-gallery-foot">
                    <span className="material-gallery-title">{item.title}</span>

                    {item.metric ? (
                      <span className="material-gallery-metric">
                        <strong>{item.metric}</strong>
                        {item.metricUnit && <small>{item.metricUnit}</small>}
                      </span>
                    ) : status ? (
                      <span className="material-gallery-status">
                        <Check aria-hidden="true" />
                        <span>{status}</span>
                      </span>
                    ) : (
                      <span className="material-gallery-status is-subtle">
                        {t('待接入', 'Available')}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Cross-fading active caption & action */}
      <div className="material-arc-caption-wrap">
        {items.map(item => {
          const isCurrent = item.id === current.id;
          return (
            <div
              key={item.id}
              className="material-arc-caption"
              aria-hidden={!isCurrent}
              data-active={isCurrent ? 'true' : 'false'}
            >
              <p className="material-arc-caption-desc">{item.description}</p>
              <button
                type="button"
                className="material-arc-cta"
                tabIndex={isCurrent ? 0 : -1}
                disabled={item.disabled}
                onClick={() => !item.disabled && onOpen(item.id)}
              >
                <span>{item.actionLabel || t(`进入${item.title}`, `Open ${item.title}`)}</span>
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>

      <div
        className="material-gallery-navigation"
        aria-label={t('切换资料入口', 'Choose a source')}
      >
        {items.map((item, position) => (
          <button
            key={item.id}
            type="button"
            className={`material-gallery-indicator${position === index ? ' is-current' : ''}`}
            aria-label={t(
              `第 ${position + 1} 项，共 ${items.length} 项：${item.title}`,
              `${position + 1} of ${items.length}: ${item.title}`,
            )}
            aria-current={position === index ? 'true' : undefined}
            aria-controls={stageId}
            onClick={() => choose(position)}
          >
            <span aria-hidden="true" />
          </button>
        ))}
      </div>

      <span className="material-gallery-announcement" role="status" aria-live="polite">
        {current.title}
      </span>
    </section>
  );
}
