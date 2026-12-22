import { useRef, useState } from 'react';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { FileAudio, FileUpload, Folder, Reload } from '@openai/apps-sdk-ui/components/Icon';
import type {
  VoiceTimelineConfig,
  VoiceTimelineEpisodeDetail,
  VoiceTimelineSnapshot,
} from '../../../shared/contracts';
import { messageOf, write } from '../../api';
import { Dialog, ErrorNotice, Field } from '../../components';
import { LocalSpaces } from '../../LocalSpaces';
import { t } from '../../i18n';

export function AudayConfigDialog({
  config,
  isDemo,
  onClose,
  onUpdated,
}: {
  config: VoiceTimelineConfig;
  isDemo: boolean;
  onClose: () => void;
  onUpdated: (snapshot: VoiceTimelineSnapshot) => void;
}) {
  const [audayPath, setAudayPath] = useState(config.audayPath || config.audayDetectedPath || '');
  const [overridesPath, setOverridesPath] = useState(config.overridesPath || '');
  const [busy, setBusy] = useState(false);
  const [importingJson, setImportingJson] = useState(false);
  const [importNotice, setImportNotice] = useState('');
  const [error, setError] = useState('');
  const overridesFileRef = useRef<HTMLInputElement>(null);

  async function saveConfig(patch: { audayPath?: string; overridesPath?: string }) {
    setBusy(true);
    setError('');
    try {
      const updated = await write<VoiceTimelineSnapshot>('/voice-timeline/config', patch, 'PUT');
      onUpdated(updated);
      onClose();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportAnnotationsFile(file: File | null) {
    if (!file) return;
    setImportingJson(true);
    setError('');
    setImportNotice('');
    try {
      const jsonText = await file.text();
      const result = await write<{ importedCount: number; snapshot: VoiceTimelineSnapshot }>(
        '/voice-timeline/import-annotations',
        { jsonText },
        'POST',
      );
      onUpdated(result.snapshot);
      setImportNotice(
        t(
          `已成功导入 ${result.importedCount} 条已有标注。`,
          `Imported ${result.importedCount} annotations.`,
        ),
      );
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setImportingJson(false);
    }
  }

  return (
    <Dialog
      title={t('连接本机 Auday 与已有标注', 'Connect local Auday & annotations')}
      className="record-dialog"
      onClose={onClose}
    >
      <div className="vt-dialog-stack">
        <div className="vt-auday-status-card">
          <div className="vt-auday-status-row">
            <span className="vt-auday-status-title">
              <Folder aria-hidden="true" />
              {t('Auday Desktop 本地目录', 'Auday Desktop local library')}
            </span>
            <Badge color={config.audayAvailable ? 'success' : 'secondary'}>
              {config.audayAvailable ? t('已连接', 'Connected') : t('未连接', 'Not connected')}
            </Badge>
          </div>
          <p className="cog-muted">
            {t(
              '以只读模式读取本机 Auday 转写、总结与录音文件，原数据库保持不变。',
              'Reads local Auday transcripts, summaries, and audio in read-only mode.',
            )}
          </p>
          {config.audayStats && (
            <div className="vt-auday-stats">
              <span>{t(`${config.audayStats.days} 天`, `${config.audayStats.days} days`)}</span>
              <span>
                {t(
                  `${config.audayStats.sessions} 场转写`,
                  `${config.audayStats.sessions} sessions`,
                )}
              </span>
              <span>
                {t(
                  `${config.audayStats.audioFiles} 段录音`,
                  `${config.audayStats.audioFiles} audio clips`,
                )}
              </span>
              {config.overridesMatchedCount > 0 && (
                <span>
                  {t(
                    `已关联 ${config.overridesMatchedCount} 条已有标注`,
                    `${config.overridesMatchedCount} linked annotations`,
                  )}
                </span>
              )}
            </div>
          )}
        </div>

        {isDemo ? (
          <div className="vt-demo-notice">
            <p className="cog-muted">
              {t(
                '当前处于示例空间，不会读取本机真实 Auday 数据。切换到你的个人空间即可自动接入本机 Auday 目录与已有标注。',
                'Example spaces stay isolated from your local Auday library. Switch to your personal space to connect.',
              )}
            </p>
            <LocalSpaces compact />
          </div>
        ) : (
          <form
            className="vt-dialog-stack"
            onSubmit={event => {
              event.preventDefault();
              void saveConfig({
                audayPath: audayPath.trim(),
                overridesPath: overridesPath.trim(),
              });
            }}
          >
            <Field
              label={t('Auday transcripts 目录路径', 'Auday transcripts directory')}
              hint={
                config.audayDetectedPath
                  ? t(
                      `自动检测到默认目录：${config.audayDetectedPath}`,
                      `Auto-detected: ${config.audayDetectedPath}`,
                    )
                  : t(
                      '默认路径通常位于 ~/Library/Application Support/Auday Local/transcripts',
                      'Usually located at ~/Library/Application Support/Auday Local/transcripts',
                    )
              }
            >
              <Input
                value={audayPath}
                placeholder="~/Library/Application Support/Auday Local/transcripts"
                onChange={event => setAudayPath(event.target.value)}
              />
            </Field>
            <Field
              label={t(
                '已有标注文件路径（episode-overrides.json，可选）',
                'Existing annotations file (episode-overrides.json, optional)',
              )}
              hint={t(
                '支持直接关联历史 Auday / 语音备忘录的 episode-overrides.json（只读叠加，自动同步参与人、说话人归属、独白/环境音与标题）。',
                'Link an existing episode-overrides.json read-only to load prior participants, speaker names, solo/ambient status, and titles.',
              )}
            >
              <Input
                value={overridesPath}
                placeholder="/path/to/episode-overrides.json"
                onChange={event => setOverridesPath(event.target.value)}
              />
            </Field>
            <div className="vt-import-pickers">
              <input
                ref={overridesFileRef}
                type="file"
                hidden
                accept=".json,application/json"
                onChange={event => {
                  void handleImportAnnotationsFile(event.target.files?.[0] ?? null);
                  event.target.value = '';
                }}
              />
              <Button
                color="secondary"
                variant="outline"
                size="sm"
                type="button"
                loading={importingJson}
                onClick={() => overridesFileRef.current?.click()}
              >
                <FileUpload aria-hidden="true" />
                {t('从 JSON 文件导入已有标注', 'Import annotations from JSON')}
              </Button>
            </div>
            {importNotice && <p className="cog-muted">{importNotice}</p>}
            <ErrorNotice error={error} />
            <div className="vt-dialog-actions">
              {config.audayPath && (
                <Button
                  color="secondary"
                  variant="ghost"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void saveConfig({ audayPath: '', overridesPath: overridesPath.trim() })
                  }
                >
                  <Reload aria-hidden="true" />
                  {t('恢复自动检测', 'Use auto-detect')}
                </Button>
              )}
              <Button color="primary" type="submit" loading={busy}>
                {t('保存并读取', 'Save & refresh')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}

function probeAudioDuration(file: File): Promise<number> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const finish = (sec: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(sec) && sec > 0 ? Math.round(sec) : 0);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish(0);
    audio.src = url;
  });
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error(t('读取音频文件失败。', 'Could not read audio file.')));
    reader.readAsDataURL(file);
  });
}

