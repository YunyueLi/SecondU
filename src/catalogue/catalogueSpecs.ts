import { createContext } from 'react';
import { t } from '../i18n';
import { catalogueMatches } from './catalogue-model.mjs';

export const getGroups = () =>
  [
    {
      id: 'foundations',
      title: t('基础规范', 'Foundations'),
      description: t(
        '以文字、空间和语义色建立清晰层级，明暗主题共用同一套规则。',
        'Type, spacing, and semantic colors provide a consistent hierarchy in light and dark themes.',
      ),
    },
    {
      id: 'controls',
      title: t('输入与选择', 'Input and selection'),
      description: t(
        '标签说明要做什么，状态说明现在能做什么。先操作，再观察变化。',
        'Labels explain the action. States show what is available. Try the controls to see their behavior.',
      ),
    },
    {
      id: 'navigation',
      title: t('导航与浮层', 'Navigation and overlays'),
      description: t(
        '切换、补充信息和需要专注的操作，采用不同的交互层级。',
        'Switch views, reveal context, and focus on a task at the appropriate interaction level.',
      ),
    },
    {
      id: 'feedback',
      title: t('反馈与状态', 'Feedback and states'),
      description: t(
        '让进行、等待、完成和失败可区分；有问题时给出具体的下一步。',
        'Distinguish progress, waiting, completion, and failure. Provide a clear next step when something goes wrong.',
      ),
    },
    {
      id: 'motion',
      title: t('光效与动效', 'Light and motion'),
      description: t(
        '从参考素材到可操作的本地样本。先比较形态、强度与状态，再决定使用位置。',
        'From references to interactive local studies. Compare form, intensity, and state before choosing an application.',
      ),
    },
    {
      id: 'patterns',
      title: t('业务组合', 'Product patterns'),
      description: t(
        '将基础控件组合用于任务、个人认知和成果展示，以下交互均在页面内演示。',
        'Combine controls for tasks, personal context, and artifacts in self-contained on-page demos.',
      ),
    },
  ] as const;

export type GroupId = ReturnType<typeof getGroups>[number]['id'];

