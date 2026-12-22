import { formatDurationLabel } from './auday-local.mjs';

/**
 * Fictional bilingual demo episodes for showcase spaces.
 * Strictly fictional characters and synthetic audio tracks — never real user records.
 */
export function buildDemoVoiceTimeline(locale = 'zh-CN', audioUrlFor) {
  const en = locale === 'en';
  const rawEpisodes = en
    ? [
        {
          id: 'demo-voice-ep-1',
          source: 'auday',
          sessionId: 'DEMO-AUDAY-01',
          date: '2026-09-30',
          timeRange: '14:10–14:46',
          durationSeconds: 36,
          title: 'Workbench beta scope & keyboard review',
          summary:
            'Aligned with Maya and Devon on locking the beta layout before Friday, keeping side-panel focus restoration and trimming onboarding copy to one screen.',
          people: ['Maya', 'Devon'],
          suggestedPeople: ['Maya', 'Devon'],
          scene: 'Studio sync',
          note: 'Fictional demo recording synced in Auday format.',
          audioSegments: [
            {
              id: 'seg-1',
              fileName: 'demo-en-1a.wav',
              startClock: '14:10',
              endClock: '14:28',
              durationSeconds: 18,
              variant: 0,
            },
            {
              id: 'seg-2',
              fileName: 'demo-en-1b.wav',
              startClock: '14:28',
              endClock: '14:46',
              durationSeconds: 18,
              variant: 1,
            },
          ],
          highlights: [
            {
              id: 'hl-en-1a',
              start: '14:12',
              offsetSec: 2,
              title: 'Lock beta layout before Friday',
              summary:
                'Stop moving primary panes so testers can compare notes on one stable surface.',
            },
            {
              id: 'hl-en-1b',
              start: '14:29',
              offsetSec: 19,
              title: 'Keyboard focus and Escape behavior',
              summary: 'Closing the side panel returns focus to the button that opened it.',
            },
          ],
          lines: [
            {
              id: 'l-en-1',
              clock: '14:10:12',
              offsetSec: 0,
              speaker: 'Caspian',
              text: 'Let us freeze the main pane layout today so Friday testers see one consistent surface.',
            },
            {
              id: 'l-en-2',
              clock: '14:12:04',
              offsetSec: 4,
              speaker: 'Maya',
              text: 'Agreed. The file list reads much better once filenames wrap cleanly to two lines.',
            },
            {
              id: 'l-en-3',
              clock: '14:15:30',
              offsetSec: 9,
              speaker: 'Devon',
              text: 'I also trimmed the empty state copy down to one sentence so it feels calm.',
            },
            {
              id: 'l-en-4',
              clock: '14:28:18',
              offsetSec: 18,
              speaker: 'Caspian',
              text: 'Quick check on keyboard flow: does Escape return focus to the toolbar button?',
            },
            {
              id: 'l-en-5',
              clock: '14:30:02',
              offsetSec: 23,
              speaker: 'Maya',
              text: 'Yes, and unsaved drafts stay intact if someone closes the drawer by accident.',
            },
            {
              id: 'l-en-6',
              clock: '14:41:45',
              offsetSec: 30,
              speaker: 'Devon',
              text: 'Great. I will send the updated checklist right after this call.',
            },
          ],
        },
        {
          id: 'demo-voice-ep-2',
          source: 'auday',
          sessionId: 'DEMO-AUDAY-02',
          date: '2026-09-29',
          timeRange: '19:15–19:37',
          durationSeconds: 22,
          title: 'Evening walk: four-week research experiment',
          summary:
            'Solo reflection on keeping hands-on engineering time while testing a deeper four-week research sprint inside the current role.',
          people: [],
          suggestedPeople: ['Maya'],
          scene: 'Evening walk',
          audioSegments: [
            {
              id: 'seg-1',
              fileName: 'demo-en-2a.wav',
              startClock: '19:15',
              endClock: '19:37',
              durationSeconds: 22,
              variant: 2,
            },
          ],
          highlights: [
            {
              id: 'hl-en-2a',
              start: '19:18',
              offsetSec: 4,
              title: 'Test the idea as a 4-week trial',
              summary: 'Treat it as a bounded experiment rather than an irreversible career jump.',
            },
          ],
          lines: [
            {
              id: 'l-en-21',
              clock: '19:15:20',
              offsetSec: 0,
              speaker: 'Caspian',
              text: 'Note to self: do not turn a four-week curiosity into a permanent career decision on day one.',
            },
            {
              id: 'l-en-22',
              clock: '19:18:10',
              offsetSec: 6,
              speaker: 'Caspian',
              text: 'Ask Maya which scope I can hand off for one month while protecting two deep-work mornings.',
            },
            {
              id: 'l-en-23',
              clock: '19:26:40',
              offsetSec: 14,
              speaker: 'Caspian',
              text: 'Review energy, output quality, and family time after four weeks before deciding next steps.',
            },
          ],
        },
        {
          id: 'demo-voice-ep-3',
          source: 'import',
          date: '2026-09-27',
          timeRange: '11:05–11:21',
          durationSeconds: 16,
          title: 'Imported voice memo: coastal photo print shortlist',
          summary:
            'Shortlisted twelve prints for the weekend book layout and noted paper stock preferences.',
          people: [],
          suggestedPeople: ['Devon'],
          scene: 'Voice memo',
          audioSegments: [
            {
              id: 'seg-1',
              fileName: 'demo-en-3a.wav',
              startClock: '11:05',
              endClock: '11:21',
              durationSeconds: 16,
              variant: 1,
            },
          ],
          highlights: [],
          lines: [
            {
              id: 'l-en-31',
              clock: '11:05:08',
              offsetSec: 0,
              speaker: 'Caspian',
              text: 'Imported memo: keep the overcast cliff frames natural instead of pushing sunset warmth.',
            },
            {
              id: 'l-en-32',
              clock: '11:11:30',
              offsetSec: 7,
              speaker: 'Caspian',
              text: 'Devon suggested matte cotton paper for the twelve-photo set so glare stays low.',
            },
          ],
        },
      ]
    : [
        {
          id: 'demo-voice-ep-1',
          source: 'auday',
          sessionId: 'DEMO-AUDAY-01',
          date: '2026-09-30',
          timeRange: '14:10–14:46',
          durationSeconds: 36,
          title: '工作台内测布局定稿与交互走查',
          summary:
            '和陈伟、叶涛、唐丽对齐了周五内测版本：锁定主布局不再折腾，重点修好窄屏文件名折行、保存状态反馈以及按 Escape 关闭侧栏后的焦点返回。',
          people: ['陈伟', '叶涛', '唐丽'],
          suggestedPeople: ['陈伟', '叶涛', '唐丽'],
          scene: '办公室讨论',
          note: '虚构示例录音（模拟 Auday 桌面端多段同步格式）。',
          audioSegments: [
            {
              id: 'seg-1',
              fileName: 'demo-zh-1a.wav',
              startClock: '14:10',
              endClock: '14:28',
              durationSeconds: 18,
              variant: 0,
            },
            {
              id: 'seg-2',
              fileName: 'demo-zh-1b.wav',
              startClock: '14:28',
              endClock: '14:46',
              durationSeconds: 18,
              variant: 1,
            },
          ],
          highlights: [
            {
              id: 'hl-zh-1a',
              start: '14:12',
              offsetSec: 3,
              title: '锁定三点给张敏看的版本',
              summary: '今天不再改大布局，只收口窄屏折行和保存状态文案。',
            },
            {
              id: 'hl-zh-1b',
              start: '14:29',
              offsetSec: 19,
              title: '键盘 Escape 焦点返回与草稿保护',
              summary: '关闭右侧栏后光标自动回到原触发按钮，未保存草稿不丢失。',
            },
          ],
          lines: [
            {
              id: 'l-zh-1',
              clock: '14:10:15',
              offsetSec: 0,
              speaker: '陈伟',
              text: '我把窗口缩窄试了一遍，现在文件名能看全了，比前天顺眼很多。',
            },
            {
              id: 'l-zh-2',
              clock: '14:12:08',
              offsetSec: 4,
              speaker: '叶涛',
              text: '最多两行折行，修改日期单独一行；侧栏变窄的时候按钮自动往下排。',
            },
            {
              id: 'l-zh-3',
              clock: '14:15:22',
              offsetSec: 10,
              speaker: '唐丽',
              text: '保存那儿别光转圈糊弄，直接写清“正在保存”，成功了再变成“已保存”，失败要保留输入。',
            },
            {
              id: 'l-zh-4',
              clock: '14:28:10',
              offsetSec: 18,
              speaker: '万叶',
              text: '好，下午三点给张敏看的就是这个版本，今天不再换大布局了。',
            },
            {
              id: 'l-zh-5',
              clock: '14:31:40',
              offsetSec: 24,
              speaker: '叶涛',
              text: '另外键盘按 Escape 关右侧栏后，光标现在会准确回到原来的按钮上。',
            },
            {
              id: 'l-zh-6',
              clock: '14:40:18',
              offsetSec: 30,
              speaker: '唐丽',
              text: '空白页说明也压成了一句话，整页看着清爽很多。',
            },
          ],
        },
        {
          id: 'demo-voice-ep-2',
          source: 'auday',
          sessionId: 'DEMO-AUDAY-02',
          date: '2026-09-29',
          timeRange: '20:15–20:37',
          durationSeconds: 22,
          title: '晚间散步复盘：四周研究试验与生活边界',
          summary:
            '散步时的个人口述复盘：先在现岗位里做一次四周研究验证，不急着把试验当成最终职业决定，同时守住深度工作与回家休息的底线。',
          people: [],
          suggestedPeople: ['张敏', '周琳'],
          scene: '晚间散步口述',
          audioSegments: [
            {
              id: 'seg-1',
              fileName: 'demo-zh-2a.wav',
              startClock: '20:15',
              endClock: '20:37',
              durationSeconds: 22,
              variant: 2,
            },
          ],
          highlights: [
            {
              id: 'hl-zh-2a',
              start: '20:18',
              offsetSec: 5,
              title: '先做四周边界试验',
              summary: '保留动手能力，先和张敏确认四周内可交接的工作范围。',
            },
            {
              id: 'hl-zh-2b',
              start: '20:28',
              offsetSec: 14,
              title: '守住国庆与晚间休息时间',
              summary: '把回家和陪家人休息当作硬约束，四周后再复盘兴趣与代价。',
            },
          ],
          lines: [
            {
              id: 'l-zh-21',
              clock: '20:15:30',
              offsetSec: 0,
              speaker: '万叶',
              text: '记一下今天的想法：还是想保留亲手写代码和做原型的感觉，不想纯转管理。',
            },
            {
              id: 'l-zh-22',
              clock: '20:18:14',
              offsetSec: 6,
              speaker: '万叶',
              text: '明天找张敏聊聊，看能不能在现岗位里划出四周，做一次完整的研究和验证闭环。',
            },
            {
              id: 'l-zh-23',
              clock: '20:27:50',
              offsetSec: 14,
              speaker: '万叶',
              text: '不管怎么排，晚间休息和国庆回杭州的时间不能被挤掉，四周后再看实际体验。',
            },
          ],
        },
        {
          id: 'demo-voice-ep-3',
          source: 'import',
          date: '2026-09-28',
          timeRange: '18:05–18:21',
          durationSeconds: 16,
          title: '导入备忘录：青岛十二张相册选片与打印纸张',
          summary:
            '整理和高远聊完后的青岛相册选片想法：关掉自动美化保留阴天海边原色，12 张成套打印优先选哑光艺术纸。',
          people: [],
          suggestedPeople: ['高远', '周琳'],
          scene: '手机语音备忘录',
          audioSegments: [
            {
              id: 'seg-1',
              fileName: 'demo-zh-3a.wav',
              startClock: '18:05',
              endClock: '18:21',
              durationSeconds: 16,
              variant: 1,
            },
          ],
          highlights: [],
          lines: [
            {
              id: 'l-zh-31',
              clock: '18:05:12',
              offsetSec: 0,
              speaker: '万叶',
              text: '青岛那组十二张照片记得关掉自动美化，上次把阴天海边调成了夕阳，完全不是当时那个感觉。',
            },
            {
              id: 'l-zh-32',
              clock: '18:11:44',
              offsetSec: 8,
              speaker: '万叶',
              text: '高远建议成套打印选哑光棉质艺术纸，不反光，装册的时候翻起来更舒服。',
            },
          ],
        },
      ];

  const dailySummaries = en
    ? {
        '2026-09-30':
          'Finalized the workbench beta layout and verified keyboard focus restoration.',
        '2026-09-29':
          'Reflected on structuring a bounded four-week research trial without losing hands-on depth.',
        '2026-09-27': 'Locked twelve coastal photo prints and matte paper choice.',
      }
    : {
        '2026-09-30': '锁定工作台内测版本布局，收口窄屏折行、保存反馈与键盘焦点返回。',
        '2026-09-29': '晚间散步梳理四周研究试验边界，明确不牺牲深度工作与国庆休息时间。',
        '2026-09-28': '确认青岛十二张相册选片思路，保留阴天原色并选用哑光打印纸。',
      };

  const episodes = rawEpisodes.map(ep => {
    const audioSegments = ep.audioSegments.map(seg => ({
      id: seg.id,
      fileName: seg.fileName,
      startClock: seg.startClock,
      endClock: seg.endClock,
      durationSeconds: seg.durationSeconds,
      url: audioUrlFor({ demo: `${ep.id}:${seg.id}` }),
      variant: seg.variant,
    }));
    const charCount = ep.lines.reduce((sum, line) => sum + line.text.length, 0);
    return {
      ...ep,
      durationLabel: formatDurationLabel(ep.durationSeconds, locale),
      status: ep.people.length > 0 ? 'tagged' : 'pending',
      highlightCount: ep.highlights.length,
      lineCount: ep.lines.length,
      charCount,
      hasAudio: audioSegments.length > 0,
      demo: true,
      audioSegments,
      dailySummary: dailySummaries[ep.date],
    };
  });

  return { episodes, dailySummaries };
}
