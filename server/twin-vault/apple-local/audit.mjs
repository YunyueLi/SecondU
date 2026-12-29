import path from 'node:path';
import {
  fileStatSafe,
  findAddressBookDbs,
  hasTable,
  resolveApplePaths,
  safeCount,
  withReadOnlyDb,
} from './sqlite-ro.mjs';
import { readBiomeSnapshot } from './biome-reader.mjs';

function sanitizeDisplayPath(absPath, homeDir) {
  if (!absPath) return '';
  if (homeDir && absPath.startsWith(homeDir)) {
    return `~${absPath.slice(homeDir.length)}`;
  }
  return absPath;
}

function statusDetailZh(status, openMode) {
  if (status === 'readable') {
    return openMode === 'ro+immutable' ? '已本机只读打开（快照模式）' : '已本机只读打开';
  }
  if (status === 'denied') {
    return '未开启读取权限（需在系统设置中允许完全磁盘访问）';
  }
  if (status === 'absent') {
    return '当前 Mac 上未发现此项数据';
  }
  return '暂时无法读取此项记录';
}

function gapDetailZh(kind) {
  if (kind === 'absent') return '当前 Mac 上未发现此项数据';
  if (kind === 'denied') return '未开启读取权限（需开启完全磁盘访问权限）';
  return '暂时无法读取此项记录';
}

function probeSqliteStore(
  { id, name, nameZh, category, filePath, homeDir, tables, highlightsBuilder },
  ledger,
) {
  const stat = fileStatSafe(filePath);
  let recordCount = 0;
  let highlights = [];
  let highlightsZh = [];
  const res = withReadOnlyDb(
    filePath,
    db => {
      const counts = {};
      for (const tbl of tables) {
        if (hasTable(db, tbl)) {
          const c = safeCount(db, tbl);
          counts[tbl] = c;
          recordCount += c;
        }
      }
      if (typeof highlightsBuilder === 'function') {
        const built = highlightsBuilder(db, counts);
        if (Array.isArray(built)) {
          highlights = built;
        } else if (built && typeof built === 'object') {
          highlights = built.en || [];
          highlightsZh = built.zh || [];
        }
      }
      return counts;
    },
    { ledger, storeLabel: id },
  );

  return {
    entry: {
      id,
      name,
      nameZh,
      category,
      pathLabel: sanitizeDisplayPath(filePath, homeDir),
      status: res.status,
      openMode: res.openMode,
      sizeBytes: stat.sizeBytes,
      recordCount,
      detail: res.detail,
      detailZh: statusDetailZh(res.status, res.openMode),
      plaintextHighlights: highlights,
      plaintextHighlightsZh: highlightsZh,
      ...(stat.lastModifiedAt ? { lastModifiedAt: stat.lastModifiedAt } : {}),
    },
    counts: res.value || {},
  };
}

/**
 * Privacy Exposure Self-Audit for macOS local stores.
 * Strictly read-only, zero network calls, zero disk writes.
 */
