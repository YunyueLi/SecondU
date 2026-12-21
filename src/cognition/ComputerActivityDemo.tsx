import { useUnsavedChanges } from '../useUnsavedChanges';
import { useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import {
  ArrowRight,
  ChevronDown,
  DotsHorizontalMoreMenu,
  Search,
} from '@openai/apps-sdk-ui/components/Icon';
import { Dialog, Empty, ErrorNotice, Field } from '../components';
import { t, getLocale } from '../i18n';
import { messageOf } from '../api';
import './computer-activity.css';
import { NOTION_ICON_SRC } from '../shared/brandAssets';

import {
  computerActivityExamples as examples,
  type AppName,
  type Activity,
} from './computerActivityExamples';

function AppIcon({ app }: { app: AppName }) {
  return (
    <span
      className={`computer-app-icon app-${app.replace(/\s/g, '').toLowerCase()}`}
      aria-label={app}
    >
      {app === 'Chrome' ? (
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="16" r="15" fill="#f1c644" />
          <path d="M16 1a15 15 0 0 1 13 7.5H15L9 19 3 8A15 15 0 0 1 16 1" fill="#de544c" />
          <path d="M3 8 10 21h14l-7 10A15 15 0 0 1 3 8" fill="#60a765" />
          <circle cx="16" cy="16" r="7" fill="#fff" />
          <circle cx="16" cy="16" r="5.5" fill="#5c9ade" />
        </svg>
      ) : app === 'VS Code' ? (
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path
            fill="#278bce"
            d="m23 2 7 3v22l-7 3-16-12-4 3-3-2v-6l3-2 4 3L23 2zm0 8L12 16l11 6V10z"
          />
        </svg>
      ) : app === 'Figma' ? (
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path fill="#f36b59" d="M8 1h8v10H8a5 5 0 0 1 0-10" />
          <path fill="#ff987f" d="M16 1h5a5 5 0 0 1 0 10h-5" />
          <path fill="#9c68ef" d="M8 11h8v10H8a5 5 0 0 1 0-10" />
          <circle fill="#55bdf4" cx="21" cy="16" r="5" />
          <path fill="#49c69a" d="M8 21h8v5a5 5 0 1 1-8-5" />
        </svg>
      ) : app === 'Notion' ? (
        <img src={NOTION_ICON_SRC} alt="" draggable={false} />
      ) : (
        <img src="/brand/secondu-mark.svg" alt="" />
      )}
    </span>
  );
}

export function ComputerActivityDemo({
  onAsk,
  onRecords,
  onImport,
  onAddNote,
  hideTitle = false,
}: {
  hideTitle?: boolean;
  onAsk: (prompt: string) => void | Promise<void>;
  onRecords: () => void;
  onImport: () => void;
  onAddNote: () => void;
}) {
  const [query, setQuery] = useState(''),
    [expanded, setExpanded] = useState<string>(),
    [selected, setSelected] = useState<Activity>(),
    [question, setQuestion] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [questionBaseline, setQuestionBaseline] = useState('');
  useUnsavedChanges({ unsaved: !!selected && question !== questionBaseline, busy });
  const records = examples().filter(item =>
      [item.title, item.summary, ...item.evidence.map(e => e.app + ' ' + e.title + ' ' + e.text)]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
    ),
    days = [...new Set(records.map(item => item.date))];
  function ask(item: Activity) {
    setSelected(item);
    const initial = t(
      '这段时间在推进什么？接下来可以先做哪一步？',
      'What was being worked on here, and what would be a useful next step?',
    );
    setQuestion(initial);
    setQuestionBaseline(initial);
    setError('');
  }
  async function submit() {
    if (!selected || !question.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await onAsk(
        `${question.trim()}\n\n${t('以下是电脑活动界面的虚构示例，供本次讨论分析使用：', 'The following is a fictional computer-activity example provided for discussion:')}\n${JSON.stringify({ date: selected.date, time: selected.time, title: selected.title, evidence: selected.evidence }, null, 2)}`,
      );
      setSelected(undefined);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="computer-activity-demo">
      <div className="computer-activity-heading">
        <div>
          {!hideTitle && <h2>{t('电脑活动', 'Computer activity')}</h2>}
          <div className="computer-activity-intro">
            <Badge color="secondary" size="sm">
              {t('功能预览', 'Preview')}
            </Badge>{' '}
            {t(
              '通过万叶的一天体验活动回顾（示例数据）。',
              'Explore Caspian’s day with sample activity data.',
            )}
          </div>
        </div>
        <Menu>
          <Menu.Trigger>
            <Button
              color="secondary"
              variant="ghost"
              uniform
              aria-label={t('更多记录选项', 'More record options')}
            >
              <DotsHorizontalMoreMenu />
            </Button>
          </Menu.Trigger>
          <Menu.Content align="end">
            <Menu.Item onSelect={onRecords}>{t('查看已保存记录', 'View saved records')}</Menu.Item>
            <Menu.Item onSelect={onAddNote}>{t('添加手动笔记', 'Add a manual note')}</Menu.Item>
            <Menu.Separator />
            <Menu.Item onSelect={onImport}>
              {t('从 JSON 导入记录', 'Import records from JSON')}
            </Menu.Item>
          </Menu.Content>
        </Menu>
      </div>
      <Input
        className="computer-activity-search"
        size="sm"
        variant="soft"
        value={query}
        onChange={e => setQuery(e.target.value)}
        startAdornment={<Search />}
        aria-label={t('搜索示例活动', 'Search example activity')}
        placeholder={t('搜索这段日常', 'Search this activity')}
      />
      {days.map(day => (
        <section className="computer-activity-day" key={day}>
          <header>
            <h3>
              {new Date(`${day}T12:00:00`).toLocaleDateString(getLocale(), {
                month: 'long',
                day: 'numeric',
              })}
            </h3>
            <span>
              {new Date(`${day}T12:00:00`).toLocaleDateString(getLocale(), { weekday: 'long' })}
            </span>
            <small>{t('示例', 'Example')}</small>
          </header>
          <div className="computer-activity-rows">
            {records
              .filter(item => item.date === day)
              .map(item => (
                <article className="computer-activity-row" key={item.id}>
                  <div className="computer-activity-clock">
                    <time>{item.time}</time>
                    <span>
                      {item.time.slice(0, 3)}
                      {String(Number(item.time.slice(3)) + 10).padStart(2, '0')}
                    </span>
                  </div>
                  <div className="computer-activity-story">
                    <div className="computer-activity-apps">
                      <span className="computer-app-stack">
                        {[...new Set(item.evidence.map(e => e.app))].map(app => (
                          <AppIcon app={app} key={app} />
                        ))}
                      </span>
                      <span>{[...new Set(item.evidence.map(e => e.app))].join(' / ')}</span>
                    </div>
                    <h4>{item.title}</h4>
                    <p>{item.summary}</p>
                    <div className="computer-activity-row-actions">
                      <button
                        aria-expanded={expanded === item.id}
                        aria-controls={`activity-evidence-${item.id}`}
                        onClick={() => setExpanded(expanded === item.id ? undefined : item.id)}
                      >
                        {t('回看记录', 'Review records')}
                        <ChevronDown />
                      </button>
                      <button onClick={() => ask(item)}>
                        {t('追问这段活动', 'Ask about this activity')}
                        <ArrowRight />
                      </button>
                    </div>
                    {expanded === item.id && (
                      <div
                        className="computer-activity-evidence"
                        id={`activity-evidence-${item.id}`}
                      >
                        {item.evidence.map((entry, index) => (
                          <div key={index}>
                            <header>
                              <AppIcon app={entry.app} />
                              <strong>{entry.title}</strong>
                              <time>{entry.at}</time>
                            </header>
                            <p>{entry.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
          </div>
        </section>
      ))}
      {!records.length && (
        <Empty
          title={t('没有匹配的示例', 'No matching examples')}
          action={
            <Button color="secondary" variant="ghost" onClick={() => setQuery('')}>
              {t('清除搜索', 'Clear search')}
            </Button>
          }
        />
      )}
      <footer className="computer-activity-footer">
        {t(
          '计划支持在本机授权后记录应用与窗口，按时段归并，并保留可回看的依据。当前为交互预览。',
          'Planned: locally authorized app and window capture, grouped by time with inspectable evidence. Interactive preview.',
        )}
      </footer>
      {selected && (
        <Dialog
          title={t('追问这段活动', 'Ask about this activity')}
          onClose={() => {
            if (!busy) setSelected(undefined);
          }}
          className="computer-activity-question"
        >
          <p>
            {t(
              '将这段活动带入新对话草稿，预览当前交互流程。',
              'Add this activity to a new chat draft to preview the flow.',
            )}
          </p>
          <div className="computer-question-context">
            <strong>{selected.title}</strong>
            <span>
              {selected.date} {selected.time} / {selected.evidence.length}{' '}
              {t('条示例依据', 'example records')}
            </span>
          </div>
          <Field label={t('想了解什么', 'Your question')}>
            <Textarea
              rows={3}
              value={question}
              disabled={busy}
              onChange={e => setQuestion(e.target.value)}
            />
          </Field>
          <ErrorNotice error={error} />
          <div className="life-form-actions">
            <Button
              color="primary"
              disabled={!question.trim() || busy}
              loading={busy}
              onClick={() => void submit()}
            >
              {t('在新对话中继续', 'Continue in a new chat')}
              <ArrowRight />
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
