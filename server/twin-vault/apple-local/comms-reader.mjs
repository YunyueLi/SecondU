import {
  appleTimeToIso,
  appleTimeToUnix,
  hasTable,
  safeAll,
  safeCount,
  tableColumns,
  unixToIso,
  unixToYmd,
  withReadOnlyDb,
} from './sqlite-ro.mjs';

const OTP_TEXT_RE =
  /(?:验证码|校验码|动态码|动态密码|确认码|安全码|一次性密码|verification code|security code|passcode|one-time|otp\b|2fa\b|\b\d{4,8}\b.*(?:有效|分钟|切勿泄露|expires|do not share))/i;
const SERVICE_HANDLE_RE = /^(?:106\d{4,}|95\d{3,}|100\d{2,}|12\d{3,}|400\d{5,}|800\d{5,}|\d{3,6})$/;

const NOISE_BUNDLE_RE =
  /(?:^com\.tencent\.wetype\b|^com\.sogou\.|^com\.baidu\.input|^com\.apple\.(?:springboard|notificationcenter|spotlight|usernotifications|controlcenter|loginwindow|systemuiserver|siri|intent)|(?:\.|[-_])(?:extension|keyboard|inputmethod|widget|daemon|helper|agent)$)/i;

const KNOWN_APP_NAMES = Object.freeze({
  'com.xingin.discover': '小红书',
  'com.apple.mobilesms': 'Messages',
  'com.taobao.taobao4iphone': '淘宝',
  'com.apple.music': 'Apple Music',
  'com.tencent.xin': 'WeChat',
  'com.tencent.mqq': 'QQ',
  'com.tencent.qq': 'QQ',
  'com.google.gmail': 'Gmail',
  'com.openai.chat': 'ChatGPT',
  'com.apple.incallservice': 'Phone',
  'com.apple.mobilephone': 'Phone',
  'com.apple.telephony': 'Phone',
  'com.apple.facetime': 'FaceTime',
  'com.apple.mobilemail': 'Mail',
  'com.apple.mail': 'Mail',
  'com.ss.iphone.ugc.aweme': '抖音',
  'com.tencent.weread': '微信读书',
  'com.bytedance.ee.lark': '飞书',
  'com.electron.lark': '飞书',
  'com.apple.mobilesafari': 'Safari',
  'com.apple.safari': 'Safari',
  'com.apple.photos': 'Photos',
  'com.apple.mobileslideshow': 'Photos',
  'com.netease.cloudmusic': '网易云音乐',
  'com.spotify.client': 'Spotify',
  'com.apple.notes': 'Notes',
  'com.apple.mobilecal': 'Calendar',
  'com.apple.ical': 'Calendar',
  'com.apple.maps': 'Maps',
  'net.whatsapp.whatsapp': 'WhatsApp',
});

const KNOWN_APP_PREFIXES = [
  [/^(?:tv\.danmaku\.|com\.bilibili\.)/i, 'Bilibili'],
  [/^(?:com|cn)\.soulapp\./i, 'Soul'],
  [/^com\.alipay\./i, '支付宝'],
  [/^com\.mdvinyl\./i, 'MD Vinyl'],
  [/^(?:org\.telegram\.|ph\.telegra\.)/i, 'Telegram'],
  [/^com\.whatsapp\./i, 'WhatsApp'],
  [/^com\.zhihu\./i, '知乎'],
  [/^com\.sina\.weibo/i, '微博'],
  [/^com\.dianping\./i, '大众点评'],
  [/^com\.meituan\./i, '美团'],
  [/^com\.jingdong\.|^com\.360buy\./i, '京东'],
];

export function isNoiseAppBundle(bundle) {
  const s = String(bundle || '').trim();
  if (!s || s === 'unknown') return true;
  return NOISE_BUNDLE_RE.test(s);
}

