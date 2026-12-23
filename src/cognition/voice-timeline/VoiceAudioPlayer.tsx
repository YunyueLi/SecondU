import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Pause, PlayTriangle } from '@openai/apps-sdk-ui/components/Icon';
import type { VoiceTimelineAudioSegment } from '../../../shared/contracts';
import { t } from '../../i18n';

function SkipBack15Icon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 5a7 7 0 1 1-6.32 4"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <path
        d="M9.6 2.8 12.2 5 9.6 7.2"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="12"
        y="15.3"
        textAnchor="middle"
        fill="currentColor"
        fontSize="7.4"
        fontWeight="650"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        15
      </text>
    </svg>
  );
}

function SkipForward15Icon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 5a7 7 0 1 0 6.32 4"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <path
        d="M14.4 2.8 11.8 5l2.6 2.2"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="12"
        y="15.3"
        textAnchor="middle"
        fill="currentColor"
        fontSize="7.4"
        fontWeight="650"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        15
      </text>
    </svg>
  );
}

export interface VoiceSeekTarget {
  seq: number;
  segmentIndex: number;
  offsetSec: number;
  autoplay?: boolean;
}

export interface VoicePlaybackState {
  segmentIndex: number;
  currentSec: number;
  playing: boolean;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatWallClock(startMs: number | undefined, offsetSec: number): string | null {
  if (!Number.isFinite(startMs)) return null;
  const date = new Date(Number(startMs) + Math.max(0, offsetSec) * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
}

export function VoiceAudioPlayer({
  episodeId,
  segments,
  seekTarget,
  onPlaybackChange,
}: {
  episodeId: string;
  segments: VoiceTimelineAudioSegment[];
  seekTarget: VoiceSeekTarget | null;
  onPlaybackChange?: (state: VoicePlaybackState) => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const pendingSeekRef = useRef<{ offsetSec: number; autoplay: boolean } | null>(null);
  const lastHandledSeekSeqRef = useRef(0);
  const segmentIndexRef = useRef(0);
  const lastNotifiedRef = useRef<{
    segmentIndex: number;
    wholeSec: number;
    playing: boolean;
  } | null>(null);
  const [segmentIndex, setSegmentIndex] = useState(0);
  segmentIndexRef.current = segmentIndex;
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(segments[0]?.durationSeconds || 0);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [scrubbing, setScrubbing] = useState(false);
  const scrubRef = useRef<HTMLDivElement>(null);

  const speed = SPEED_OPTIONS[speedIndex];
  const segment = segments[segmentIndex] ?? segments[0];

  useEffect(() => {
    setSegmentIndex(0);
    setPlaying(false);
    setCurrentSec(0);
    setDurationSec(segments[0]?.durationSeconds || 0);
    setMenuOpen(false);
    setAudioError('');
    pendingSeekRef.current = null;
  }, [episodeId, segments]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed, segment?.url]);

  useEffect(() => {
    const wholeSec = Math.floor(currentSec);
    const prev = lastNotifiedRef.current;
    if (
      prev &&
      prev.segmentIndex === segmentIndex &&
      prev.wholeSec === wholeSec &&
      prev.playing === playing
    ) {
      return;
    }
    lastNotifiedRef.current = { segmentIndex, wholeSec, playing };
    onPlaybackChange?.({ segmentIndex, currentSec: wholeSec, playing });
  }, [segmentIndex, currentSec, playing, onPlaybackChange]);

  useEffect(() => {
    if (!seekTarget || !segments.length) return;
    if (seekTarget.seq === lastHandledSeekSeqRef.current) return;
    lastHandledSeekSeqRef.current = seekTarget.seq;
    const clampedIdx = Math.max(0, Math.min(segments.length - 1, seekTarget.segmentIndex));
    const clampedOffset = Math.max(0, seekTarget.offsetSec);
    setAudioError('');
    if (clampedIdx === segmentIndexRef.current && audioRef.current) {
      const audio = audioRef.current;
      if (audio.readyState >= 1) {
        audio.currentTime = Math.min(
          clampedOffset,
          Number.isFinite(audio.duration) ? audio.duration : clampedOffset,
        );
        setCurrentSec(audio.currentTime);
        if (seekTarget.autoplay) {
          void audio.play().catch(() => {});
        }
      } else {
        pendingSeekRef.current = { offsetSec: clampedOffset, autoplay: !!seekTarget.autoplay };
        audio.load();
      }
      return;
    }
    pendingSeekRef.current = { offsetSec: clampedOffset, autoplay: !!seekTarget.autoplay };
    setSegmentIndex(clampedIdx);
    setCurrentSec(clampedOffset);
    setDurationSec(segments[clampedIdx]?.durationSeconds || 0);
    // Notify parent immediately so transcript highlight and wall clock lock onto the seek target on frame 0
    lastNotifiedRef.current = {
      segmentIndex: clampedIdx,
      wholeSec: Math.floor(clampedOffset),
      playing: Boolean(seekTarget.autoplay || playing),
    };
    onPlaybackChange?.({
      segmentIndex: clampedIdx,
      currentSec: clampedOffset,
      playing: Boolean(seekTarget.autoplay || playing),
    });
  }, [seekTarget, segments]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setAudioError('');
    if (audio.paused) {
      void audio.play().catch(() => {
        setAudioError(t('无法播放此音频段落。', 'Unable to play this audio segment.'));
      });
    } else {
      audio.pause();
    }
  }, []);

  const skipBy = useCallback(
    (deltaSec: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationSec;
      const next = Math.max(0, Math.min(maxDur || 0, audio.currentTime + deltaSec));
      audio.currentTime = next;
      setCurrentSec(next);
    },
    [durationSec],
  );

  if (!segment) return null;

  const effectiveDuration = durationSec > 0 ? durationSec : segment.durationSeconds || 0;
  const maxSlider = Math.max(1, Math.round(effectiveDuration * 10) / 10);
  const clampedCurrent = Math.min(currentSec, maxSlider);
  const progressRatio = Math.max(0, Math.min(1, clampedCurrent / maxSlider));
  const progressPct = progressRatio * 100;
  const wallClock = formatWallClock(segment.startMs, currentSec);
  const speedLabel = speed % 1 === 0 ? `${speed.toFixed(1)}×` : `${speed}×`;

  const seekByClientX = (clientX: number) => {
    const el = scrubRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const next = ratio * maxSlider;
    setCurrentSec(next);
    if (audioRef.current) audioRef.current.currentTime = next;
  };

  return (
    <div className="vt-player-dock" role="region" aria-label={t('语音播放器', 'Voice player')}>
      <audio
        ref={audioRef}
        src={segment.url}
        preload="metadata"
        onLoadedMetadata={event => {
          const audio = event.currentTarget;
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            setDurationSec(audio.duration);
          }
          audio.playbackRate = speed;
          const pending = pendingSeekRef.current;
          if (pending) {
            pendingSeekRef.current = null;
            audio.currentTime = Math.min(
              pending.offsetSec,
              Number.isFinite(audio.duration) ? audio.duration : pending.offsetSec,
            );
            setCurrentSec(audio.currentTime);
            if (pending.autoplay) {
              void audio.play().catch(() => {});
            }
          }
        }}
        onTimeUpdate={event => {
          setCurrentSec(event.currentTarget.currentTime);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          if (segmentIndex + 1 < segments.length) {
            pendingSeekRef.current = { offsetSec: 0, autoplay: true };
            setSegmentIndex(segmentIndex + 1);
            setCurrentSec(0);
            setDurationSec(segments[segmentIndex + 1]?.durationSeconds || 0);
          } else {
            setPlaying(false);
          }
        }}
        onError={() => {
          setPlaying(false);
          setAudioError(t('音频加载失败或格式暂不支持。', 'Audio could not be loaded.'));
        }}
      />

      <div className={`vt-player-bar lg-surface${scrubbing ? ' is-scrubbing' : ''}`}>
        <div className="vt-player-controls">
          <button
            type="button"
            className="vt-player-skip"
            aria-label={t('快退 15 秒', 'Back 15 seconds')}
            onClick={() => skipBy(-15)}
          >
            <SkipBack15Icon />
          </button>
          <button
            type="button"
            className={`vt-player-play${playing ? ' is-playing' : ' is-paused'}`}
            aria-label={playing ? t('暂停播放', 'Pause') : t('开始播放', 'Play')}
            onClick={togglePlay}
          >
            {playing ? <Pause /> : <PlayTriangle />}
          </button>
          <button
            type="button"
            className="vt-player-skip"
            aria-label={t('快进 15 秒', 'Forward 15 seconds')}
            onClick={() => skipBy(15)}
          >
            <SkipForward15Icon />
          </button>
        </div>

        <div className="vt-player-progress">
          <div className="vt-player-time-row">
            <span className="vt-player-clock">
              {audioError
                ? audioError
                : wallClock ||
                  (segment.startClock && segment.endClock
                    ? `${segment.startClock}–${segment.endClock}`
                    : t('原声回放', 'Audio playback'))}
            </span>
            <span className="vt-player-time">
              {formatSeconds(currentSec)} / {formatSeconds(effectiveDuration)}
            </span>
          </div>
          <div
            ref={scrubRef}
            role="slider"
            tabIndex={0}
            className={`vt-scrub-hit${scrubbing ? ' is-dragging' : ''}`}
            aria-label={t('播放进度', 'Playback progress')}
            aria-valuemin={0}
            aria-valuemax={Math.round(maxSlider)}
            aria-valuenow={Math.round(clampedCurrent)}
            onPointerDown={event => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setScrubbing(true);
              seekByClientX(event.clientX);
            }}
            onPointerMove={event => {
              if (!scrubbing) return;
              seekByClientX(event.clientX);
            }}
            onPointerUp={() => setScrubbing(false)}
            onPointerCancel={() => setScrubbing(false)}
            onKeyDown={event => {
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                skipBy(-5);
              } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                skipBy(5);
              }
            }}
          >
            <div className="vt-scrub-track">
              <div
                className="vt-scrub-fill"
                style={{ transform: `scaleX(${progressRatio.toFixed(5)})` }}
              />
              <div className="vt-scrub-knob" style={{ left: `${progressPct.toFixed(3)}%` }} />
            </div>
          </div>
        </div>

        <div className="vt-player-right">
          <button
            type="button"
            className="vt-player-pill-btn vt-player-speed"
            aria-label={t('切换倍速', 'Playback speed')}
            onClick={() => setSpeedIndex(prev => (prev + 1) % SPEED_OPTIONS.length)}
          >
            {speedLabel}
          </button>

          {segments.length > 1 && (
            <div className="vt-segment-picker">
              <button
                type="button"
                className="vt-player-pill-btn"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(open => !open)}
              >
                <span>
                  {segmentIndex + 1}/{segments.length}
                </span>
                <ChevronDown />
              </button>
              {menuOpen && (
                <div className="vt-segment-menu" role="menu">
                  {segments.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={idx === segmentIndex}
                      className={`vt-segment-option${idx === segmentIndex ? ' is-active' : ''}`}
                      onClick={() => {
                        pendingSeekRef.current = { offsetSec: 0, autoplay: playing };
                        setSegmentIndex(idx);
                        setCurrentSec(0);
                        setDurationSec(item.durationSeconds || 0);
                        setMenuOpen(false);
                        lastNotifiedRef.current = {
                          segmentIndex: idx,
                          wholeSec: 0,
                          playing,
                        };
                        onPlaybackChange?.({ segmentIndex: idx, currentSec: 0, playing });
                      }}
                    >
                      <span className="vt-segment-option-index">
                        {t(`第 ${idx + 1} 段`, `Segment ${idx + 1}`)}
                      </span>
                      <span className="vt-segment-option-meta">
                        {item.startClock && item.endClock
                          ? `${item.startClock}–${item.endClock}`
                          : formatSeconds(item.durationSeconds)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
