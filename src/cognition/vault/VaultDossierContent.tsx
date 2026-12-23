import { Fragment, useMemo } from 'react';
import { ArrowUpRight, Chat, Document, Mic } from '@openai/apps-sdk-ui/components/Icon';
import { t } from '../../i18n';

export interface ParsedEvidenceLink {
  label: string;
  href: string;
  kind: 'doc' | 'voice' | 'wechat' | 'web';
  vaultPath?: string;
}

interface InfoboxRow {
  field: string;
  value: string;
}

interface ParsedBullet {
  title: string;
  body: string;
}

interface ParsedSection {
  key: string;
  title: string;
  isTimeline: boolean;
  isNotes: boolean;
  paragraphs: string[];
  bullets: ParsedBullet[];
  links: ParsedEvidenceLink[];
}

interface ParsedWikiDossier {
  leadParagraphs: string[];
  infobox: InfoboxRow[];
  sections: ParsedSection[];
  trailingLinks: ParsedEvidenceLink[];
}

const TIMELINE_TITLES = new Set(['经历', '交往', '时间线', '交往时间线', '关系演变脉络']);
const NOTES_TITLES = new Set(['记录', '注释', '参考', '参考记录', '代表证据线索']);

function classifyLink(label: string, rawHref: string): ParsedEvidenceLink {
  const href = rawHref.replace(/^<|>$/gu, '').trim();
  if (/^https?:\/\//iu.test(href)) {
    return { label, href, kind: 'web' };
  }
  if (/^wechat:/iu.test(href)) {
    return { label, href, kind: 'wechat' };
  }
  const cleanRel = decodeURIComponent(href.split('#')[0]).replace(/^(?:\.\.\/)+/u, '');
  const isVoice = cleanRel.startsWith('01_录音转写/');
  return {
    label,
    href,
    kind: isVoice ? 'voice' : 'doc',
    vaultPath: cleanRel,
  };
}

/** Dynamically compute current age from ISO or Chinese YYYY-MM-DD birthday (never relies on stale static age). */
function enrichBirthdayWithLiveAge(field: string, value: string): string {
  if (field !== '生日' && field !== '出生') return value;
  const cleaned = value.replace(/[（(]\s*\d+\s*岁\s*[）)]/gu, '').trim();
  const match = cleaned.match(/(\d{4})[-年./](\d{1,2})[-月./](\d{1,2})/u);
  if (!match) return cleaned;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return cleaned;
  }
  const now = new Date();
  let age = now.getFullYear() - year;
  const curMonth = now.getMonth() + 1;
  const curDay = now.getDate();
  if (curMonth < month || (curMonth === month && curDay < day)) {
    age -= 1;
  }
  if (age < 0 || age > 130) return cleaned;
  const ageSuffix = t(`（${age} 岁）`, ` (${age})`);
  const dateToken = match[0];
  return cleaned.replace(dateToken, `${dateToken}${ageSuffix}`);
}

function cleanMachineNoise(text: string): string {
  return text
    .replace(/[（(][^（）()]*auday-ep:[A-Za-z0-9-]+[^（）()]*[）)]/gu, '')
    .replace(/`?auday-ep:[A-Za-z0-9-]+`?/gu, '')
    .replace(/[（(]\s*(?:另见|见)?\s*(?:微信\s*)?`?#\d+(?:[–—-]#?\d+)?`?\s*[）)]/gu, '')
    .replace(/（\s*见\s*）/gu, '')
    .replace(/\(\s*\)/gu, '')
    .replace(/（）/gu, '')
    .replace(/\s{2,}/gu, ' ')
    .trim();
}

function extractAllLinks(text: string): ParsedEvidenceLink[] {
  const links: ParsedEvidenceLink[] = [];
  const seen = new Set<string>();
  const linkRe = /\[([^\]]+)\]\((<[^>]+>|[^)\s]+)\)/gu;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(text)) !== null) {
    const item = classifyLink(m[1].trim(), m[2]);
    const k = `${item.kind}:${item.vaultPath || item.href}`;
    if (!seen.has(k)) {
      seen.add(k);
      links.push(item);
    }
  }
  return links;
}