export function resolveAppDisplayName(bundle, appNameLookup = null) {
  const raw = String(bundle || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (appNameLookup && appNameLookup.has(lower)) {
    return appNameLookup.get(lower);
  }
  if (KNOWN_APP_NAMES[lower]) return KNOWN_APP_NAMES[lower];
  for (const [pattern, label] of KNOWN_APP_PREFIXES) {
    if (pattern.test(raw)) return label;
  }
  // If it still looks like a reverse-DNS bundle id, extract a readable trailing name
  if (/^[a-z]{2,6}\.[a-z0-9_-]+\.[a-z0-9._-]+$/i.test(raw)) {
    const parts = raw.split('.').filter(Boolean);
    const candidate = parts[parts.length - 1]
      .replace(/(?:4iphone|iphone|ipad|ios|mac|app|client)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    const chosen = candidate || parts[parts.length - 2] || parts[parts.length - 1];
    return chosen.charAt(0).toUpperCase() + chosen.slice(1);
  }
  return raw;
}

export function isOtpOrServiceMessage(text, handleId = '') {
  const cleanHandle = String(handleId || '').replace(/[\s+-]/g, '');
  if (SERVICE_HANDLE_RE.test(cleanHandle)) return true;
  if (/noreply|no-reply|verify|notification|alert|service/i.test(String(handleId || ''))) {
    return true;
  }
  const body = String(text || '').trim();
  if (!body) return false;
  if (OTP_TEXT_RE.test(body)) return true;
  if (/【[^】]{2,18}】.*(?:退订|回T|账单|余额|验证码|快递|取件码|订单)/.test(body)) return true;
  return false;
}

function classifyPeakPeriod(hour) {
  if (hour === undefined || hour === null) return undefined;
  if (hour >= 6 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'late_night';
}

function computeRhythmStats(events, referenceNowUnix) {
  if (!events || events.length === 0) return null;
  const nowUnix = referenceNowUnix || Math.floor(Date.now() / 1000);
  const cutoff90 = nowUnix - 90 * 86400;
  const cutoff180 = nowUnix - 180 * 86400;

  let outgoing = 0;
  let incoming = 0;
  let recent90 = 0;
  let prior90 = 0;
  let callCount = 0;
  let callSeconds = 0;
  let weekendCount = 0;
  let firstUnix = Infinity;
  let lastUnix = 0;
  const hourBuckets = new Array(24).fill(0);
  const platformMap = new Map();

  for (const ev of events) {
    const ts = ev.unix;
    if (!Number.isFinite(ts)) continue;
    if (ts < firstUnix) firstUnix = ts;
    if (ts > lastUnix) lastUnix = ts;
    if (ts >= cutoff90) recent90 += 1;
    else if (ts >= cutoff180) prior90 += 1;

    if (ev.direction === 'outgoing') outgoing += 1;
    else if (ev.direction === 'incoming') incoming += 1;

    if (ev.isCall) {
      callCount += 1;
      callSeconds += Number(ev.durationSeconds || 0);
    }

    const d = new Date(ts * 1000);
    hourBuckets[d.getHours()] += 1;
    const dow = d.getDay();
    if (dow === 0 || dow === 6) weekendCount += 1;

    const plat = ev.platform || 'unknown';
    const slot = platformMap.get(plat) || { platform: plat, count: 0, bundles: new Set() };
    slot.count += 1;
    if (ev.bundle) slot.bundles.add(ev.bundle);
    platformMap.set(plat, slot);
  }

  const total = events.length;
  const daysSilent =
    lastUnix > 0 ? Math.max(0, Math.floor((nowUnix - lastUnix) / 86400)) : undefined;
  let trend = 'steady';
  let trendDelta = 0;
  if (daysSilent !== undefined && daysSilent > 180 && recent90 === 0) {
    trend = 'dormant';
    trendDelta = -1;
  } else if (recent90 === 0 && prior90 > 0) {
    trend = 'cooling';
    trendDelta = -1;
  } else if (prior90 === 0 && recent90 > 0) {
    trend = 'warming';
    trendDelta = 1;
  } else if (prior90 > 0) {
    trendDelta = Math.round(((recent90 - prior90) / prior90) * 100) / 100;
    if (trendDelta >= 0.25) trend = 'warming';
    else if (trendDelta <= -0.25) trend = 'cooling';
    else trend = 'steady';
  }

  let peakHour;
  let peakVal = 0;
  for (let h = 0; h < 24; h += 1) {
    if (hourBuckets[h] > peakVal) {
      peakVal = hourBuckets[h];
      peakHour = h;
    }
  }

  const directedTotal = outgoing + incoming;
  const activeRatio = directedTotal > 0 ? Math.round((outgoing / directedTotal) * 100) / 100 : 0.5;

  return {
    trend,
    trendDelta,
    totalInteractions: total,
    recent90dCount: recent90,
    prior90dCount: prior90,
    activeRatio,
    outgoingCount: outgoing,
    incomingCount: incoming,
    callCount,
    callMinutes: Math.round((callSeconds / 60) * 10) / 10,
    peakHour,
    peakPeriod: classifyPeakPeriod(peakHour),
    weekendShare: total > 0 ? Math.round((weekendCount / total) * 100) / 100 : 0,
    platforms: [...platformMap.values()]
      .sort((a, b) => b.count - a.count)
      .map(p => ({
        platform: p.platform,
        count: p.count,
        bundles: [...p.bundles].slice(0, 6),
      })),
    daysSilent,
    firstAt: firstUnix < Infinity ? unixToIso(firstUnix) : undefined,
    lastAt: lastUnix > 0 ? unixToIso(lastUnix) : undefined,
  };
}

/**
 * Empirically determines (incoming, outgoing) enum codes from Siri Remembers
 * via the `sender` parameter test, never hardcoding undocumented Apple enums.
 */
function detectSiriDirections(db, ledger) {
  const rows = safeAll(
    db,
    `SELECT i.direction AS value, COUNT(*) AS n,
            SUM(EXISTS(SELECT 1 FROM interactionEntities ie
                       WHERE ie.interactionRowid = i.rowid AND ie.parameter = 'sender')) AS with_sender,
            SUM(EXISTS(SELECT 1 FROM interactionEntities ie
                       WHERE ie.interactionRowid = i.rowid
                         AND ie.parameter IN ('recipients','contacts','recipientHandles','contactHandles'))) AS with_recipient
     FROM interactions i
     GROUP BY 1`,
    [],
    { ledger, storeLabel: 'graph/siri/remembers/view.db' },
  );
  const carriers = rows.filter(r => Number(r.with_sender || 0) > 0);
  const incoming =
    carriers.length > 0
      ? carriers.sort((a, b) => Number(b.with_sender) - Number(a.with_sender))[0].value
      : null;
  const others = rows.filter(r => r.value !== incoming && Number(r.with_recipient || 0) > 0);
  const outgoing =
    others.length > 0
      ? others.sort((a, b) => Number(b.with_recipient) - Number(a.with_recipient))[0].value
      : null;
  return { incoming, outgoing };
}

/**
 * Reads cross-device Siri Remembers interactions, non-OTP Messages summaries,
 * and CallHistory metadata strictly read-only.
 */
export function readAppleComms(paths, ledger = null, { appNameLookup = null } = {}) {
  const eventsByCounterparty = new Map(); // normalized key (name or handle) -> { displayName, handles: Set, events: [] }
  const dailyMobileRhythm = new Map(); // YYYY-MM-DD -> { interactions, outgoing, incoming, apps: Map }
  const appCounts = new Map();
  const messageThreads = new Map(); // key -> { id, person, handle, isGroup, messages: [], count, lastAt, lastSnippet }
  const phonesHarvest = new Set();
  const handlesHarvest = new Set();

  let siriTotal = 0;
  let messagesTotal = 0;
  let messagesFilteredOtp = 0;
  let callsTotal = 0;
  let globalLatestUnix = 0;

  const ensureCounterparty = (key, displayName) => {
    const norm = String(key || '')
      .trim()
      .toLowerCase();
    if (!norm) return null;
    let slot = eventsByCounterparty.get(norm);
    if (!slot) {
      slot = {
        key: norm,
        displayName: String(displayName || key).trim(),
        handles: new Set(),
        events: [],
        messageCount: 0,
        callCount: 0,
      };
      eventsByCounterparty.set(norm, slot);
    }
    return slot;
  };

  // 1. Siri Remembers (cross-device interactions, direction, rhythm, mobile vs Mac)
  withReadOnlyDb(
    paths.siriRemembersDb,
    db => {
      if (!hasTable(db, 'interactions')) return;
      siriTotal = safeCount(db, 'interactions');
      const cols = tableColumns(db, 'interactions');
      const hasRemote = cols.has('remoteDeviceId');
      const { incoming, outgoing } = detectSiriDirections(db, ledger);

      // Daily rhythm & app stats
      const rhythmRows = safeAll(
        db,
        `SELECT startDate, direction, bundleId, domain, durationSeconds
                ${hasRemote ? ', remoteDeviceId' : ''}
         FROM interactions
         WHERE startDate IS NOT NULL
         ORDER BY startDate DESC
         LIMIT 25000`,
        [],
        { ledger, storeLabel: 'graph/siri/remembers/view.db' },
      );

      for (const r of rhythmRows) {
        const unix = appleTimeToUnix(r.startDate);
        if (!unix) continue;
        if (unix > globalLatestUnix) globalLatestUnix = unix;
        const rawBundle = String(r.bundleId || '').trim();
        const appLabel = isNoiseAppBundle(rawBundle)
          ? ''
          : resolveAppDisplayName(rawBundle, appNameLookup);
        if (appLabel) {
          appCounts.set(appLabel, (appCounts.get(appLabel) || 0) + 1);
        }
        const day = unixToYmd(unix);
        if (day) {
          let d = dailyMobileRhythm.get(day);
          if (!d) {
            d = { interactions: 0, outgoing: 0, incoming: 0, apps: new Map() };
            dailyMobileRhythm.set(day, d);
          }
          d.interactions += 1;
          if (incoming !== null && r.direction === incoming) d.incoming += 1;
          else if (outgoing !== null && r.direction === outgoing) d.outgoing += 1;
          if (appLabel) d.apps.set(appLabel, (d.apps.get(appLabel) || 0) + 1);
        }
      }

      // Per-person interaction rows
      if (hasTable(db, 'entities') && hasTable(db, 'interactionEntities')) {
        const personRows = safeAll(
          db,
          `SELECT json_extract(e.fields, '$.name') AS name,
                  e.type AS etype,
                  i.startDate, i.direction, i.bundleId, i.domain, i.durationSeconds
                  ${hasRemote ? ', i.remoteDeviceId' : ''}
           FROM interactionEntities ie
           JOIN entities e ON e.rowid = ie.entityRowid
           JOIN interactions i ON i.rowid = ie.interactionRowid
           WHERE e.type IN ('Person', 'PersonHandle')
             AND json_extract(e.fields, '$.name') IS NOT NULL
             AND i.startDate IS NOT NULL
           ORDER BY i.startDate DESC
           LIMIT 30000`,
          [],
          { ledger, storeLabel: 'graph/siri/remembers/view.db' },
        );

        for (const r of personRows) {
          const name = String(r.name || '').trim();
          const unix = appleTimeToUnix(r.startDate);
          if (!name || !unix) continue;
          if (r.etype === 'PersonHandle') {
            phonesHarvest.add(name);
            handlesHarvest.add(name);
          }
          const slot = ensureCounterparty(name, name);
          if (!slot) continue;
          if (r.etype === 'PersonHandle') slot.handles.add(name);
          const dir =
            incoming !== null && r.direction === incoming
              ? 'incoming'
              : outgoing !== null && r.direction === outgoing
                ? 'outgoing'
                : 'unknown';
          const isMobile =
            hasRemote && r.remoteDeviceId && String(r.remoteDeviceId).trim() !== ''
              ? true
              : /mobile|whatsapp|weixin|telegram|iphone|ios/i.test(String(r.bundleId || ''));
          const isCall = String(r.domain || '') === 'Calls';
          const rawBundle = String(r.bundleId || '');
          const appLabel = isNoiseAppBundle(rawBundle)
            ? ''
            : resolveAppDisplayName(rawBundle, appNameLookup);
          slot.events.push({
            unix,
            direction: dir,
            isCall,
            durationSeconds: Number(r.durationSeconds || 0),
            platform: isMobile ? 'mobile' : 'mac',
            bundle: appLabel,
          });
          if (isCall) slot.callCount += 1;
          else slot.messageCount += 1;
        }
      }
    },
    { ledger, storeLabel: 'graph/siri/remembers/view.db' },
  );

  // 2. Messages (chat.db) — strictly non-OTP filtered metadata & thread preview
  withReadOnlyDb(
    paths.messagesDb,
    db => {
      if (!hasTable(db, 'message') || !hasTable(db, 'chat')) return;
      messagesTotal = safeCount(db, 'message');
      const hasHandle = hasTable(db, 'handle');
      const hasJoin = hasTable(db, 'chat_message_join');

      const rows =
        hasJoin && hasHandle
          ? safeAll(
              db,
              `SELECT m.ROWID AS mid, m.text, m.is_from_me, CAST(m.date AS REAL) AS date,
                    h.id AS handle_id,
                    c.ROWID AS chat_id, c.chat_identifier, c.display_name, c.style
             FROM message m
             LEFT JOIN handle h ON h.ROWID = m.handle_id
             LEFT JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
             LEFT JOIN chat c ON c.ROWID = cmj.chat_id
             WHERE m.date IS NOT NULL
             ORDER BY m.date DESC
             LIMIT 15000`,
              [],
              { ledger, storeLabel: 'sources/chat.db' },
            )
          : safeAll(
              db,
              `SELECT m.ROWID AS mid, m.text, m.is_from_me, CAST(m.date AS REAL) AS date,
                    '' AS handle_id, 0 AS chat_id, '' AS chat_identifier, '' AS display_name, 45 AS style
             FROM message m
             WHERE m.date IS NOT NULL
             ORDER BY m.date DESC
             LIMIT 5000`,
              [],
              { ledger, storeLabel: 'sources/chat.db' },
            );

      for (const r of rows) {
        const handle = String(r.handle_id || r.chat_identifier || '').trim();
        const text = String(r.text || '').trim();
        if (isOtpOrServiceMessage(text, handle)) {
          messagesFilteredOtp += 1;
          continue;
        }
        const unix = appleTimeToUnix(r.date);
        if (!unix) continue;
        if (unix > globalLatestUnix) globalLatestUnix = unix;
        if (handle) {
          phonesHarvest.add(handle);
          handlesHarvest.add(handle);
        }

        const isGroup = Number(r.style) === 43 || Boolean(r.display_name);
        const threadKey = r.chat_id ? `imsg-chat-${r.chat_id}` : `imsg-${handle || 'unknown'}`;
        const label = String(r.display_name || handle || 'Messages Thread').trim();

        let thread = messageThreads.get(threadKey);
        if (!thread) {
          thread = {
            id: threadKey,
            person: label,
            handle,
            isGroup,
            directCount: 0,
            groupCount: 0,
            messages: [],
            lastUnix: 0,
            lastSnippet: '',
          };
          messageThreads.set(threadKey, thread);
        }

        if (isGroup) thread.groupCount += 1;
        else thread.directCount += 1;

        if (unix > thread.lastUnix) {
          thread.lastUnix = unix;
          if (text) thread.lastSnippet = text.slice(0, 120);
        }

        if (thread.messages.length < 100 && text) {
          thread.messages.push({
            id: `imsg-${r.mid}`,
            timestamp: unixToIso(unix) || '',
            sender: r.is_from_me ? 'Self' : label,
            isSelf: Boolean(r.is_from_me),
            scope: isGroup ? (r.is_from_me ? 'group_authored' : 'group_context') : 'direct',
            ...(isGroup ? { roomName: label } : {}),
            text: text.slice(0, 500),
            kind: 'imessage',
          });
        }

        if (handle && !isGroup) {
          const slot = ensureCounterparty(handle, label);
          if (slot) {
            slot.handles.add(handle);
            slot.messageCount += 1;
            slot.events.push({
              unix,
              direction: r.is_from_me ? 'outgoing' : 'incoming',
              isCall: false,
              durationSeconds: 0,
              platform: 'mac',
              bundle: 'Messages',
            });
          }
        }
      }
    },
    { ledger, storeLabel: 'sources/chat.db' },
  );

  // 3. CallHistory.storedata
  withReadOnlyDb(
    paths.callHistoryDb,
    db => {
      if (!hasTable(db, 'ZCALLRECORD')) return;
      callsTotal = safeCount(db, 'ZCALLRECORD');
      const rows = safeAll(
        db,
        `SELECT Z_PK, ZADDRESS, ZNAME, ZDATE, ZDURATION, ZORIGINATED, ZANSWERED, ZSERVICE_PROVIDER
         FROM ZCALLRECORD
         WHERE ZDATE IS NOT NULL
         ORDER BY ZDATE DESC
         LIMIT 10000`,
        [],
        { ledger, storeLabel: 'sources/CallHistory.storedata' },
      );

      for (const r of rows) {
        const addr = String(r.ZADDRESS || '').trim();
        const name = String(r.ZNAME || addr || '').trim();
        if (!name || SERVICE_HANDLE_RE.test(addr.replace(/[\s+-]/g, ''))) continue;
        const unix = appleTimeToUnix(r.ZDATE);
        if (!unix) continue;
        if (unix > globalLatestUnix) globalLatestUnix = unix;
        if (addr) phonesHarvest.add(addr);

        const slot = ensureCounterparty(addr || name, name);
        if (!slot) continue;
        if (addr) slot.handles.add(addr);
        slot.callCount += 1;
        slot.events.push({
          unix,
          direction: r.ZORIGINATED ? 'outgoing' : 'incoming',
          isCall: true,
          durationSeconds: Number(r.ZDURATION || 0),
          platform: 'mobile',
          bundle: resolveAppDisplayName(
            String(r.ZSERVICE_PROVIDER || 'com.apple.Telephony'),
            appNameLookup,
          ),
        });
      }
    },
    { ledger, storeLabel: 'sources/CallHistory.storedata' },
  );

  // Finalize per-counterparty rhythm
  const referenceNow = globalLatestUnix || Math.floor(Date.now() / 1000);
  const rhythmByCounterparty = new Map();
  let totalOutgoing = 0;
  let totalIncoming = 0;
  let totalMobile = 0;
  let totalAll = 0;
  const globalHours = new Array(24).fill(0);

  for (const [key, slot] of eventsByCounterparty.entries()) {
    const rhythm = computeRhythmStats(slot.events, referenceNow);
    if (!rhythm) continue;
    rhythmByCounterparty.set(key, {
      displayName: slot.displayName,
      handles: [...slot.handles],
      messageCount: slot.messageCount,
      callCount: slot.callCount,
      rhythm,
    });
    totalOutgoing += rhythm.outgoingCount;
    totalIncoming += rhythm.incomingCount;
    totalAll += rhythm.totalInteractions;
    for (const p of rhythm.platforms || []) {
      if (p.platform === 'mobile') totalMobile += p.count;
    }
    if (rhythm.peakHour !== undefined) globalHours[rhythm.peakHour] += rhythm.totalInteractions;
  }

  let globalPeakHour;
  let maxHourWeight = 0;
  for (let h = 0; h < 24; h += 1) {
    if (globalHours[h] > maxHourWeight) {
      maxHourWeight = globalHours[h];
      globalPeakHour = h;
    }
  }

  const topApps = [...appCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([bundle, count]) => ({ bundle, count }));

  const dailySummaryMap = new Map();
  for (const [day, d] of dailyMobileRhythm.entries()) {
    const dirTot = d.outgoing + d.incoming;
    dailySummaryMap.set(day, {
      interactions: d.interactions,
      activeRatio: dirTot > 0 ? Math.round((d.outgoing / dirTot) * 100) / 100 : 0.5,
      topApps: [...d.apps.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([b]) => b),
    });
  }

  return {
    rhythmByCounterparty,
    messageThreads: [...messageThreads.values()].sort((a, b) => b.lastUnix - a.lastUnix),
    dailyMobileRhythm: dailySummaryMap,
    overview: {
      totalInteractions: totalAll || siriTotal,
      activeRatio:
        totalOutgoing + totalIncoming > 0
          ? Math.round((totalOutgoing / (totalOutgoing + totalIncoming)) * 100) / 100
          : 0.5,
      peakHour: globalPeakHour,
      mobileShare: totalAll > 0 ? Math.round((totalMobile / totalAll) * 100) / 100 : undefined,
      topApps,
    },
    counts: {
      siriInteractions: siriTotal,
      messagesTotal,
      messagesFilteredOtp,
      callsTotal,
    },
    harvest: {
      phones: [...phonesHarvest],
      handles: [...handlesHarvest],
    },
  };
}
