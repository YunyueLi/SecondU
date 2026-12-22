import { useEffect, useState } from 'react';
import { Heart, MapPin } from '@openai/apps-sdk-ui/components/Icon';
import type { TwinVaultMomentItem, TwinVaultPhotoItem } from '../../../shared/contracts';
import { t } from '../../i18n';

const COLLAPSED_LIKE_COUNT = 10;

function formatClock(raw?: string): string {
  if (!raw) return '';
  const match = raw.match(/(\d{2}:\d{2})/);
  return match ? match[1] : raw;
}

function MomentAuthorAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [name, avatarUrl]);
  return (
    <span className="vault-moment-avatar" aria-hidden="true">
      {avatarUrl && !failed ? (
        <img
          src={avatarUrl}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        Array.from(name.trim())[0] || '?'
      )}
    </span>
  );
}

export function VaultMomentCard({
  moment,
  showAuthor = false,
  showFullTimestamp = false,
  onOpenLightbox,
}: {
  moment: TwinVaultMomentItem;
  showAuthor?: boolean;
  showFullTimestamp?: boolean;
  onOpenLightbox?: (photos: TwinVaultPhotoItem[], index: number) => void;
}) {
  const [likesExpanded, setLikesExpanded] = useState(false);
  const [failedMedia, setFailedMedia] = useState<Set<number>>(() => new Set());

  const likes = moment.likes || [];
  const comments = moment.comments || [];
  const hasMoreLikes = likes.length > COLLAPSED_LIKE_COUNT;
  const visibleLikes =
    likesExpanded || !hasMoreLikes ? likes : likes.slice(0, COLLAPSED_LIKE_COUNT);

  const timeDisplay = showFullTimestamp
    ? moment.timestamp?.slice(0, 16) || moment.date
    : formatClock(moment.timestamp);

  const rawMedia = moment.media || [];
  const liveMedia = rawMedia.map((m, idx) => ({ ...m, idx })).filter(m => !failedMedia.has(m.idx));

  const gridClass =
    liveMedia.length === 1
      ? 'vault-moment-grid is-single'
      : liveMedia.length === 2 || liveMedia.length === 4
        ? 'vault-moment-grid is-quad'
        : 'vault-moment-grid is-multi';

  function openPhoto(clickedIdx: number) {
    if (!onOpenLightbox || liveMedia.length === 0) return;
    const photos: TwinVaultPhotoItem[] = liveMedia.map(m => ({
      id: `${moment.id}-${m.idx}`,
      takenAt: moment.timestamp,
      date: moment.date,
      description: [moment.author, moment.text].filter(Boolean).join('：').slice(0, 140),
      thumbnailUrl: m.thumbUrl,
      previewUrl: m.previewUrl,
    }));
    const hit = Math.max(
      0,
      liveMedia.findIndex(m => m.idx === clickedIdx),
    );
    onOpenLightbox(photos, hit);
  }

  return (
    <article className="vault-moment-entry">
      {showAuthor && moment.author && (
        <div className="vault-moment-author">
          <MomentAuthorAvatar name={moment.author} avatarUrl={moment.authorAvatarUrl} />
          <strong>{moment.author}</strong>
          {moment.isSelf && <span className="vault-scope-tag">{t('我', 'Me')}</span>}
        </div>
      )}

      {moment.text && <p className="vault-moment-text">{moment.text}</p>}

      {liveMedia.length > 0 && (
        <div className={gridClass}>
          {liveMedia.map(item => (
            <button
              key={item.idx}
              type="button"
              className="vault-moment-photo-tile"
              aria-label={t('查看大图', 'View photo')}
              onClick={() => openPhoto(item.idx)}
            >
              <img
                src={item.thumbUrl}
                alt=""
                loading="lazy"
                decoding="async"
                onError={() =>
                  setFailedMedia(prev => {
                    if (prev.has(item.idx)) return prev;
                    const next = new Set(prev);
                    next.add(item.idx);
                    return next;
                  })
                }
              />
            </button>
          ))}
        </div>
      )}

      {moment.linkTitle &&
        (moment.linkUrl ? (
          <a
            href={moment.linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="vault-moment-link"
          >
            {moment.linkTitle}
          </a>
        ) : (
          <span className="vault-moment-link">{moment.linkTitle}</span>
        ))}

      <div className="vault-moment-meta">
        {timeDisplay && <span>{timeDisplay}</span>}
        {moment.location && (
          <span className="vault-moment-meta-item">
            <MapPin />
            <span>{moment.location}</span>
          </span>
        )}
      </div>

      {(likes.length > 0 || comments.length > 0) && (
        <div className="vault-moment-social">
          {likes.length > 0 && (
            <div className="vault-moment-likes-row">
              <Heart className="vault-moment-heart" aria-hidden="true" />
              <div className="vault-moment-likes-copy">
                <span>{visibleLikes.join('、')}</span>
                {hasMoreLikes && !likesExpanded && (
                  <button
                    type="button"
                    className="vault-moment-expand"
                    onClick={() => setLikesExpanded(true)}
                  >
                    {t(
                      `等 ${likes.length} 人赞过`,
                      `and ${likes.length - COLLAPSED_LIKE_COUNT} more`,
                    )}
                  </button>
                )}
                {hasMoreLikes && likesExpanded && (
                  <button
                    type="button"
                    className="vault-moment-expand"
                    onClick={() => setLikesExpanded(false)}
                  >
                    {t('收起', 'Show less')}
                  </button>
                )}
              </div>
            </div>
          )}

          {comments.length > 0 && (
            <div className="vault-moment-comments-list">
              {comments.map((c, ci) => (
                <div key={ci} className="vault-moment-comment-line">
                  <strong>{c.from}</strong>
                  {c.to && (
                    <>
                      <span className="vault-moment-reply-sep">{t(' 回复 ', ' to ')}</span>
                      <strong>{c.to}</strong>
                    </>
                  )}
                  <span className="vault-moment-reply-sep">：</span>
                  <span>{c.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
