import { ThemeDecoration, decorationKinds } from '../themes/ThemeDecoration';
import { t } from '../i18n';
import { useState, type CSSProperties } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { Markdown } from '@openai/apps-sdk-ui/components/Markdown';
import { ArrowRight, ChevronDown } from '@openai/apps-sdk-ui/components/Icon';
import { TaskBadge } from '../components';
import type { Task, TaskStatus } from '../../shared/contracts';
import { TaskActivity } from '../design-system/TaskActivity';
import { TaskApproval } from '../design-system/TaskApproval';
import { ArtifactCard } from '../design-system/ArtifactCard';
import { SourcePill } from '../design-system/SourcePill';
import {
  BadgeExample,
  ComposerExample,
  PlatformFilterExample,
  IllustrationExample,
  StartupExample,
} from './ProductExamples';
import { GraphExample } from './GraphExample';
import { HomeSuggestionExample } from './HomeSuggestionExample';
import type { Appearance } from '../appearance';
import { CatalogueSection, DemoBadge, Spec } from './CoreSections';

function ThemeDecorationCatalogue() {
  const labels = [
    t('画像', 'Profile'),
    t('近况', 'Life'),
    t('聊天', 'Chats'),
    t('时间轴', 'Timeline'),
    t('关系', 'Relations'),
    t('来源', 'Sources'),
    t('助理', 'Agents'),
    t('资料库', 'Library'),
    t('自动化', 'Routines'),
  ];
  return (
    <div className="ui-theme-atlases">
      {(['pencil', 'tidal', 'night', 'plain'] as const).map((theme, index) => (
        <section
          className="ui-theme-atlas"
          key={theme}
          style={
            {
              '--theme-decoration-atlas': `url('/art/themes/${theme}-atlas-v1.png')`,
            } as CSSProperties
          }
        >
          <h4>
            {
              [
                t('纸上花园', 'Paper garden'),
                t('潮汐', 'Tide'),
                t('月下', 'Moonlight'),
                t('纯净', 'Quiet'),
              ][index]
            }
          </h4>
          <div>
            {decorationKinds.map((kind, i) => (
              <figure key={kind}>
                <ThemeDecoration kind={kind} />
                <figcaption>{labels[i]}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function BusinessPatternsSection({ appearance }: { appearance?: Partial<Appearance> }) {
  const [step, setStep] = useState(0);
  const [details, setDetails] = useState(false);
  const [approval, setApproval] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [factState, setFactState] = useState('candidate');
  const [sourceOpen, setSourceOpen] = useState(false);
  const [factHistory, setFactHistory] = useState(false);
  const [artifactView, setArtifactView] = useState('preview');
  const [artifactOpen, setArtifactOpen] = useState(false);
  const [draft, setDraft] = useState(
    t(
      '## 周末计划\n\n先确认参与人的时间，再安排后续工作。',
      '## Weekend plan\n\nConfirm everyone’s availability before planning the remaining work.',
    ),
  );
  const [versions, setVersions] = useState([
    t(
      '## 周末计划\n\n先确认参与人的时间，再安排后续工作。',
      '## Weekend plan\n\nConfirm everyone’s availability before planning the remaining work.',
    ),
  ]);
  const [selectedVersion, setSelectedVersion] = useState(0);
  const stages: { label: string; status: TaskStatus; description: string }[] = [
    {
      label: t('准备任务', 'Prepare task'),
      status: 'queued',
      description: t('确认背景与期望成果。', 'Confirm the context and expected result.'),
    },
    {
      label: t('检查现有资料', 'Review available context'),
      status: 'running',
      description: t(
        '这里展示活动记录的组织方式，没有真实执行。',
        'This illustrates an activity record. Nothing is actually executed.',
      ),
    },
    {
      label: t('等待写入确认', 'Awaiting write approval'),
      status: 'awaiting_approval',
      description: t(
        '具体的写入范围与审批放在同一条任务中。',
        'The write scope and its approval belong to the same task.',
      ),
    },
    {
      label: t('示例完成', 'Demo complete'),
      status: 'completed',
      description: t(
        '这是手动切换的末状态，不会生成实际文件。',
        'This state is selected manually. No file is created.',
      ),
    },
  ];
  const current = stages[step];
  const latest = versions.at(-1)!;
  const demoTime = '2026-09-29T09:00:00.000Z';
  const activityEvents: Task['events'] = [
    {
      id: 'example-context',
      type: 'context',
      label: t('查看演示背景', 'Review example context'),
      detail: JSON.stringify([
        {
          id: 'example-fact',
          statement: t(
            '先确认参与人的时间，再安排协作任务。',
            'Confirm availability before arranging collaborative tasks.',
          ),
          status: 'confirmed',
        },
      ]),
      createdAt: demoTime,
    },
    {
      id: 'example-summary',
      type: 'runtime.reasoning_summary',
      label: t('公开思考摘要（演示）', 'Public reasoning summary (demo)'),
      detail: t(
        '先整理已确认的时间，再标出还需要询问的事项。以下工具活动用于演示，未读取文件或调用模型。',
        'First organize confirmed availability, then identify open questions. The tool activity below is a demo. No files were read and no model was called.',
      ),
      createdAt: '2026-09-29T09:00:01.000Z',
    },
    {
      id: 'example-tool',
      type: 'runtime.action.completed',
      label: t('读取计划文件（演示）', 'Read planning file (demo)'),
      detail: t(
        '工具：read_file\n路径：demo/weekend-plan.md\n结果：展示虚构的两行笔记。未访问文件系统。',
        'Tool: read_file\nPath: demo/weekend-plan.md\nResult: two fictional note lines. No file system access occurred.',
      ),
      createdAt: '2026-09-29T09:00:02.000Z',
    },
    {
      id: 'example-approval',
      type: 'approval.requested',
      label: t('等待单次写入批准（演示）', 'Awaiting one-time write approval (demo)'),
      detail: t(
        '这里只展示审批状态。没有文件写入请求。',
        'This only demonstrates the approval state. No file write was requested.',
      ),
      createdAt: '2026-09-29T09:00:03.000Z',
    },
    {
      id: 'example-complete',
      type: 'artifact.created',
      label: t('展示成果入口（演示）', 'Show artifact entry (demo)'),
      detail: t(
        '下方的成果组件使用页面内示例内容。未创建真实文件。',
        'The artifact component below uses on-page example content. No real file was created.',
      ),
      createdAt: '2026-09-29T09:00:04.000Z',
    },
  ];
  const demoTask: Task = {
    id: 'catalogue-task',
    title: t('整理一份周末计划', 'Draft a weekend plan'),
    prompt: '',
    agentIds: [],
    contextFactIds: [],
    mode: 'demo',
    status: current.status,
    createdAt: demoTime,
    updatedAt: demoTime,
    messages: [],
    events: activityEvents.slice(0, [1, 3, 4, 5][step]),
    artifactIds: [],
    approvals: [],
  };

  return (
    <CatalogueSection id="patterns">
      <Spec id="agent-badge">
        <BadgeExample />
      </Spec>
      <Spec id="composer">
        <ComposerExample />
      </Spec>
      <Spec id="suggestion-row">
        <HomeSuggestionExample />
      </Spec>
      <Spec id="platform-filter">
        <PlatformFilterExample />
      </Spec>
      <Spec id="illustrations">
        <ThemeDecorationCatalogue />
        <IllustrationExample />
      </Spec>
      <Spec id="startup">
        <StartupExample appearance={appearance} />
      </Spec>
      <Spec id="graph">
        <GraphExample />
      </Spec>
      <Spec id="task">
        <div className="ui-business-panel">
          <header>
            <div>
              <DemoBadge />
              <h4>{t('整理一份周末计划', 'Draft a weekend plan')}</h4>
            </div>
            <TaskBadge status={current.status} />
          </header>
          <TaskActivity task={demoTask} />
          <Button
            color="secondary"
            variant="ghost"
            size="sm"
            onClick={() => setDetails(value => !value)}
          >
            {details
              ? t('收起活动细节', 'Hide activity details')
              : t('查看活动细节', 'View activity details')}
            <ChevronDown />
          </Button>
          {details && (
            <div className="ui-detail-note">
              {t('执行方式：手动状态演示', 'Execution: manual state demo')}
              <br />
              {t('外部请求：无', 'External requests: none')}
              <br />
              {t('真实文件：未创建', 'Files created: none')}
            </div>
          )}
          <footer>
            <span className="ui-muted">
              {t(
                `第 ${step + 1} / ${stages.length} 步演示`,
                `Demo step ${step + 1} of ${stages.length}`,
              )}
            </span>
            <Button
              color="secondary"
              variant="outline"
              onClick={() => setStep((step + 1) % stages.length)}
            >
              {step === stages.length - 1
                ? t('重新演示', 'Restart demo')
                : t('下一个状态', 'Next state')}
              <ArrowRight />
            </Button>
          </footer>
        </div>
      </Spec>
      <Spec id="approval">
        <div className="ui-inline ui-spread">
          <DemoBadge />
          <Button
            color="secondary"
            variant="ghost"
            size="sm"
            onClick={() => setApproval('pending')}
          >
            {t('重置审批', 'Reset approval')}
          </Button>
        </div>
        <TaskApproval
          approval={{
            id: 'catalogue-approval',
            title: t('保存周末计划', 'Save weekend plan'),
            description: t(
              '将内容写入当前任务的一份本地文档。此处仅为组件演示，不访问电脑或创建文件。',
              'Write the content to a local document for this task. This component demo does not access the computer or create files.',
            ),
            status: approval,
            details: t(
              '对象：周末计划.md\n范围：仅本次写入\n实际执行：无',
              'Target: Weekend plan.md\nScope: this write only\nActual execution: none',
            ),
          }}
          onDecision={decision => setApproval(decision === 'approve' ? 'approved' : 'rejected')}
        />
      </Spec>
      <Spec id="cognition">
        <div className="ui-business-panel">
          <header>
            <div>
              <span className="ui-muted">{t('偏好，第 1 版', 'Preference, version 1')}</span>
              <h4>
                {t(
                  '先确认参与人的时间，再安排协作任务。',
                  'Confirm everyone’s availability before planning collaborative tasks.',
                )}
              </h4>
            </div>
            <Badge color={factState === 'candidate' ? 'warning' : 'secondary'} size="sm">
              {
                {
                  candidate: t('待确认', 'Needs confirmation'),
                  inferred: t('推断', 'Inferred'),
                  confirmed: t('已确认', 'Confirmed'),
                }[factState]
              }
            </Badge>
          </header>
          <SourcePill
            title={t('周末筹备笔记（虚构示例来源）', 'Weekend planning notes (fictional source)')}
            onOpen={() => setSourceOpen(value => !value)}
          />
          {sourceOpen && (
            <blockquote className="ui-source-quote">
              {t(
                '“我希望先知道大家什么时候有空，再一起确定日期。”',
                '“I want to know when everyone is free before we pick a date together.”',
              )}
              <small>
                {t('虚构原文，组件演示资料', 'Fictional source text for this component demo')}
              </small>
            </blockquote>
          )}
          <footer>
            <Select
              aria-label={t('认知状态演示', 'Understanding state demo')}
              value={factState}
              options={[
                { value: 'candidate', label: t('待确认', 'Needs confirmation') },
                { value: 'inferred', label: t('推断', 'Inferred') },
                { value: 'confirmed', label: t('已确认', 'Confirmed') },
              ]}
              onChange={option => setFactState(option.value)}
            />
            <Button
              color="secondary"
              variant="ghost"
              size="sm"
              onClick={() => setFactHistory(value => !value)}
            >
              {t('修订记录', 'Revision history')}
            </Button>
          </footer>
          {factHistory && (
            <div className="ui-detail-note">
              {t(
                '第 1 版：初始示例。上方切换仅展示状态外观，不生成真实修订。',
                'Version 1: initial example. Changing the state above only demonstrates its appearance and creates no revision.',
              )}
            </div>
          )}
        </div>
      </Spec>
      <Spec id="artifact">
        <ArtifactCard
          artifact={{
            name: t('周末计划.md（演示）', 'Weekend plan.md (demo)'),
            version: versions.length,
          }}
          onOpen={() => {
            setArtifactOpen(value => !value);
            setArtifactView('preview');
          }}
        />
        {artifactOpen && (
          <div className="ui-business-panel">
            <header>
              <div>
                <DemoBadge />
                <h4>{t('周末计划.md', 'Weekend plan.md')}</h4>
              </div>
              <Badge color="secondary" size="sm">
                {t(`第 ${versions.length} 版`, `Version ${versions.length}`)}
              </Badge>
            </header>
            <SegmentedControl
              value={artifactView}
              onChange={setArtifactView}
              aria-label={t('成果示例视图', 'Artifact example view')}
            >
              <SegmentedControl.Option value="preview">
                {t('预览', 'Preview')}
              </SegmentedControl.Option>
              <SegmentedControl.Option value="edit">{t('编辑', 'Edit')}</SegmentedControl.Option>
              <SegmentedControl.Option value="history">
                {t('版本', 'Versions')}
              </SegmentedControl.Option>
            </SegmentedControl>
            <div className="ui-artifact-content">
              {artifactView === 'edit' ? (
                <Textarea
                  aria-label={t('成果示例正文', 'Artifact example content')}
                  rows={5}
                  value={draft}
                  onChange={event => setDraft(event.target.value)}
                />
              ) : artifactView === 'history' ? (
                <>
                  <Select
                    aria-label={t('查看成果版本', 'View artifact version')}
                    value={String(selectedVersion)}
                    options={versions.map((_, index) => ({
                      value: String(index),
                      label: t(
                        `第 ${index + 1} 版${index === versions.length - 1 ? '，最新' : ''}`,
                        `Version ${index + 1}${index === versions.length - 1 ? ', latest' : ''}`,
                      ),
                    }))}
                    onChange={option => setSelectedVersion(Number(option.value))}
                  />
                  <Markdown>{versions[selectedVersion]}</Markdown>
                </>
              ) : (
                <Markdown>{latest}</Markdown>
              )}
            </div>
            <footer>
              <span className="ui-muted">
                {draft === latest
                  ? t('页面内示例，已同步', 'On-page example, up to date')
                  : t('有未保存的示例修改', 'Unsaved example changes')}
              </span>
              <Button
                color="primary"
                disabled={draft === latest}
                onClick={() => {
                  setVersions([...versions, draft]);
                  setSelectedVersion(versions.length);
                }}
              >
                {t('保存示例版本', 'Save example version')}
              </Button>
            </footer>
          </div>
        )}
      </Spec>
    </CatalogueSection>
  );
}
