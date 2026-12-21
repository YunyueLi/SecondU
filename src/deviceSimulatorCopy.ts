import { t } from './i18n';
import type { SimDevice, SimStatus } from './deviceSimulation';

export const deviceName = (device: SimDevice) =>
  device === 'glasses'
    ? t('眼镜', 'Glasses')
    : device === 'desktop'
      ? t('桌面', 'Desktop')
      : t('手机', 'Phone');

export const statusName = (status: SimStatus) =>
  ({
    idle: t('尚未开始', 'Not started'),
    clarifying: t('需要澄清', 'Needs clarification'),
    ready: t('桌面待推进', 'Ready on desktop'),
    review: t('等待确认', 'Needs approval'),
    complete: t('本轮模拟完成', 'Simulation completed'),
    cancelled: t('模拟任务已取消', 'Simulation cancelled'),
  })[status];

export const errorCodes = new Set([
  'noCamera',
  'noAudio',
  'offlineInput',
  'emptyInput',
  'emptyAnswer',
  'desktopOffline',
  'needsClarification',
  'emptyDraft',
  'phoneOffline',
  'nothingToReview',
  'stale',
  'expired',
  'cancelledApproval',
  'resetRequired',
  'cannotUndo',
]);

export function eventText(code: string) {
  const labels: Record<string, string> = {
    capabilityChanged: t(
      '设备能力已调整；能力关闭后不会继续使用。',
      'Device capabilities changed; disabled capabilities are no longer used.',
    ),
    online: t(
      '模拟连接恢复。等待的确认会检查修订与有效期。',
      'Simulated connection restored. Queued approval is checked for revision and expiry.',
    ),
    offline: t(
      '模拟断网。此端的新动作会等待连接。',
      'Simulated offline state. New actions on this device wait for connection.',
    ),
    noCamera: t(
      '没有相机能力，不能看见现场图像。可以改用口述。',
      'No camera capability: this device cannot see the scene. Use dictation instead.',
    ),
    noAudio: t(
      '当前无法进行语音输入或播报，请查看设备能力和连接。',
      'Audio input or narration is unavailable. Check capabilities and connection.',
    ),
    offlineInput: t(
      '眼镜已断线，现场内容尚未进入任务。',
      'Glasses are offline. The scene has not entered the task.',
    ),
    emptyInput: t('请先填写一段模拟口述。', 'Enter a simulated dictation first.'),
    emptyAnswer: t('请先补充要完成的事情。', 'Clarify the intended outcome first.'),
    observationOffer: t(
      '模拟观察提出了记录建议，尚未写入任务来源。',
      'A simulated observation suggested a note. It is not a task source yet.',
    ),
    observationDismissed: t(
      '已忽略这次观察，没有添加来源。',
      'Observation dismissed. No source was added.',
    ),
    captureNeedsReview: t(
      '请先查看现场候选，再决定是否使用。',
      'Review the scene candidate before using it.',
    ),
    captured: t(
      '现场记录已保存，接下来明确这次要做的事。',
      'Field note saved. Clarify what you want to do next.',
    ),
    noise: t(
      '模拟噪音导致内容不确定，必须重新说明意图。',
      'Simulated noise made the input uncertain. Clarification is required.',
    ),
    clarified: t(
      '目标已澄清，可以交给桌面整理。',
      'Goal clarified. The desktop can prepare the draft.',
    ),
    needsClarification: t(
      '目标还未澄清，桌面不能直接推进。',
      'The desktop cannot proceed until the goal is clear.',
    ),
    desktopOffline: t(
      '桌面当前断线，草稿没有生成或修改。',
      'Desktop is offline. No draft was generated or changed.',
    ),
    emptyDraft: t('草稿不能为空。', 'The draft cannot be empty.'),
    prepared: t('草稿已准备好，可以在手机上查看。', 'The draft is ready to review on your phone.'),
    revised: t(
      '桌面已产生新修订，旧手机确认不能批准它。',
      'Desktop created a new revision. Old phone approval cannot approve it.',
    ),
    phoneOffline: t(
      '手机断线，暂时无法获取最新修订。',
      'Phone is offline and cannot load the current revision.',
    ),
    nothingToReview: t(
      '还没有可审阅的草稿，请先在桌面推进。',
      'No draft is ready. Prepare it on the desktop first.',
    ),
    reviewLoaded: t(
      '手机已获取这份确切修订的内容与单次确认。',
      'Phone loaded this exact revision and its one-time approval.',
    ),
    queued: t(
      '确认已在手机端等待；恢复连接后只会校验和处理一次。',
      'Approval is waiting on the phone. Reconnection validates and processes it once.',
    ),
    waitingDesktop: t(
      '手机确认在等待桌面恢复，尚未完成写入。',
      'Phone approval is waiting for the desktop. Nothing has been written.',
    ),
    stale: t(
      '已拒绝过期修订。请获取当前修订后重新确认。',
      'Stale revision rejected. Load the current revision and approve again.',
    ),
    expired: t(
      '本次确认已过有效期。请重新获取并审阅。',
      'This approval expired. Reload and review it again.',
    ),
    saved: t('这份草稿已确认。', 'This draft is approved.'),
    duplicate: t(
      '重复事件已忽略，模拟写入次数没有增加。',
      'Duplicate event ignored. The write count did not increase.',
    ),
    alreadyComplete: t(
      '这份修订已经完成，不会重复写入。',
      'This revision is already complete and will not be written again.',
    ),
    speechStopped: t(
      '只停止播报，任务和草稿仍保留。',
      'Narration stopped. The task and draft remain.',
    ),
    speechStarted: t(
      '正在模拟播报，页面不会播放声音或调用麦克风。',
      'Narration is simulated. No audio plays and no microphone is accessed.',
    ),
    interrupted: t(
      '已打断播报，等待补充意图；任务没有取消。',
      'Narration interrupted. The task is waiting for clarification, not cancelled.',
    ),
    cancelled: t(
      '模拟任务已取消，等待中的确认已清除。',
      'Simulation cancelled and queued approval cleared.',
    ),
    cancelledApproval: t(
      '已取消的任务不能被旧确认恢复。',
      'Old approval cannot resume a cancelled task.',
    ),
    cannotUndo: t(
      '已完成的模拟动作不会通过取消撤销。',
      'Cancelling cannot undo a completed simulated action.',
    ),
    resetRequired: t(
      '这轮模拟已结束。重置后可开始另一轮。',
      'This simulation has ended. Reset to start another.',
    ),
    timeAdvanced: t(
      '模拟时钟前进 10 分钟，可检查确认过期。',
      'Simulation clock advanced 10 minutes to test approval expiry.',
    ),
  };
  return labels[code] || code;
}

