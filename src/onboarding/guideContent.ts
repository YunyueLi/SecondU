import { t } from '../i18n';

export type GuideChapterId =
  | 'vision'
  | 'devices'
  | 'cognition'
  | 'life'
  | 'experts'
  | 'projects'
  | 'finance'
  | 'setup'
  | 'world'
  | 'history';
export type GuideChapter = {
  id: GuideChapterId;
  label: string;
  title: string;
  description: string;
  note: string;
  action: string;
  target?: string;
  uses: string[];
  preview?: boolean;
};
export {
  GUIDE_VERSION,
  readGuideProgress,
  hasSeenProductGuide,
  saveGuideProgress,
  completeGuideChapter,
} from './guideProgress.mjs';
export function getGuideChapters(): GuideChapter[] {
  return [
    {
      id: 'vision',
      label: t('产品概览', 'Overview'),
      title: t('你的数字分身，从懂你到为你行动', 'Your digital twin, from understanding to action'),
      description: t(
        '持续理解你的经历、价值观与长期目标，与你讨论选择和取舍，再把决定带入行动。理解有来源，也能由你修正。',
        'Build an enduring understanding of your experiences, values and long-term goals. Discuss choices and trade-offs, then turn your decisions into action. Inspect and correct that understanding at any time.',
      ),
      note: t(
        '资料保存在本机，模型由你选择；云模型会接收经授权用于当前任务的内容。引导使用虚构资料，跨设备章节为方向演示。可进入示例空间，随时返回自己的空间。',
        'Sources stay on this computer and you choose the model; cloud models receive authorized task context. The guide uses fictional sources, and the cross-device chapter is a concept demonstration. Open the example workspace and return to your own space at any time.',
      ),
      action: t('查看示例', 'View example'),
      target: 'assistant',
      uses: [
        t('在持续更新的个人认知基础上开展任务', 'Work from an evolving understanding of you'),
        t(
          '梳理重要选择的信息、得失与不确定性',
          'Discuss facts, trade-offs and uncertainty in important choices',
        ),
        t('保留任务依据、成果与修改记录', 'Keep evidence, results and revisions'),
      ],
    },
    {
      id: 'cognition',
      label: t('数字分身', 'Digital twin'),
      title: t('让数字分身持续理解你', 'A digital twin that keeps learning about you'),
      description: t(
        '从分身建设开始，带入文字、照片、聊天记录或已有 AI 记忆。先保存原件，再核对模型整理出的经历、关系与偏好，让确认后的理解参与新任务。',
        'Start in Twin building with text, photos, conversations or existing AI memory. Preserve originals, review the experiences, relationships and preferences a model identifies, and use confirmed understanding in new tasks.',
      ),
      note: t(
        '七类材料入口共用同一资料库；资料可限定于当前任务，理解候选经你确认后生效。最后一步生成可编辑草稿，由你决定是否发送。',
        'Seven material entries share one source library. Keep materials scoped to a task, review suggested understanding, and decide when to send the editable draft.',
      ),
      action: t('开始分身建设', 'Build your twin'),
      target: 'building',
      uses: [
        t('保留原始资料与判断依据', 'Keep original records and supporting evidence'),
        t('区分已确认事实与待复核判断', 'Separate confirmed facts from interpretations'),
        t(
          '核对后带入任务草稿，自行决定发送',
          'Review context, prepare a draft and choose when to send',
        ),
      ],
    },
    {
      id: 'life',
      label: t('任务执行', 'Task execution'),
      title: t(
        '一起想清楚，再把决定做好',
        'Think it through, then put your decision into practice',
      ),
      description: t(
        '无论是购房定居、选择学校、换工作，还是亲密关系中的重要选择，都可以结合个人背景讨论事实、得失与不确定性。提供参考，由你决定。',
        'For a home, education, career move or important relationship choice, discuss facts, trade-offs and uncertainty in light of your personal context. Use the discussion as a reference; the decision is yours.',
      ),
      note: t(
        '问题修改保留独立分支与原对话；文本成果可编辑保存版本，PDF 与 Office 为只读预览。真实任务需配置模型与相应工具。',
        'Message edits preserve the original chat in a separate branch. Text results support saved revisions; PDF and Office previews are read-only. Live tasks need a model and relevant tools.',
      ),
      action: t('创建任务', 'Create a task'),
      target: 'assistant',
      uses: [
        t('比较选择与长期目标是否相符', 'Compare choices against your long-term goals'),
        t(
          '追问依据与遗漏，把建议当作思考起点',
          'Question evidence and omissions, using advice as a starting point',
        ),
        t('修改同一成果并保留版本', 'Edit the same result and keep its versions'),
      ],
    },
    {
      id: 'experts',
      label: t('多专家协作', 'Expert collaboration'),
      title: t('围绕任务开展多专家协作', 'Coordinate specialists around a task'),
      description: t(
        '选择专家或团队，描述目标与材料。查看阶段分工、成员模型和预期成果，确认后开始协作，再检查会话与文件交接。',
        'Choose an expert or team and describe your goal and materials. Review stages, member models and expected results, confirm execution, then inspect sessions and file handoffs.',
      ),
      note: t(
        '支持共同讨论与负责人调度。真实任务中执行树按运行事件实时更新；此处展示虚构演示状态，外部账户需分别连接。',
        'Discussion and lead-based teams are both available. Live execution trees update from runtime events; this preview uses fictional states, and external accounts connect separately.',
      ),
      action: t('查看专家', 'View experts'),
      target: 'agents',
      uses: [
        t('在已选成员旁直接指定负责人', 'Assign the lead beside a selected member'),
        t(
          '查看方案后确认执行，再次运行从新材料开始',
          'Confirm a reviewed plan and start a rerun with fresh materials',
        ),
        t(
          '查看派发、待审批、结果与失败状态',
          'Inspect assignments, approvals, results and failures',
        ),
      ],
    },
    {
      id: 'projects',
      label: t('项目上下文', 'Project context'),
      title: t('保留项目上下文，持续跟进', 'Preserve context and follow progress'),
      description: t(
        '预览文档、代码、表格与 PDF，保留原文件和版本，按计划跟进项目。',
        'Preview documents, code, tables and PDFs; keep originals and revisions, and follow up on the project.',
      ),
      note: t(
        '代码高亮、表格与本地 PDF 预览可用；Office 预览需本机安装 LibreOffice，原文件始终保留。自动化需服务持续运行。',
        'Code highlighting, tables and local PDF previews are available. Office previews require local LibreOffice; original files remain available. Automations require the service to keep running.',
      ),
      action: t('打开项目', 'Open projects'),
      target: 'projects',
      uses: [
        t('在同一位置查看不同格式成果', 'Inspect different result formats in one place'),
        t('根据进度与决策继续已有工作', 'Continue from recorded progress and decisions'),
        t('通过自动化整理、提醒与执行', 'Automate reviews, reminders and agreed actions'),
      ],
    },
    {
      id: 'finance',
      label: t('个人财务', 'Personal finance'),
      title: t('看清账户、资产与日常收支', 'See your accounts, assets and everyday finances'),
      description: t(
        '从「更多」打开财务，选择汇总币种，再手动记录或连接支持的账户。查看资产结构与占比，逐层核对持仓、行情、负债和收支，并准备财务规划与周报。',
        'Open Finance from More, choose a reporting currency, and add accounts manually or connect a supported provider. Explore assets and allocation, inspect holdings, prices, debts and transactions, and prepare plans and weekly reports.',
      ),
      note: t(
        '演示金额均为虚构。可读取的数据取决于机构和地区，连接、同步与行情分别显示状态和时间。连接器采用只读模式，讨论前可先审阅将带入的财务摘要。',
        'All amounts shown are fictional. Available data depends on provider and region, with separate states and timestamps for connections, sync, and quotes. Connectors are read-only, and you can review the financial summary before adding it to a discussion.',
      ),
      action: t('打开财务', 'Open Finance'),
      target: 'finance/overview',
      uses: [
        t(
          '按机构、账户、币种与资产类型查看分布',
          'Explore allocation by institution, account, currency and asset type',
        ),
        t(
          '核对来源、更新时间与未完成的折算',
          'Inspect sources, timestamps and incomplete conversions',
        ),
        t(
          '记录收支、准备规划与可审阅的周报',
          'Record transactions and prepare plans and reviewable weekly reports',
        ),
      ],
    },
    {
      id: 'setup',
      label: t('配置工作区', 'Set up your workspace'),
      title: t('选择工具、电脑和常用功能', 'Choose your tools, computer and everyday features'),
      description: t(
        '桌面版已内置执行组件。先在设置中连接模型，再按任务需要连接工具，并检查本机或已配置的远端电脑。从「更多」固定常用功能，调整主题、强调色和呼吸柔光。首页建议可先查看来源，再带入对话。',
        'The desktop app includes its execution runtime. Connect a model in Settings, add tools when a task needs them, and inspect this computer or a configured remote computer. Pin frequent features from More, adjust the theme, accent and breathing glow, and inspect a home suggestion’s sources before starting a conversation.',
      ),
      note: t(
        '此处展示虚构配置。目录中的服务需单独授权连接，本机检测与远端电脑分别核验。远端任务需选择已配置的电脑和工作目录，开发中入口带有 Dev 标识。',
        'This scene uses fictional settings. Directory services connect individually, and local checks and remote computers verify separately. Remote tasks use a configured computer and working directory; features in development carry a Dev badge.',
      ),
      action: t('配置我的电脑', 'Set up my computer'),
      target: 'settings/computer',
      uses: [
        t(
          '按真实状态识别可用、待配置和连接失败',
          'Distinguish available, unconfigured and failed connections',
        ),
        t('选择当前任务使用的电脑与工作目录', 'Choose the computer and directory for a task'),
        t(
          '保留自己的导航、语言与外观偏好',
          'Keep your navigation, language and appearance preferences',
        ),
      ],
    },
    {
      id: 'devices',
      label: t('跨设备协同', 'Across devices'),
      title: t('跨设备继续同一项任务', 'Continue the same task across devices'),
      description: t(
        '语音和图像进入同一任务，跨设备继续编辑与确认。',
        'Bring voice and images into one task, then continue editing and reviewing across devices.',
      ),
      note: t(
        '以下为跨设备协同流程演示；每次任务均按相关性和你的权限选取资料。',
        'This animated walkthrough illustrates cross-device continuity; each task selects sources by relevance and your permissions.',
      ),
      action: t('继续浏览', 'Continue'),
      uses: [
        t('完整保留原始资料、来源与时间', 'Retain originals, sources and timestamps'),
        t('换设备后继续同一任务与成果', 'Continue the same task and result on another device'),
        t('离线恢复时核对版本与确认状态', 'Check revisions and approvals when reconnecting'),
      ],
      preview: true,
    },
    {
      id: 'world',
      label: t('能力与连接', 'Capabilities and connections'),
      title: t(
        '让专业能力走出去，让合适的人相遇',
        'Share expertise and connect with the right people',
      ),
      description: t(
        '把选定的个人理解带给其他 AI 工具，或在自己划定的范围内提供专业帮助。新的协作与相识，也从双方愿意分享的内容开始。',
        'Bring selected personal context to other AI tools, or offer professional help within limits you choose. Collaboration and new connections begin with what each person wants to share.',
      ),
      note: t(
        '可导出所选理解，或明确授权其他 AI 通过只读 MCP 查看固定快照，随时撤回。远程服务、真实社交匹配与交易仍在开发中。',
        'Export your context or explicitly authorize another AI to read a fixed, selected snapshot through read-only MCP. Revoke access at any time. Remote services, live matching and transactions remain in development.',
      ),
      action: t('查看 Agent 市场', 'View the Agent market'),
      target: 'agents/market',
      uses: [
        t(
          '将专业方法转化为受限咨询能力',
          'Make professional methods available for scoped consultation',
        ),
        t(
          '选择开放哪些理解，审阅后授权只读访问',
          'Select context and review it before granting read-only access',
        ),
        t('查看调用记录，随时调整或撤回', 'Inspect calls and change or revoke access'),
      ],
      preview: true,
    },
    {
      id: 'history',
      label: t('反馈更新', 'Feedback and updates'),
      title: t('从反馈中更新个人认知', 'Update personal context through feedback'),
      description: t(
        '新的经历可能改变你的目标与判断。保留原来的依据，核对新的理解，让确认后的修正参与下一次讨论与行动。',
        'New experiences can change your goals and judgments. Keep the original evidence, review the new understanding, and bring confirmed corrections to your next discussion or task.',
      ),
      note: t(
        '任务反馈可形成待确认候选，确认后用于新任务；模型升级后的批量重解析仍在规划中。',
        'Task feedback can create reviewable candidates for future tasks. Bulk reanalysis after model upgrades remains planned.',
      ),
      action: t('开始使用 SecondU', 'Start using SecondU'),
      target: 'assistant',
      uses: [
        t('保留原始证据与历史版本', 'Preserve original evidence and earlier versions'),
        t('复核新信息、纠正与实际结果', 'Review new information, corrections and outcomes'),
        t('将确认后的理解用于后续任务', 'Apply confirmed understanding to future tasks'),
      ],
    },
  ];
}