export function VoiceImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (episode: VoiceTimelineEpisodeDetail) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [timeRange, setTimeRange] = useState('');
  const [peopleText, setPeopleText] = useState('');
  const [transcriptText, setTranscriptText] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const audioInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);

  async function handleAudioChange(file: File | null) {
    setError('');
    if (!file) {
      setAudioFile(null);
      setDurationSeconds(0);
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setError(t('音频文件不能超过 30 MB。', 'Audio files must be 30 MB or smaller.'));
      return;
    }
    setAudioFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/u, ''));
    }
    const sec = await probeAudioDuration(file);
    setDurationSeconds(sec);
  }

  async function handleTranscriptFile(file: File | null) {
    if (!file) return;
    setError('');
    try {
      const content = await file.text();
      setTranscriptText(content);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/u, ''));
      }
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const audioBase64 = audioFile ? await readFileAsBase64(audioFile) : undefined;
      const people = peopleText
        .split(/[,，、;；]/u)
        .map(item => item.trim())
        .filter(Boolean);
      const created = await write<VoiceTimelineEpisodeDetail>('/voice-timeline/import', {
        title: title.trim(),
        date: date.trim(),
        timeRange: timeRange.trim(),
        people,
        transcriptText,
        durationSeconds,
        ...(audioFile ? { audioFileName: audioFile.name, audioBase64 } : {}),
      });
      await onImported(created);
      onClose();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={t('导入录音或转写', 'Import voice recording')}
      className="record-dialog"
      onClose={onClose}
    >
      <form
        className="vt-dialog-stack"
        onSubmit={event => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="vt-import-pickers">
          <input
            ref={audioInputRef}
            type="file"
            hidden
            accept=".m4a,.mp3,.wav,.caf,.aac,.ogg,.webm,audio/*"
            onChange={event => void handleAudioChange(event.target.files?.[0] ?? null)}
          />
          <Button
            color="secondary"
            variant="outline"
            size="sm"
            type="button"
            onClick={() => audioInputRef.current?.click()}
          >
            <FileAudio aria-hidden="true" />
            {audioFile ? audioFile.name : t('选择音频文件（可选）', 'Choose audio (optional)')}
          </Button>

          <input
            ref={textInputRef}
            type="file"
            hidden
            accept=".txt,.srt,.vtt,.json,text/plain"
            onChange={event => void handleTranscriptFile(event.target.files?.[0] ?? null)}
          />
          <Button
            color="secondary"
            variant="outline"
            size="sm"
            type="button"
            onClick={() => textInputRef.current?.click()}
          >
            <FileUpload aria-hidden="true" />
            {t('载入字幕 / 转写文件', 'Load transcript file')}
          </Button>
        </div>

        <Field label={t('标题', 'Title')}>
          <Input
            value={title}
            placeholder={t('例如：下午产品复盘通话', 'e.g. Product review call')}
            onChange={event => setTitle(event.target.value)}
          />
        </Field>

        <div className="vt-import-grid">
          <Field label={t('日期', 'Date')}>
            <Input
              type="date"
              required
              value={date}
              onChange={event => setDate(event.target.value)}
            />
          </Field>
          <Field label={t('时段（可选）', 'Time range (optional)')}>
            <Input
              value={timeRange}
              placeholder="14:00–14:35"
              onChange={event => setTimeRange(event.target.value)}
            />
          </Field>
        </div>

        <Field label={t('参与人（逗号分隔，可选）', 'Participants (comma-separated, optional)')}>
          <Input
            value={peopleText}
            placeholder={t('例如：林溪, 陈墨', 'e.g. Elena, Marcus')}
            onChange={event => setPeopleText(event.target.value)}
          />
        </Field>

        <Field
          label={t('转写文本（支持纯文本、SRT、VTT、JSON 或 [00:12] 说话人: 内容）', 'Transcript')}
        >
          <Textarea
            rows={6}
            value={transcriptText}
            placeholder={t(
              '[00:00] 林溪: 我们先确认下周发布节奏……',
              '[00:00] Elena: Let’s confirm next week’s release schedule…',
            )}
            onChange={event => setTranscriptText(event.target.value)}
          />
        </Field>

        <ErrorNotice error={error} />
        <div className="vt-dialog-actions">
          <Button color="secondary" variant="ghost" type="button" onClick={onClose}>
            {t('取消', 'Cancel')}
          </Button>
          <Button
            color="primary"
            type="submit"
            loading={busy}
            disabled={!audioFile && !transcriptText.trim()}
          >
            {t('导入到时间线', 'Import to timeline')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