export const starterDictation = () =>
  t(
    '周五，社区咖啡馆愿意试用我们的 Agent 工作台。帮我记下这次内测。',
    'The community café can try our Agent workspace on Friday. Help me make a note of the pilot.',
  );

export const starterIntention = () =>
  t('整理一份内测清单，先不联系任何人。', 'Prepare a pilot checklist without contacting anyone.');

export const sceneNote = () =>
  t(
    '虚构现场便签：咖啡馆内测，周五 17:00。店主想试试嘈杂环境，以及中断后能否继续。',
    'Fictional scene note: café pilot, Friday 17:00. The owner wants to try a noisy room and resuming after an interruption.',
  );

export function storyDraft(brief: string, answer: string) {
  return t(
    `咖啡馆内测清单\n\n现场记下\n${brief}\n\n这次要做\n${answer}\n\n准备三件事\n1. 准备一段嘈杂环境下的语音输入。\n2. 测试离开后，能否接着完成同一件事。\n3. 留出十分钟，记录店主的实际反馈。\n\n还需确认\n周五的具体时间、参加人数，以及现场记录许可。`,
    `Café pilot checklist\n\nField note\n${brief}\n\nThe outcome\n${answer}\n\nPrepare three things\n1. Try a voice input in a noisy room.\n2. Test resuming the same task after leaving.\n3. Leave ten minutes for the owner's feedback.\n\nStill to confirm\nFriday's exact time, participant count and recording permission.`,
  );
}

export function sceneTitle(device: SimDevice, status: SimStatus) {
  if (device === 'glasses') return t('采集现场信息', 'Capture field context');
  if (device === 'desktop') return t('在桌面继续处理', 'Continue on desktop');
  return status === 'complete'
    ? t('确认已同步至任务', 'Approval synced to the task')
    : t('在手机审阅最新成果', 'Review the latest result on phone');
}

export function sceneSubtitle(device: SimDevice, status: SimStatus) {
  if (device === 'glasses') {
    return t(
      '在现场说句话、拍张图。回到电脑时，刚才的内容和正在做的事都还在。',
      'Say something or take a photo while you are there. At your computer, pick up with the same information and task.',
    );
  }
  if (device === 'desktop') {
    return t(
      '现场的那句话跟着你回来了。先改成自己认可的清单，再交给手机确认。',
      'The field note is here with you. Edit the checklist until it feels right, then review it on your phone.',
    );
  }
  return status === 'complete'
    ? t(
        '从现场的一句话，到你看过的清单。换了设备，这件事仍然完整。',
        'From a thought in the field to a checklist you reviewed. Different devices, the same task.',
      )
    : t(
        '离开电脑也能审阅。只确认眼前这份内容；桌面改过，手机就要重新看一次。',
        'Review away from your desk. Approval covers this exact draft. If it changes on desktop, review it again.',
      );
}