export const getSpecs = () =>
  [
    [
      'type',
      'foundations',
      t('文字层级', 'Type hierarchy'),
      'Typography',
      t(
        '正文、控件和标签 14px，次级说明 13px，时间与版本 12px。设置窗口标题 17px，内容标题 18px。以下为默认值，随外观字号调整。',
        'Body text, controls and labels use 14px, supporting text 13px, and time and version metadata 12px. Settings use 17px window titles and 18px content headings. These defaults follow the appearance scale.',
      ),
    ],
    [
      'settings-scale',
      'foundations',
      t('配置页面文字', 'Configuration typography'),
      'SettingsTypeScale',
      t(
        '设置与 Agent 详情共用同一套设置页字号层级，窄屏下保持正文清晰可读。',
        'Settings and Agent details share one type scale and keep body text readable on narrow screens.',
      ),
    ],
    [
      'spacing',
      'foundations',
      t('空间与形状', 'Spacing and shape'),
      'Spacing',
      t(
        '相关内容靠近，区块之间留白。面板圆角 12px，常规操作高度 36px。',
        'Group related content and separate sections with space. Panels use 12px corners; standard controls are 36px tall.',
      ),
    ],
    [
      'color',
      'foundations',
      t('语义颜色', 'Semantic colors'),
      'Tokens',
      t(
        '白灰表面与细分隔组织内容；状态色只用于确有含义的反馈。',
        'Neutral surfaces and subtle borders organize content. Status colors communicate specific meaning.',
      ),
    ],
    [
      'identity',
      'foundations',
      t('图标与身份', 'Icons and identity'),
      'Icon，Avatar',
      t(
        '使用官方图标和头像组件。图标操作需有文字标签或可访问名称。',
        'Use official icons and avatars. Icon actions need a visible label or accessible name.',
      ),
    ],
    [
      'recommendation-icons',
      'foundations',
      t('推荐图标目录', 'Recommendation icon catalogue'),
      'RecommendationIconCatalogue',
      t(
        '28 种任务语义与 18 个应用品牌共用一套图标。按场景、名字筛选，或输入推荐文字检查自动匹配结果。',
        'One registry covers 28 task types and 18 app brands. Filter by category or name, then try text to inspect automatic matching.',
      ),
    ],
    [
      'connector-icons',
      'foundations',
      t('连接器品牌图标', 'Connector brand icons'),
      'ServiceIcon',
      t(
        '复用连接目录中的原素材与组件，在实际显示尺寸下检查清晰度。',
        'The same assets and component used in the connector directory, at their actual display size.',
      ),
    ],
    [
      'button',
      'controls',
      t('操作按钮', 'Buttons'),
      'Button',
      t(
        '主要操作保持单一，次要操作降一级。加载与禁用状态明确阻止重复操作。',
        'Give one action primary emphasis. Loading and disabled states prevent duplicate actions.',
      ),
    ],
    [
      'input',
      'controls',
      t('单行输入', 'Text input'),
      'Input',
      t(
        '保留可见标签，提示文字提供例子，错误信息说明如何改正。',
        'Keep a visible label, show examples in placeholders, and explain how to fix errors.',
      ),
    ],
    [
      'textarea',
      'controls',
      t('长文本', 'Long text'),
      'Textarea',
      t(
        '多行内容随输入增长。说明与字数保持在输入区域附近。',
        'Multiline fields grow with content. Keep guidance and character counts nearby.',
      ),
    ],
    [
      'select',
      'controls',
      t('下拉选择', 'Select'),
      'Select',
      t(
        '选项较多或空间有限时使用。选择后的值直接留在控件里。',
        'Use for longer option lists or limited space. The selected value stays visible.',
      ),
    ],
    [
      'platform-select',
      'controls',
      t('通信平台选择', 'Platform selection'),
      'PlatformSelect',
      t(
        '导入记录和通信工具共用这个组件：品牌图标、搜索、选中标记与 220px 紧凑菜单保持一致。',
        'Imports and messaging tools share this component: brand icons, search, selection marks, and a compact 220px menu.',
      ),
    ],
    [
      'checkbox',
      'controls',
      t('复选与授权', 'Checkboxes and consent'),
      'Checkbox',
      t(
        '每一项可独立选择，授权范围明确清晰。',
        'Each option is independent, with clear and explicit scope.',
      ),
    ],
    [
      'switch',
      'controls',
      t('开关', 'Switches'),
      'Switch',
      t(
        '表达即时生效的二元状态，旁边用文字说明当前状态。',
        'Use for an immediate binary setting, with text describing its current state.',
      ),
    ],
    [
      'radio',
      'controls',
      t('互斥选择', 'Radio selection'),
      'RadioGroup',
      t(
        '少量选项完整展开，方便对比。只允许选中一项。',
        'Show a short list in full for comparison. Only one option can be selected.',
      ),
    ],
    [
      'slider',
      'controls',
      t('连续范围', 'Range slider'),
      'Slider',
      t(
        '用数值和单位解释滑块。支持方向键调整与恢复默认值。',
        'Show values and units. Support arrow keys and resetting to a default.',
      ),
    ],
    [
      'segments',
      'navigation',
      t('同一对象的视图', 'Object views'),
      'SegmentedControl',
      t(
        '切换预览、编辑与版本，始终围绕同一个对象。',
        'Switch between preview, editing, and versions of the same object.',
      ),
    ],
    [
      'section-link',
      'navigation',
      t('相关页面入口', 'Related page links'),
      'SectionLink',
      t(
        '区块标题旁的页面入口使用带箭头的次级描边按钮。复用官方按钮的悬停和键盘焦点状态，保持链接语义。',
        'Use a secondary outline button with an arrow beside section headings. Preserve link semantics and the standard hover and keyboard focus states.',
      ),
    ],
    [
      'menu',
      'navigation',
      t('操作菜单', 'Action menus'),
      'Menu',
      t(
        '收纳次要操作。可用项、选中项与禁用项保持清晰。',
        'Group secondary actions. Make available, selected, and disabled options distinct.',
      ),
    ],
    [
      'popover',
      'navigation',
      t('就地查看依据', 'Inline context'),
      'Popover',
      t(
        '简短来源与补充设置就地展开，避免把每次查看都变成中断。',
        'Reveal short sources and settings in place without interrupting the main task.',
      ),
    ],
    [
      'tooltip',
      'navigation',
      t('悬停与焦点提示', 'Hover and focus hints'),
      'Tooltip，CopyButton',
      t(
        '鼠标悬停或键盘聚焦时出现。重要说明不能只存在于提示中。',
        'Appear on hover or keyboard focus. Essential instructions must also be visible elsewhere.',
      ),
    ],
    [
      'dialog',
      'navigation',
      t('专注对话框', 'Focused dialogs'),
      t('应用对话框组合', 'App dialog pattern'),
      t(
        '用于需要完整输入的操作。支持 Escape、焦点约束和关闭后返回触发点。',
        'Use for focused input. Support Escape, focus containment, and returning focus on close.',
      ),
    ],
    [
      'badges',
      'feedback',
      t('状态标签', 'Status badges'),
      'Badge，TaskBadge',
      t(
        '文字传达状态，颜色辅助识别，在视觉上与可点击按钮保持区分。',
        'Text carries the status and color aids recognition, staying visually distinct from buttons.',
      ),
    ],
    [
      'alert',
      'feedback',
      t('就地反馈', 'Inline feedback'),
      'Alert',
      t(
        '标题先说明结果，正文说明影响。可以恢复时，将动作放在同一处。',
        'State the result in the title and its impact below. Keep recovery actions nearby.',
      ),
    ],
    [
      'setup-hint',
      'feedback',
      t('接入提示', 'Setup hints'),
      'SetupHint',
      t(
        '尚未接入的状态放在输入框下，用一行说明和直接入口。错误与失败另用反馈组件。',
        'Show setup guidance below the composer as a short line with a direct action. Use error feedback for failures.',
      ),
    ],
    [
      'loading',
      'feedback',
      t('加载与等待', 'Loading and waiting'),
      'Indicator',
      t(
        '在真实等待时显示加载状态；进度未知时使用不确定指示器。下方可手动切换演示。',
        'Show loading during real waits, using an indeterminate indicator when progress is unknown. Toggle this example manually.',
      ),
    ],
    [
      'recovery',
      'feedback',
      t('错误与恢复', 'Errors and recovery'),
      'Input，Alert',
      t(
        '保留用户输入并指出具体问题。下方示例用于演示本地地址格式校验。',
        'Preserve input and pinpoint the issue. This example demonstrates local URL format validation.',
      ),
    ],
    [
      'empty',
      'feedback',
      t('空白与无匹配', 'Empty and no results'),
      'EmptyMessage',
      t(
        '区分尚无内容和没有搜索结果，给出对应的下一步。',
        'Distinguish missing content from empty search results and offer an appropriate next step.',
      ),
    ],
    [
      'activity-edge',
      'motion',
      t('呼吸柔光', 'Breathing glow'),
      'ActivityEdge',
      t(
        '稳定的圆角轮廓与缓慢明灭、迁移的柔光阴影，仅在任务执行时显示。',
        'A stable rounded outline with soft shadows that slowly breathe and drift, visible only while a task runs.',
      ),
    ],
    [
      'light-families',
      'motion',
      t('七类光效研究', 'Seven light families'),
      'LightStudy',
      t(
        '默认展示当前呼吸柔光，并比较渐变轮廓、指针聚光、占位扫光、镜面扫光与轮廓显现；沿边光束保留为独立研究类别。',
        'Start with the current breathing glow, then compare gradient border, spotlight, skeleton shimmer, specular sweep, and contour reveal. Border beam remains a separate study category.',
      ),
    ],
    [
      'agent-badge',
      'patterns',
      t('Agent 工牌', 'Agent badges'),
      'AgentBadgeStage',
      t(
        '与我的 Agents、角色发现共用工牌。切换单行与两行介绍，头像、名称和底栏位置保持固定。',
        'The badge shared by My Agents and role discovery. One- and two-line roles keep the avatar, name, and footer in place.',
      ),
    ],
    [
      'composer',
      'patterns',
      t('对话输入框', 'Conversation composer'),
      'ComposerSurface',
      t(
        '新对话和已有对话共用同一套输入、模型、工具与背景组件，下方为页面内示例。',
        'New and existing chats share the same input, model, tool, and context components, shown here as an on-page demo.',
      ),
    ],
    [
      'platform-filter',
      'patterns',
      t('平台筛选', 'Platform filters'),
      'PlatformFilter',
      t(
        '与聊天记录和时间轴使用相同的平台菜单；选中状态与显示内容同步。',
        'The same platform menu used by conversations and the timeline, with a visible selected state.',
      ),
    ],
    [
      'suggestion-row',
      'patterns',
      t('推荐任务', 'Suggested tasks'),
      'HomeSuggestions',
      t(
        '与首页共用的三行建议：悬停高亮、来源详情、品牌链接、收起与恢复。点击建议将内容追加到下方草稿，保留已有文字。',
        'The same three suggestions used on Home: hover feedback, source details, brand links, dismissal and restore. Choosing one appends it to the draft below, preserving existing text.',
      ),
    ],
    [
      'illustrations',
      'patterns',
      t('局部插画', 'Spot illustrations'),
      'SpotIllustration',
      t(
        '原始透明插画用于交流、项目、人生记录与自动任务的局部引导。',
        'Original transparent illustrations for conversations, projects, moments, and routines.',
      ),
    ],
    [
      'startup',
      'patterns',
      t('启动与重试', 'Startup and retry'),
      'StartupScreen',
      t(
        '与应用启动共用加载和错误界面，重试在本页切换状态。',
        'The loading and error surface shared with app startup. Retry changes this local example only.',
      ),
    ],
    [
      'graph',
      'patterns',
      t('关系图谱', 'Relationship graph'),
      'RelationshipGraph',
      t(
        '真实图谱组件，包含常规、空白与 800 人虚构样本；支持筛选、搜索与缩放。',
        'The real graph with standard, empty, and 800-person fictional samples, including filters, search, and zoom.',
      ),
    ],
    [
      'task',
      'patterns',
      t('任务与活动', 'Tasks and activity'),
      t('任务状态组合', 'Task state pattern'),
      t(
        '结果、活动与等待原因同屏可见。展开细节时保持主线简洁。',
        'Keep results, activity, and waiting reasons together. Reveal details without obscuring the main flow.',
      ),
    ],
    [
      'approval',
      'patterns',
      t('单次审批', 'One-time approval'),
      t('授权组合', 'Approval pattern'),
      t(
        '写清动作、对象和范围。批准与拒绝都留下明确状态。',
        'State the action, target, and scope. Record both approval and rejection clearly.',
      ),
    ],
    [
      'cognition',
      'patterns',
      t('认知与证据', 'Understanding and evidence'),
      t('认知组合', 'Understanding pattern'),
      t(
        '事实、推断、候选分开；来源与修订历史始终可以回看。',
        'Distinguish confirmed, inferred, and candidate information. Keep sources and revision history accessible.',
      ),
    ],
    [
      'artifact',
      'patterns',
      t('成果与版本', 'Artifacts and versions'),
      t('编辑器组合', 'Editor pattern'),
      t(
        '预览与编辑共用内容。保存创建新版本，历史版本可以查看。',
        'Preview and edit the same content. Saving creates a version; earlier versions remain available.',
      ),
    ],
  ] as const;

export type SpecId = ReturnType<typeof getSpecs>[number][0];
export const CatalogueQuery = createContext('');
export const matches = catalogueMatches;