/** Break overly dense paragraphs (>170 chars) into breathable 2-4 line editorial paragraphs. */
function breatheParagraphs(text: string): string[] {
  const raw = cleanMachineNoise(text);
  if (!raw) return [];
  if (raw.length <= 175) return [raw];
  const sentences = raw.split(/(?<=[。！？])/u).filter(s => s.trim().length > 0);
  if (sentences.length <= 1) return [raw];
  const out: string[] = [];
  let current = '';
  for (const s of sentences) {
    if (current && (current + s).length > 165) {
      out.push(current.trim());
      current = s;
    } else {
      current += s;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/**
 * Render inline **bold**, `code`, and clickable `[label](href)` citations directly inside prose.
 * Local vault links open VaultDocumentModal; WeChat links jump to conversation; https opens new tab.
 */
function InlineWikiText({
  text,
  onOpenDocument,
  onOpenConversation,
}: {
  text: string;
  onOpenDocument: (vaultPath: string) => void;
  onOpenConversation: () => void;
}) {
  const tokens = useMemo(() => {
    const parts: Array<
      { type: 'text' | 'bold' | 'code'; value: string } | { type: 'link'; link: ParsedEvidenceLink }
    > = [];
    const re = /(\[[^\]]+\]\((?:<[^>]+>|[^)\s]+)\)|\*\*[^*]+\*\*|`[^`]+`)/gu;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) {
        parts.push({ type: 'text', value: text.slice(last, m.index) });
      }
      const raw = m[0];
      if (raw.startsWith('[')) {
        const lm = raw.match(/^\[([^\]]+)\]\((<[^>]+>|[^)\s]+)\)$/u);
        if (lm) {
          parts.push({ type: 'link', link: classifyLink(lm[1].trim(), lm[2]) });
        } else {
          parts.push({ type: 'text', value: raw });
        }
      } else if (raw.startsWith('**') && raw.endsWith('**')) {
        parts.push({ type: 'bold', value: raw.slice(2, -2) });
      } else if (raw.startsWith('`') && raw.endsWith('`')) {
        parts.push({ type: 'code', value: raw.slice(1, -1) });
      }
      last = m.index + raw.length;
    }
    if (last < text.length) {
      parts.push({ type: 'text', value: text.slice(last) });
    }
    return parts;
  }, [text]);

  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.type === 'bold') return <strong key={i}>{tok.value}</strong>;
        if (tok.type === 'code') return <code key={i}>{tok.value}</code>;
        if (tok.type === 'link') {
          const item = tok.link;
          if (item.kind === 'web') {
            return (
              <a
                key={i}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="vault-wiki-cite"
              >
                {item.label}
              </a>
            );
          }
          return (
            <button
              key={i}
              type="button"
              className="vault-wiki-cite"
              onClick={() => {
                if (item.kind === 'wechat') onOpenConversation();
                else if (item.vaultPath) onOpenDocument(item.vaultPath);
              }}
            >
              {item.label}
            </button>
          );
        }
        return <Fragment key={i}>{tok.value}</Fragment>;
      })}
    </>
  );
}

function parseWikiDossier(markdown: string): ParsedWikiDossier {
  const stripped = markdown
    .replace(/\r\n?/gu, '\n')
    .replace(/^---\n[\s\S]*?\n---\n*/u, '')
    .replace(/^(?:#{1,3}\s+[^\n]+\n*)+/u, '')
    .trim();
  if (!stripped) {
    return { leadParagraphs: [], infobox: [], sections: [], trailingLinks: [] };
  }

  const lines = stripped.split('\n');
  const infobox: InfoboxRow[] = [];
  const blocks: Array<{ title: string | null; lines: string[] }> = [];
  let current: { title: string | null; lines: string[] } = { title: null, lines: [] };

  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();

    // Parse standard Markdown Infobox table (`| 项目 | 内容 |` or `| 栏位 | ... |`)
    if (
      trimmed.startsWith('|') &&
      trimmed.endsWith('|') &&
      i + 1 < lines.length &&
      /^\|[\s:|-]+\|$/u.test(lines[i + 1].trim())
    ) {
      i += 2; // skip header & separator row
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine.startsWith('|') || !rowLine.endsWith('|')) break;
        const cells = rowLine
          .slice(1, -1)
          .split('|')
          .map(c => c.trim());
        if (cells.length >= 2 && cells[0] && cells[1]) {
          const field = cells[0].replace(/\*\*/gu, '').trim();
          const rawVal = cleanMachineNoise(cells.slice(1).join('｜'));
          infobox.push({
            field,
            value: enrichBirthdayWithLiveAge(field, rawVal),
          });
        }
        i++;
      }
      continue;
    }

    // Standard `#### 标题` or `## 标题` section heading
    const hMatch = trimmed.match(/^#{2,4}\s+(.+)$/u);
    if (hMatch) {
      if (current.title || current.lines.some(l => l.trim())) {
        blocks.push(current);
      }
      current = { title: hMatch[1].trim(), lines: [] };
      i++;
      continue;
    }

    // Legacy compatibility: standalone `**标题**` heading line
    const boldHeading = trimmed.match(/^\*\*([^*]{2,20})\*\*$/u);
    if (
      boldHeading &&
      (TIMELINE_TITLES.has(boldHeading[1].trim()) ||
        NOTES_TITLES.has(boldHeading[1].trim()) ||
        [
          '身份背景与关系定位',
          '性格画像与互动模式',
          '高频议题与关键共同经历',
          '相处边界与分身提示',
          '基本信息',
          '基本资料',
          '生平',
          '履历',
          '特征',
        ].includes(boldHeading[1].trim()))
    ) {
      if (current.title || current.lines.some(l => l.trim())) {
        blocks.push(current);
      }
      current = { title: boldHeading[1].trim(), lines: [] };
      i++;
      continue;
    }

    current.lines.push(lines[i]);
    i++;
  }
  if (current.title || current.lines.some(l => l.trim())) {
    blocks.push(current);
  }

  const leadParagraphs: string[] = [];
  const sections: ParsedSection[] = [];
  const seenNoteLinks = new Set<string>();
  const trailingLinks: ParsedEvidenceLink[] = [];

  for (let idx = 0; idx < blocks.length; idx++) {
    const block = blocks[idx];
    const paragraphs: string[] = [];
    const bullets: ParsedBullet[] = [];
    const blockLinks: ParsedEvidenceLink[] = [];
    let paraBuf: string[] = [];

    const flushPara = () => {
      if (!paraBuf.length) return;
      const joined = paraBuf.join(' ').trim();
      paraBuf = [];
      if (!joined) return;
      blockLinks.push(...extractAllLinks(joined));
      paragraphs.push(...breatheParagraphs(joined));
    };

    for (const rawLine of block.lines) {
      const tLine = rawLine.trim();
      if (!tLine) {
        flushPara();
        continue;
      }
      const bm = tLine.match(/^[-*•]\s+(.+)$/u);
      if (bm) {
        flushPara();
        const cleaned = cleanMachineNoise(bm[1]);
        blockLinks.push(...extractAllLinks(cleaned));
        const titled = cleaned.match(/^\*\*([^*]+)\*\*\s*[：:|｜]?\s*(.*)$/u);
        if (titled && titled[2]) {
          bullets.push({ title: titled[1].trim(), body: titled[2].trim() });
        } else {
          const colonIdx = cleaned.indexOf('：');
          if (colonIdx > 1 && colonIdx <= 26 && !cleaned.slice(0, colonIdx).includes('[')) {
            bullets.push({
              title: cleaned.slice(0, colonIdx).replace(/\*\*/gu, '').trim(),
              body: cleaned.slice(colonIdx + 1).trim(),
            });
          } else {
            bullets.push({ title: '', body: cleaned });
          }
        }
      } else {
        paraBuf.push(tLine);
      }
    }
    flushPara();

    // Untitled opening block -> Wikipedia Lead Paragraph
    if (!block.title) {
      leadParagraphs.push(...paragraphs);
      if (bullets.length > 0) {
        sections.push({
          key: `intro-${idx}`,
          title: t('概要', 'Overview'),
          isTimeline: false,
          isNotes: false,
          paragraphs: [],
          bullets,
          links: blockLinks,
        });
      }
      continue;
    }

    const title = block.title;
    const isNotes = NOTES_TITLES.has(title);
    const isTimeline = TIMELINE_TITLES.has(title);

    if (isNotes) {
      for (const l of blockLinks) {
        const k = `${l.kind}:${l.vaultPath || l.href}`;
        if (!seenNoteLinks.has(k)) {
          seenNoteLinks.add(k);
          trailingLinks.push(l);
        }
      }
      continue;
    }

    if (paragraphs.length > 0 || bullets.length > 0) {
      sections.push({
        key: `sec-${idx}-${title}`,
        title,
        isTimeline,
        isNotes: false,
        paragraphs,
        bullets,
        links: blockLinks,
      });
    }
  }

  return { leadParagraphs, infobox, sections, trailingLinks };
}

export function VaultDossierContent({
  markdown,
  onOpenDocument,
  onOpenConversation,
}: {
  markdown: string;
  onOpenDocument: (vaultPath: string) => void;
  onOpenConversation: () => void;
}) {
  const parsed = useMemo(() => parseWikiDossier(markdown), [markdown]);
  const hasAnything =
    parsed.leadParagraphs.length > 0 ||
    parsed.infobox.length > 0 ||
    parsed.sections.length > 0 ||
    parsed.trailingLinks.length > 0;

  if (!hasAnything) return null;

  return (
    <div className="vault-wiki-dossier">
      {/* Wikipedia-style Lead Paragraph */}
      {parsed.leadParagraphs.length > 0 && (
        <div className="vault-wiki-lead">
          {parsed.leadParagraphs.map((p, idx) => (
            <p key={idx} className="vault-wiki-p is-lead">
              <InlineWikiText
                text={p}
                onOpenDocument={onOpenDocument}
                onOpenConversation={onOpenConversation}
              />
            </p>
          ))}
        </div>
      )}

      {/* Standardized Structured Infobox Specification Table */}
      {parsed.infobox.length > 0 && (
        <section className="vault-wiki-infobox" aria-label={t('基本档案表', 'Fact sheet')}>
          <dl className="vault-wiki-infobox-grid">
            {parsed.infobox.map((row, idx) => (
              <div key={`${row.field}-${idx}`} className="vault-wiki-infobox-cell">
                <dt>{row.field}</dt>
                <dd>
                  <InlineWikiText
                    text={row.value}
                    onOpenDocument={onOpenDocument}
                    onOpenConversation={onOpenConversation}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* Objective Encyclopedia Sections */}
      {parsed.sections.map(section => (
        <section key={section.key} className="vault-ed-card">
          <h3 className="vault-ed-title">{section.title}</h3>
          {section.isTimeline ? (
            <>
              {section.paragraphs.map((p, idx) => (
                <p key={`p-${idx}`} className="vault-wiki-p">
                  <InlineWikiText
                    text={p}
                    onOpenDocument={onOpenDocument}
                    onOpenConversation={onOpenConversation}
                  />
                </p>
              ))}
              {section.bullets.length > 0 && (
                <ol className="vault-ed-timeline">
                  {section.bullets.map((b, idx) => (
                    <li key={idx} className="vault-ed-timeline-item">
                      <span className="vault-ed-timeline-dot" aria-hidden="true" />
                      <div className="vault-ed-timeline-body">
                        {b.title && <h4 className="vault-ed-timeline-title">{b.title}</h4>}
                        <p className="vault-wiki-p">
                          <InlineWikiText
                            text={b.body}
                            onOpenDocument={onOpenDocument}
                            onOpenConversation={onOpenConversation}
                          />
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </>
          ) : (
            <div className="vault-ed-stack">
              {section.paragraphs.map((p, idx) => (
                <p key={`p-${idx}`} className="vault-wiki-p">
                  <InlineWikiText
                    text={p}
                    onOpenDocument={onOpenDocument}
                    onOpenConversation={onOpenConversation}
                  />
                </p>
              ))}
              {section.bullets.length > 0 && (
                <ul className="vault-ed-bullets">
                  {section.bullets.map((b, idx) => (
                    <li key={idx}>
                      {b.title && <strong className="vault-ed-bullet-lead">{b.title}</strong>}
                      <span>
                        <InlineWikiText
                          text={b.body}
                          onOpenDocument={onOpenDocument}
                          onOpenConversation={onOpenConversation}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      ))}

      {/* Structured Reference / Notes Chips */}
      {parsed.trailingLinks.length > 0 && (
        <section className="vault-ed-card is-evidence">
          <h3 className="vault-ed-title">{t('记录', 'Records')}</h3>
          <div className="vault-ed-chips">
            {parsed.trailingLinks.map((item, idx) => {
              const Icon =
                item.kind === 'voice'
                  ? Mic
                  : item.kind === 'wechat'
                    ? Chat
                    : item.kind === 'web'
                      ? ArrowUpRight
                      : Document;
              if (item.kind === 'web') {
                return (
                  <a
                    key={`${item.href}-${idx}`}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="vault-ed-chip"
                  >
                    <Icon className="vault-ed-chip-icon" />
                    <span>{item.label}</span>
                  </a>
                );
              }
              return (
                <button
                  key={`${item.vaultPath || item.href}-${idx}`}
                  type="button"
                  className="vault-ed-chip"
                  onClick={() => {
                    if (item.kind === 'wechat') onOpenConversation();
                    else if (item.vaultPath) onOpenDocument(item.vaultPath);
                  }}
                >
                  <Icon className="vault-ed-chip-icon" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