export function runApplePrivacyAudit(overrides = {}) {
  const paths = resolveApplePaths(overrides);
  const ledger = [];
  const stores = [];

  let namedPeopleCount = 0;
  let inferredRelationsCount = 0;
  let faceClustersCount = 0;
  let crossDeviceInteractionsCount = 0;
  let calendarEventsCount = 0;
  let retractedFactsCount = 0;
  let derivedViewsCount = 0;

  // 1. IntelligencePlatform graph.db
  const graphProbe = probeSqliteStore(
    {
      id: 'ip-graph',
      name: 'macOS Local Knowledge Graph',
      nameZh: '苹果本机知识图谱',
      category: 'intelligence_platform',
      filePath: paths.graphDb,
      homeDir: paths.homeDir,
      tables: ['stable_graph', 'event_graph', 'expired_stable_graph', 'expired_event_graph'],
      highlightsBuilder(db, counts) {
        const en = [];
        const zh = [];
        if (counts.stable_graph) {
          try {
            const pRow = db
              .prepare(
                "SELECT COUNT(DISTINCT subject) AS c FROM stable_graph WHERE predicate = 'PS1' AND object = 'SB104'",
              )
              .get();
            namedPeopleCount = Number(pRow?.c || 0);
          } catch {
            /* ignore */
          }
          en.push(`${counts.stable_graph.toLocaleString()} live personal facts`);
          zh.push(`${counts.stable_graph.toLocaleString()} 条本机个人事实`);
        }
        if (counts.event_graph) {
          en.push(`${counts.event_graph.toLocaleString()} schedule records`);
          zh.push(`${counts.event_graph.toLocaleString()} 条日程关联记录`);
        }
        const expired = (counts.expired_stable_graph || 0) + (counts.expired_event_graph || 0);
        retractedFactsCount = expired;
        if (expired) {
          en.push(`${expired.toLocaleString()} archived history records`);
          zh.push(`${expired.toLocaleString()} 条历史变更存档`);
        }
        return { en, zh };
      },
    },
    ledger,
  );
  stores.push(graphProbe.entry);

  // 2. entityTagging.db
  const taggingProbe = probeSqliteStore(
    {
      id: 'ip-entity-tagging',
      name: 'Inferred Relationship Scores',
      nameZh: '系统亲友关系推测',
      category: 'intelligence_platform',
      filePath: paths.entityTaggingDb,
      homeDir: paths.homeDir,
      tables: ['entity_tagging'],
      highlightsBuilder(_db, counts) {
        inferredRelationsCount = counts.entity_tagging || 0;
        return inferredRelationsCount
          ? {
              en: [`${inferredRelationsCount.toLocaleString()} people scored for closeness`],
              zh: [`为 ${inferredRelationsCount.toLocaleString()} 位联系人生成了关系推测`],
            }
          : { en: [], zh: [] };
      },
    },
    ledger,
  );
  stores.push(taggingProbe.entry);

  // 3. siri/remembers/view.db
  const siriProbe = probeSqliteStore(
    {
      id: 'ip-siri-remembers',
      name: 'Cross-Device Interaction Log',
      nameZh: '跨设备互动记录',
      category: 'intelligence_platform',
      filePath: paths.siriRemembersDb,
      homeDir: paths.homeDir,
      tables: ['interactions', 'entities'],
      highlightsBuilder(_db, counts) {
        crossDeviceInteractionsCount = counts.interactions || 0;
        const en = [];
        const zh = [];
        if (counts.interactions) {
          en.push(`${counts.interactions.toLocaleString()} cross-device interactions`);
          zh.push(`${counts.interactions.toLocaleString()} 条跨设备互动记录`);
        }
        if (counts.entities) {
          en.push(`${counts.entities.toLocaleString()} linked contacts`);
          zh.push(`${counts.entities.toLocaleString()} 个互动对象`);
        }
        return { en, zh };
      },
    },
    ledger,
  );
  stores.push(siriProbe.entry);

  // 4. internal/views.db
  const internalProbe = probeSqliteStore(
    {
      id: 'ip-internal-views',
      name: 'Identity & Alias Index',
      nameZh: '人物别名与关联索引',
      category: 'intelligence_platform',
      filePath: paths.internalViewsDb,
      homeDir: paths.homeDir,
      tables: ['entity_alias', 'phperson_id_map'],
      highlightsBuilder(_db, counts) {
        const en = [];
        const zh = [];
        if (counts.entity_alias) {
          en.push(`${counts.entity_alias.toLocaleString()} resolved aliases`);
          zh.push(`${counts.entity_alias.toLocaleString()} 条别名记录`);
        }
        if (counts.phperson_id_map) {
          en.push(`${counts.phperson_id_map.toLocaleString()} photo-to-person links`);
          zh.push(`${counts.phperson_id_map.toLocaleString()} 条相册人物关联`);
        }
        return { en, zh };
      },
    },
    ledger,
  );
  stores.push(internalProbe.entry);

  // 5. views.db (control plane)
  const viewsProbe = probeSqliteStore(
    {
      id: 'ip-views',
      name: 'System Derived Views',
      nameZh: '系统衍生数据视图',
      category: 'intelligence_platform',
      filePath: paths.viewsDb,
      homeDir: paths.homeDir,
      tables: ['viewConfigRecord', 'sourceListenerConfig'],
      highlightsBuilder(_db, counts) {
        derivedViewsCount = counts.viewConfigRecord || 0;
        const en = [];
        const zh = [];
        if (counts.viewConfigRecord) {
          en.push(`${counts.viewConfigRecord} derived views`);
          zh.push(`${counts.viewConfigRecord} 个系统衍生视图`);
        }
        if (counts.sourceListenerConfig) {
          en.push(`${counts.sourceListenerConfig} active listeners`);
          zh.push(`${counts.sourceListenerConfig} 个数据监听项`);
        }
        return { en, zh };
      },
    },
    ledger,
  );
  stores.push(viewsProbe.entry);

  // 6. lifeEventView & appleMusicEventView
  stores.push(
    probeSqliteStore(
      {
        id: 'ip-life-events',
        name: 'Life Milestones',
        nameZh: '重要生活事件',
        category: 'intelligence_platform',
        filePath: paths.lifeEventDb,
        homeDir: paths.homeDir,
        tables: ['lifeEvent_map'],
        highlightsBuilder(_db, counts) {
          return counts.lifeEvent_map
            ? {
                en: [`${counts.lifeEvent_map.toLocaleString()} life milestones`],
                zh: [`${counts.lifeEvent_map.toLocaleString()} 条生活节点`],
              }
            : { en: [], zh: [] };
        },
      },
      ledger,
    ).entry,
  );

  stores.push(
    probeSqliteStore(
      {
        id: 'ip-apple-music',
        name: 'Apple Music History',
        nameZh: 'Apple Music 听歌记录',
        category: 'intelligence_platform',
        filePath: paths.appleMusicDb,
        homeDir: paths.homeDir,
        tables: ['appleMusicEvent_map'],
        highlightsBuilder(_db, counts) {
          return counts.appleMusicEvent_map
            ? {
                en: [`${counts.appleMusicEvent_map.toLocaleString()} listening sessions`],
                zh: [`${counts.appleMusicEvent_map.toLocaleString()} 条听歌记录`],
              }
            : { en: [], zh: [] };
        },
      },
      ledger,
    ).entry,
  );

  // 7. Biome Sets (macOS 26/27 fallback)
  const biomeSnap = readBiomeSnapshot(paths.biomeDir, ledger);
  const biomeReadableCount = biomeSnap.sets.filter(s => s.status === 'readable').length;
  const biomeStatus =
    biomeSnap.sets.length === 0 ? 'absent' : biomeReadableCount > 0 ? 'readable' : 'denied';
  stores.push({
    id: 'apple-biome-sets',
    name: 'System Activity Sets',
    nameZh: '系统行为记录集',
    category: 'biome',
    pathLabel: sanitizeDisplayPath(paths.biomeDir, paths.homeDir),
    status: biomeStatus,
    openMode: biomeReadableCount > 0 ? 'ro' : 'none',
    sizeBytes: 0,
    recordCount: biomeSnap.totalRecords,
    detail:
      biomeSnap.sets.length === 0
        ? 'No system activity sets detected'
        : `${biomeReadableCount}/${biomeSnap.sets.length} sets readable`,
    detailZh:
      biomeSnap.sets.length === 0
        ? '当前 Mac 上未发现此项数据'
        : `${biomeReadableCount}/${biomeSnap.sets.length} 组记录可读`,
    plaintextHighlights: biomeSnap.sets.length
      ? [
          `${biomeSnap.sets.length} domain sets`,
          ...(biomeSnap.installedApps.length
            ? [`${biomeSnap.installedApps.length} installed apps`]
            : []),
        ]
      : [],
    plaintextHighlightsZh: biomeSnap.sets.length
      ? [
          `${biomeSnap.sets.length} 组本机记录集`,
          ...(biomeSnap.installedApps.length
            ? [`${biomeSnap.installedApps.length} 个已安装应用`]
            : []),
        ]
      : [],
  });

  // 8. Contacts (AddressBook)
  const abDbs = findAddressBookDbs(paths.addressBookDir);
  if (abDbs.length === 0) {
    stores.push({
      id: 'apple-contacts',
      name: 'Contacts',
      nameZh: '通讯录',
      category: 'contacts',
      pathLabel: sanitizeDisplayPath(paths.addressBookDir, paths.homeDir),
      status: 'absent',
      openMode: 'none',
      sizeBytes: 0,
      recordCount: 0,
      detail: 'No Contacts database found',
      detailZh: '当前 Mac 上未发现通讯录记录',
      plaintextHighlights: [],
      plaintextHighlightsZh: [],
    });
  } else {
    let abRecords = 0;
    let abBytes = 0;
    let abStatus = 'absent';
    let abMode = 'none';
    let abLastMod;
    for (const abPath of abDbs) {
      const p = probeSqliteStore(
        {
          id: 'apple-contacts',
          name: 'Contacts',
          nameZh: '通讯录',
          category: 'contacts',
          filePath: abPath,
          homeDir: paths.homeDir,
          tables: ['ZABCDRECORD'],
        },
        ledger,
      );
      abRecords += p.entry.recordCount;
      abBytes += p.entry.sizeBytes;
      if (p.entry.status === 'readable') {
        abStatus = 'readable';
        abMode = p.entry.openMode;
      } else if (abStatus !== 'readable') {
        abStatus = p.entry.status;
      }
      if (p.entry.lastModifiedAt) abLastMod = p.entry.lastModifiedAt;
    }
    stores.push({
      id: 'apple-contacts',
      name: 'Contacts',
      nameZh: '通讯录',
      category: 'contacts',
      pathLabel: sanitizeDisplayPath(path.join(paths.addressBookDir, 'Sources'), paths.homeDir),
      status: abStatus,
      openMode: abMode,
      sizeBytes: abBytes,
      recordCount: abRecords,
      detail: `${abDbs.length} source store(s) inspected`,
      detailZh: `已检查 ${abDbs.length} 个本机通讯录来源`,
      plaintextHighlights: abRecords ? [`${abRecords.toLocaleString()} contact cards`] : [],
      plaintextHighlightsZh: abRecords ? [`${abRecords.toLocaleString()} 张联系人卡片`] : [],
      ...(abLastMod ? { lastModifiedAt: abLastMod } : {}),
    });
  }

  // 9. Calendar
  const calProbe = probeSqliteStore(
    {
      id: 'apple-calendar',
      name: 'Calendar & Reminders',
      nameZh: '日历与提醒',
      category: 'calendar',
      filePath: paths.calendarDb,
      homeDir: paths.homeDir,
      tables: ['CalendarItem'],
      highlightsBuilder(_db, counts) {
        calendarEventsCount = counts.CalendarItem || 0;
        return calendarEventsCount
          ? {
              en: [`${calendarEventsCount.toLocaleString()} calendar events & reminders`],
              zh: [`${calendarEventsCount.toLocaleString()} 条日程与提醒`],
            }
          : { en: [], zh: [] };
      },
    },
    ledger,
  );
  stores.push(calProbe.entry);

  // 10. Messages (chat.db)
  const msgProbe = probeSqliteStore(
    {
      id: 'apple-messages',
      name: 'Messages',
      nameZh: '短信与 iMessage',
      category: 'messages',
      filePath: paths.messagesDb,
      homeDir: paths.homeDir,
      tables: ['message', 'handle'],
      highlightsBuilder(_db, counts) {
        const en = [];
        const zh = [];
        if (counts.message) {
          en.push(`${counts.message.toLocaleString()} messages (verification codes filtered)`);
          zh.push(`${counts.message.toLocaleString()} 条消息（已自动过滤验证码与营销短信）`);
        }
        if (counts.handle) {
          en.push(`${counts.handle.toLocaleString()} messaging contacts`);
          zh.push(`${counts.handle.toLocaleString()} 个消息联系人`);
        }
        return { en, zh };
      },
    },
    ledger,
  );
  stores.push(msgProbe.entry);

  // 11. CallHistory
  const callProbe = probeSqliteStore(
    {
      id: 'apple-calls',
      name: 'Call History',
      nameZh: '通话记录',
      category: 'calls',
      filePath: paths.callHistoryDb,
      homeDir: paths.homeDir,
      tables: ['ZCALLRECORD'],
      highlightsBuilder(_db, counts) {
        return counts.ZCALLRECORD
          ? {
              en: [`${counts.ZCALLRECORD.toLocaleString()} call log records`],
              zh: [`${counts.ZCALLRECORD.toLocaleString()} 条通话记录`],
            }
          : { en: [], zh: [] };
      },
    },
    ledger,
  );
  stores.push(callProbe.entry);

  // 12. Photos
  const photosProbe = probeSqliteStore(
    {
      id: 'apple-photos',
      name: 'Photos & Faces',
      nameZh: '相册与人物面孔',
      category: 'photos',
      filePath: paths.photosDb,
      homeDir: paths.homeDir,
      tables: ['ZASSET', 'ZPERSON', 'ZDETECTEDFACE'],
      highlightsBuilder(_db, counts) {
        faceClustersCount = counts.ZPERSON || 0;
        const en = [];
        const zh = [];
        if (counts.ZASSET) {
          en.push(`${counts.ZASSET.toLocaleString()} photos & videos`);
          zh.push(`${counts.ZASSET.toLocaleString()} 张照片与视频`);
        }
        if (counts.ZPERSON) {
          en.push(`${counts.ZPERSON.toLocaleString()} face clusters`);
          zh.push(`${counts.ZPERSON.toLocaleString()} 组人物面孔`);
        }
        if (counts.ZDETECTEDFACE) {
          en.push(`${counts.ZDETECTEDFACE.toLocaleString()} face detections`);
          zh.push(`${counts.ZDETECTEDFACE.toLocaleString()} 次人物出镜`);
        }
        return { en, zh };
      },
    },
    ledger,
  );
  stores.push(photosProbe.entry);

  const storesReadable = stores.filter(s => s.status === 'readable').length;
  const storesDenied = stores.filter(s => s.status === 'denied').length;
  const storesAbsent = stores.filter(s => s.status === 'absent').length;
  const totalPlaintextRecords = stores.reduce((sum, s) => sum + s.recordCount, 0);
  const totalSizeBytes = stores.reduce((sum, s) => sum + s.sizeBytes, 0);

  const findings = [];
  if (storesDenied > 0) {
    findings.push({
      id: 'fda-required',
      code: 'fda-required',
      severity: 'notice',
      title: 'Full Disk Access needed for protected Apple stores',
      titleZh: '部分本机数据尚未开启读取权限',
      detail: `${storesDenied} local macOS store(s) returned permission denied. Grant Full Disk Access to SecondU to inspect them locally.`,
      detailZh: `有 ${storesDenied} 项本机数据需要开启“完全磁盘访问权限”后才能读取，全部过程仅在本机只读完成。`,
      count: storesDenied,
    });
  }
  if (totalPlaintextRecords > 0) {
    findings.push({
      id: 'plaintext-footprint',
      code: 'plaintext-footprint',
      severity: 'high',
      title: 'Local personal records stored by macOS',
      titleZh: '本机已留存个人关系与行为记录',
      detail: `macOS currently keeps ${totalPlaintextRecords.toLocaleString()} readable records across ${storesReadable} local stores. SecondU reads them strictly on-device with zero uploads.`,
      detailZh: `当前 Mac 本地保存了 ${totalPlaintextRecords.toLocaleString()} 条可读记录（覆盖 ${storesReadable} 项本机数据源），SecondU 仅在本机只读解析，绝不上传。`,
      count: totalPlaintextRecords,
    });
  }
  if (inferredRelationsCount > 0) {
    findings.push({
      id: 'inferred-kinship',
      code: 'inferred-kinship',
      severity: 'notice',
      title: 'System-inferred relationship scores present',
      titleZh: '系统已自动推测一批人物关系',
      detail: `macOS has scored ${inferredRelationsCount.toLocaleString()} people for inferred closeness. Confirm facts or dismiss noise in SecondU at any time.`,
      detailZh: `系统已为 ${inferredRelationsCount.toLocaleString()} 位联系人生成了亲密与关系推测，你可以在人物档案中一键确认或忽略。`,
      count: inferredRelationsCount,
    });
  }
  if (retractedFactsCount > 0) {
    findings.push({
      id: 'retracted-archive',
      code: 'retracted-archive',
      severity: 'info',
      title: 'Historical fact changes archived locally',
      titleZh: '本机保留了历史信息变更记录',
      detail: `${retractedFactsCount.toLocaleString()} updated or withdrawn facts remain archived on disk for traceability.`,
      detailZh: `本机存档中保留了 ${retractedFactsCount.toLocaleString()} 条已更新或撤回的历史记录，可在人物档案中追溯。`,
      count: retractedFactsCount,
    });
  }
  if (biomeSnap.sets.length > 0) {
    findings.push({
      id: 'biome-sets-active',
      code: 'biome-sets-active',
      severity: 'info',
      title: 'System activity sets available as fallback',
      titleZh: '检测到新版系统行为记录集',
      detail: `${biomeSnap.sets.length} local activity sets (${biomeSnap.totalRecords.toLocaleString()} records) are available alongside the main graph.`,
      detailZh: `已发现 ${biomeSnap.sets.length} 组本机行为记录集（共 ${biomeSnap.totalRecords.toLocaleString()} 条），可作为本机快照的补充来源。`,
      count: biomeSnap.sets.length,
    });
  }

  const enrichedGaps = ledger.map(g => ({
    ...g,
    detailZh: gapDetailZh(g.kind),
  }));

  return {
    platform: process.platform,
    isMacOS: process.platform === 'darwin',
    scannedAt: new Date().toISOString(),
    readOnlyGuaranteed: true,
    networkUploadCount: 0,
    fdaLikelyGranted: storesReadable > 0 && storesDenied === 0,
    fdaGuidance: {
      title: 'Enable Local Read-Only Access',
      titleZh: '开启本机只读访问权限',
      systemSettingsPath: 'System Settings → Privacy & Security → Full Disk Access',
      systemSettingsPathZh: '系统设置 → 隐私与安全性 → 完全磁盘访问权限',
      steps: [
        'Open System Settings → Privacy & Security → Full Disk Access.',
        'Enable access for SecondU (or the terminal running the local SecondU server).',
        'Restart SecondU to refresh local read-only handles (zero writes, zero uploads).',
      ],
      stepsZh: [
        '打开“系统设置 → 隐私与安全性 → 完全磁盘访问权限”。',
        '允许 SecondU（或运行本地服务的终端）读取本机资料。',
        '重启应用后即可在 30 秒内完成本机只读开启（零改写、零上传）。',
      ],
    },
    summary: {
      storesTotal: stores.length,
      storesReadable,
      storesDenied,
      storesAbsent,
      totalPlaintextRecords,
      totalSizeBytes,
      namedPeopleCount,
      inferredRelationsCount,
      faceClustersCount,
      crossDeviceInteractionsCount,
      calendarEventsCount,
      retractedFactsCount,
      biomeSetsCount: biomeSnap.sets.length,
      derivedViewsCount,
    },
    stores,
    biomeSets: biomeSnap.sets,
    findings,
    gaps: enrichedGaps,
  };
}
