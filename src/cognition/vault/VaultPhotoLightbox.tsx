import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ChatCompose,
  ChevronLeft,
  ChevronRight,
  Download,
  Folder,
  InfoCircle,
  MapPin,
  Users,
  X,
} from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultPhotoItem } from '../../../shared/contracts';
import { OpticsGlassScene, OpticsGlassSurface } from '../../design-system/LiquidGlassOptics';
import { t } from '../../i18n';
import { navigateToVaultPerson, twinVaultApi } from './useTwinVault';
import './VaultStyles.css';

export function VaultPhotoGrid({
  photos,
  maxVisible = 10,
  onSelect,
}: {
  photos: TwinVaultPhotoItem[];
  maxVisible?: number;
  onSelect: (index: number) => void;
}) {
  const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());
  const [loadedIds, setLoadedIds] = useState<Set<string>>(() => new Set());

  const validEntries = photos
    .map((photo, index) => ({ photo, index }))
    .filter(({ photo }) => !failedIds.has(photo.id));

  if (validEntries.length === 0) return null;

  const overflowCount = validEntries.length > maxVisible ? validEntries.length - maxVisible : 0;
  const visible = overflowCount > 0 ? validEntries.slice(0, maxVisible) : validEntries;

  return (
    <div className="vault-photo-grid">
      {visible.map(({ photo, index }, slotIdx) => {
        const isOverflowTile = overflowCount > 0 && slotIdx === visible.length - 1;
        const caption = [photo.city, photo.people?.slice(0, 2).join('、')]
          .filter(Boolean)
          .join(' ');
        return (
          <button
            key={photo.id}
            type="button"
            className={`vault-photo-thumb${loadedIds.has(photo.id) ? ' is-loaded' : ''}`}
            aria-label={photo.description || photo.date}
            onClick={() => onSelect(index)}
          >
            <img
              src={photo.thumbnailUrl}
              alt={photo.description || photo.date}
              loading="lazy"
              decoding="async"
              onLoad={() =>
                setLoadedIds(prev => {
                  if (prev.has(photo.id)) return prev;
                  const next = new Set(prev);
                  next.add(photo.id);
                  return next;
                })
              }
              onError={() =>
                setFailedIds(prev => {
                  if (prev.has(photo.id)) return prev;
                  const next = new Set(prev);
                  next.add(photo.id);
                  return next;
                })
              }
            />
            {isOverflowTile ? (
              <span className="vault-photo-overflow">+{overflowCount + 1}</span>
            ) : caption ? (
              <span className="vault-photo-thumb-meta">{caption}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function VaultPhotoLightbox({
  photos,
  index,
  onChangeIndex,
  onClose,
  onCreateTask,
}: {
  photos: TwinVaultPhotoItem[];
  index: number;
  onChangeIndex: (next: number) => void;
  onClose: () => void;
  onCreateTask?: (prompt: string) => void | Promise<void>;
}) {
  const photo = photos[index];
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const [useFallback, setUseFallback] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [revealState, setRevealState] = useState<'idle' | 'working' | 'revealed'>('idle');

  useEffect(() => {
    setPreviewLoaded(false);
    setUseFallback(false);
    setZoom(1);
    setRevealState('idle');
  }, [photo?.id]);

  async function handleRevealOrOpenOriginal() {
    if (!photo || revealState === 'working') return;
    setRevealState('working');
    try {
      const res = await twinVaultApi.revealPhoto(photo.id);
      if (res?.revealed) {
        setRevealState('revealed');
        window.setTimeout(() => setRevealState('idle'), 2200);
        return;
      }
      const target = res?.fallbackUrl || photo.originalUrl || photo.previewUrl;
      if (target) window.open(target, '_blank', 'noopener,noreferrer');
    } catch {
      const target = photo.originalUrl || photo.previewUrl;
      if (target) window.open(target, '_blank', 'noopener,noreferrer');
    } finally {
      setRevealState(prev => (prev === 'working' ? 'idle' : prev));
    }
  }

  useEffect(() => {
    if (!photo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && index > 0) onChangeIndex(index - 1);
      else if (e.key === 'ArrowRight' && index < photos.length - 1) onChangeIndex(index + 1);
      else if (e.key === 'i' || e.key === 'I') setInfoOpen(prev => !prev);
      else if (e.key === '+' || e.key === '=') setZoom(z => Math.min(3, +(z + 0.5).toFixed(2)));
      else if (e.key === '-') setZoom(z => Math.max(1, +(z - 0.5).toFixed(2)));
      else if (e.key === '0') setZoom(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [photo, index, photos.length, onChangeIndex, onClose]);

  if (!photo || typeof document === 'undefined') return null;

  const stripStart = Math.max(0, Math.min(photos.length - 13, index - 6));
  const stripEnd = Math.min(photos.length, stripStart + 13);
  const filmstrip = photos.slice(stripStart, stripEnd);

  const takenLabel = (() => {
    const raw = String(photo.takenAt || '').trim();
    if (!raw) return photo.date || '';
    // If takenAt carries an explicit timezone (Z or ±HH:MM), convert to the user's local timezone.
    if (/(?:Z|[+-]\d{2}:?\d{2})$/u.test(raw)) {
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        const hh = String(parsed.getHours()).padStart(2, '0');
        const mm = String(parsed.getMinutes()).padStart(2, '0');
        return `${y}-${m}-${d} ${hh}:${mm}`;
      }
    }
    return raw.replace('T', ' ').slice(0, 16);
  })();

  return createPortal(
    <div
      className="vault-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('照片预览', 'Photo preview')}
      onClick={onClose}
    >
      <div
        className={`vault-lightbox-shell${infoOpen ? ' has-info' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        <OpticsGlassScene
          className="vault-lightbox-main is-optics-scene"
          appearance="dark"
          material="clear"
          backdrop="#090a0e"
          adaptive={true}
          specular={true}
        >
          <header className="vault-lightbox-bar">
            <OpticsGlassSurface
              className="vault-lightbox-optics-pill"
              radius="capsule"
              material="clear"
              appearance="dark"
              floating={true}
              specular={true}
            >
              <div className="vault-lightbox-meta">
                <strong>{takenLabel}</strong>
                {photo.city && <span>{photo.city}</span>}
                {photo.people && photo.people.length > 0 && <span>{photo.people.join('、')}</span>}
                <span className="vault-lightbox-counter">
                  {index + 1} / {photos.length}
                </span>
              </div>
            </OpticsGlassSurface>
            <OpticsGlassSurface
              className="vault-lightbox-optics-actions"
              radius="capsule"
              material="clear"
              appearance="dark"
              floating={true}
              specular={true}
            >
              <div className="vault-lightbox-bar-actions">
                {photo.type !== 'video' && (
                  <button
                    type="button"
                    className="vault-lightbox-zoom-pill"
                    title={t('切换缩放（+ / - / 双击图片）', 'Toggle zoom (+ / - / double-click)')}
                    onClick={() => setZoom(z => (z > 1 ? 1 : 2))}
                  >
                    {zoom === 1 ? '1×' : `${zoom.toFixed(1).replace(/\.0$/, '')}×`}
                  </button>
                )}
                {photo.originalUrl && (
                  <button
                    type="button"
                    className="vault-lightbox-close"
                    title={
                      revealState === 'revealed'
                        ? t('已在访达中显示', 'Revealed in Finder')
                        : t('在访达中显示或查看原图', 'Reveal in Finder or open original')
                    }
                    aria-label={t('在访达中显示或查看原图', 'Reveal in Finder or open original')}
                    onClick={() => void handleRevealOrOpenOriginal()}
                  >
                    <Folder />
                  </button>
                )}
                {photo.originalUrl && (
                  <a
                    className="vault-lightbox-close"
                    href={photo.originalUrl}
                    download={photo.fileName || true}
                    target="_blank"
                    rel="noreferrer"
                    title={t('下载原图', 'Download original')}
                    aria-label={t('下载原图', 'Download original')}
                  >
                    <Download />
                  </a>
                )}
                <button
                  type="button"
                  className={`vault-lightbox-close${infoOpen ? ' is-active' : ''}`}
                  aria-label={t('照片信息', 'Photo info')}
                  aria-pressed={infoOpen}
                  title={t('照片信息（I）', 'Photo info (I)')}
                  onClick={() => setInfoOpen(prev => !prev)}
                >
                  <InfoCircle />
                </button>
                <button
                  type="button"
                  className="vault-lightbox-close"
                  aria-label={t('关闭预览', 'Close preview')}
                  onClick={onClose}
                >
                  <X />
                </button>
              </div>
            </OpticsGlassSurface>
          </header>

          <div
            className={`vault-lightbox-frame${zoom > 1 ? ' is-zoomed' : ''}`}
            onWheel={e => {
              if (!e.ctrlKey && !e.metaKey) return;
              e.preventDefault();
              setZoom(z =>
                Math.max(1, Math.min(3, +(z + (e.deltaY < 0 ? 0.25 : -0.25)).toFixed(2))),
              );
            }}
          >
            {index > 0 && (
              <button
                type="button"
                className="vault-lightbox-nav is-prev"
                aria-label={t('上一张', 'Previous photo')}
                onClick={() => onChangeIndex(index - 1)}
              >
                <ChevronLeft />
              </button>
            )}

            <div
              className="vault-lightbox-media-stack"
              onDoubleClick={() => {
                if (photo.type !== 'video') setZoom(z => (z > 1 ? 1 : 2));
              }}
            >
              {photo.type === 'video' && (photo.videoUrl || photo.originalUrl) ? (
                <video
                  key={photo.id}
                  src={photo.videoUrl || photo.originalUrl}
                  poster={photo.previewUrl || photo.thumbnailUrl}
                  controls
                  playsInline
                  autoPlay
                  className="vault-lightbox-video"
                />
              ) : (
                <>
                  {!previewLoaded && photo.thumbnailUrl && (
                    <img
                      src={photo.thumbnailUrl}
                      alt=""
                      aria-hidden="true"
                      className="vault-lightbox-img is-placeholder"
                    />
                  )}
                  <img
                    key={photo.id}
                    src={useFallback ? photo.thumbnailUrl : photo.previewUrl}
                    alt={photo.description || photo.date}
                    className={`vault-lightbox-img${previewLoaded || useFallback ? ' is-ready' : ''}`}
                    style={
                      zoom > 1
                        ? { transform: `scale(${zoom})`, cursor: 'zoom-out' }
                        : { cursor: 'zoom-in' }
                    }
                    onClick={() => setZoom(z => (z > 1 ? 1 : 2))}
                    onLoad={() => setPreviewLoaded(true)}
                    onError={() => {
                      if (
                        !useFallback &&
                        photo.thumbnailUrl &&
                        photo.thumbnailUrl !== photo.previewUrl
                      ) {
                        setUseFallback(true);
                      } else {
                        setPreviewLoaded(true);
                      }
                    }}
                  />
                </>
              )}
            </div>

            {index < photos.length - 1 && (
              <button
                type="button"
                className="vault-lightbox-nav is-next"
                aria-label={t('下一张', 'Next photo')}
                onClick={() => onChangeIndex(index + 1)}
              >
                <ChevronRight />
              </button>
            )}
          </div>

          <footer className="vault-lightbox-footer">
            {photo.description && <p className="vault-lightbox-caption">{photo.description}</p>}

            {photos.length > 1 && (
              <OpticsGlassSurface
                className="vault-lightbox-optics-filmstrip"
                radius={18}
                material="clear"
                appearance="dark"
                floating={true}
                specular={true}
              >
                <div
                  className="vault-lightbox-filmstrip"
                  aria-label={t('快速切换照片', 'Filmstrip')}
                >
                  {filmstrip.map((item, offset) => {
                    const targetIdx = stripStart + offset;
                    const active = targetIdx === index;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`vault-filmstrip-thumb${active ? ' is-active' : ''}`}
                        aria-label={`${targetIdx + 1}`}
                        aria-current={active ? 'true' : undefined}
                        onClick={() => onChangeIndex(targetIdx)}
                      >
                        <img src={item.thumbnailUrl} alt="" loading="lazy" />
                      </button>
                    );
                  })}
                </div>
              </OpticsGlassSurface>
            )}
          </footer>
        </OpticsGlassScene>

        {infoOpen && (
          <aside className="vault-lightbox-info" aria-label={t('照片详情', 'Photo details')}>
            <div className="vault-lightbox-info-head">
              <h3>{t('详细信息', 'Info')}</h3>
              <button
                type="button"
                className="vault-lightbox-close"
                aria-label={t('关闭信息栏', 'Close info')}
                onClick={() => setInfoOpen(false)}
              >
                <X />
              </button>
            </div>

            <dl className="vault-lightbox-exif">
              <div>
                <dt>{t('拍摄时间', 'Captured')}</dt>
                <dd>{takenLabel || t('未知', 'Unknown')}</dd>
              </div>
              {(photo.city || photo.country) && (
                <div>
                  <dt>
                    <MapPin />
                    <span>{t('拍摄地点', 'Location')}</span>
                  </dt>
                  <dd>{[photo.country, photo.city].filter(Boolean).join(' ')}</dd>
                </div>
              )}
              {(photo.camera || photo.lens) && (
                <div>
                  <dt>
                    <Camera />
                    <span>{t('相机与镜头', 'Camera')}</span>
                  </dt>
                  <dd>
                    {photo.camera && <div>{photo.camera}</div>}
                    {photo.lens && <small>{photo.lens}</small>}
                  </dd>
                </div>
              )}
              {photo.width && photo.height && (
                <div>
                  <dt>{t('分辨率', 'Resolution')}</dt>
                  <dd>
                    {photo.width} × {photo.height}
                  </dd>
                </div>
              )}
              {photo.fileName && (
                <div>
                  <dt>{t('文件名', 'File')}</dt>
                  <dd className="is-mono">{photo.fileName}</dd>
                </div>
              )}
            </dl>

            {photo.people && photo.people.length > 0 && (
              <div className="vault-lightbox-people">
                <h4>
                  <Users />
                  <span>{t('画面人物', 'People')}</span>
                </h4>
                <div className="vault-lightbox-people-chips">
                  {photo.people.map(name => (
                    <button
                      key={name}
                      type="button"
                      className="vault-lightbox-chip"
                      onClick={() => {
                        onClose();
                        navigateToVaultPerson(name);
                      }}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {onCreateTask && (
              <button
                type="button"
                className="vault-lightbox-action"
                onClick={() => {
                  onClose();
                  void onCreateTask(
                    t(
                      `帮我结合 ${photo.date}${photo.city ? ` 在${photo.city}` : ''}${photo.people?.length ? ` 与${photo.people.join('、')}` : ''} 的这张照片以及当天的语音/活动记忆，回顾一下当时的背景。`,
                      `Review the context around this photo from ${photo.date}${photo.city ? ` in ${photo.city}` : ''} using my memories from that day.`,
                    ),
                  );
                }}
              >
                <ChatCompose />
                <span>{t('结合当天记忆发问', 'Ask about this day')}</span>
              </button>
            )}
          </aside>
        )}
      </div>
    </div>,
    document.body,
  );
}
