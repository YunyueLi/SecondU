import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  appleTimeToIso,
  appleTimeToUnix,
  hasTable,
  safeAll,
  safeCount,
  tableColumns,
  unixToYmd,
  withReadOnlyDb,
} from './sqlite-ro.mjs';

const ASSET_UUID_RE = /^[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/;
const THUMB_SUFFIXES = ['_1_105_c.jpeg', '_1_102_o.jpeg', '.THM'];

function isValidCoord(lat, lon) {
  if (lat === null || lat === undefined || lon === null || lon === undefined) return false;
  const a = Number(lat);
  const b = Number(lon);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (a < -90 || a > 90 || b < -180 || b > 180) return false;
  // Apple Photos uses -180.0 / -180.0 (or 0,0) as sentinel for missing GPS
  if (a <= -179 || b <= -179) return false;
  if (Math.abs(a) < 0.0001 && Math.abs(b) < 0.0001) return false;
  return true;
}

function zoneToCity(tzName) {
  const s = String(tzName || '').trim();
  if (!s) return '';
  const parts = s.split('/');
  return parts[parts.length - 1].replace(/_/g, ' ');
}

export function resolveDerivativeThumbPath(photosRoot, assetUuid) {
  const uuid = String(assetUuid || '')
    .trim()
    .toUpperCase();
  if (!photosRoot || !ASSET_UUID_RE.test(uuid)) return null;
  const derivativesRoot = path.join(photosRoot, 'resources', 'derivatives');
  const bucketDir = path.join(derivativesRoot, uuid[0]);
  for (const suffix of THUMB_SUFFIXES) {
    const candidate = path.join(bucketDir, `${uuid}${suffix}`);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Reads Apple Photos (Photos.sqlite) strictly read-only:
 * - ZPERSON + real ZDETECTEDFACE joins (never trusting stale ZFACECOUNT)
 * - Face co-occurrence edges (`co_photo`)
 * - ZASSET photo/video index with GPS coordinates and timezones
 * - Safe derivative thumbnail serving from `<library>/resources/derivatives`
 */
export function readApplePhotos(
  paths,
  { photoUrlBuilder, personThumbUrlBuilder } = {},
  ledger = null,
) {
  const makePhotoUrl =
    photoUrlBuilder ||
    ((id, size = 'thumbnail') => `/api/twin-vault/photo?id=${encodeURIComponent(id)}&size=${size}`);
  const makePersonThumbUrl =
    personThumbUrlBuilder || (id => `/api/twin-vault/photo-person?id=${encodeURIComponent(id)}`);

  let available = false;
  let totalAssets = 0;
  let favoritesCount = 0;
  const faceClusters = []; // { pk, uuid, name, faceCount, assetCount, keyAssetUuid, verified }
  const coPhotoEdges = []; // { aUuid, bUuid, aName, bName, sharedCount }
  const assets = [];
  const personKeyAssetByPk = new Map();
  const personKeyAssetByUuid = new Map();

  withReadOnlyDb(
    paths.photosDb,
    db => {
      if (!hasTable(db, 'ZASSET')) return;
      available = true;
      const aCols = tableColumns(db, 'ZASSET');
      const hasTrashed = aCols.has('ZTRASHEDSTATE');
      const hasHidden = aCols.has('ZHIDDEN');
      const hasFav = aCols.has('ZFAVORITE');
      const hasLat = aCols.has('ZLATITUDE');
      const hasLon = aCols.has('ZLONGITUDE');
      const hasKind = aCols.has('ZKIND');
      const hasWidth = aCols.has('ZWIDTH');
      const hasHeight = aCols.has('ZHEIGHT');
      const hasDuration = aCols.has('ZDURATION');

      const liveFilter = [
        'ZDATECREATED IS NOT NULL',
        hasTrashed ? 'COALESCE(ZTRASHEDSTATE, 0) = 0' : null,
        hasHidden ? 'COALESCE(ZHIDDEN, 0) = 0' : null,
      ]
        .filter(Boolean)
        .join(' AND ');

      totalAssets = Number(
        safeAll(db, `SELECT COUNT(*) AS c FROM ZASSET WHERE ${liveFilter}`, [], {
          ledger,
          storeLabel: 'sources/Photos.sqlite',
        })[0]?.c || 0,
      );
      if (hasFav) {
        favoritesCount = Number(
          safeAll(
            db,
            `SELECT COUNT(*) AS c FROM ZASSET WHERE ${liveFilter} AND ZFAVORITE = 1`,
            [],
            { ledger, storeLabel: 'sources/Photos.sqlite' },
          )[0]?.c || 0,
        );
      }

      // Face clusters via real ZDETECTEDFACE join
      const personByPk = new Map();
      const assetPeopleMap = new Map(); // asset Z_PK -> Set(personName)

      if (hasTable(db, 'ZPERSON') && hasTable(db, 'ZDETECTEDFACE')) {
        const pCols = tableColumns(db, 'ZPERSON');
        const hasKeyFace = pCols.has('ZKEYFACE');
        const hasVerified = pCols.has('ZVERIFIEDTYPE');
        const pRows = safeAll(
          db,
          `SELECT p.Z_PK AS pk, p.ZPERSONUUID AS uuid,
                  p.ZFULLNAME AS full_name, p.ZDISPLAYNAME AS display_name,
                  ${hasKeyFace ? 'p.ZKEYFACE' : 'NULL'} AS key_face,
                  ${hasVerified ? 'p.ZVERIFIEDTYPE' : '0'} AS verified,
                  COUNT(df.Z_PK) AS faces,
                  COUNT(DISTINCT df.ZASSETFORFACE) AS asset_count
           FROM ZPERSON p
           JOIN ZDETECTEDFACE df ON df.ZPERSONFORFACE = p.Z_PK
           GROUP BY p.Z_PK
           HAVING faces > 0
           ORDER BY faces DESC
           LIMIT 500`,
          [],
          { ledger, storeLabel: 'sources/Photos.sqlite' },
        );

        // Resolve one representative asset UUID per person cluster
        const keyFaceRows = safeAll(
          db,
          `SELECT df.ZPERSONFORFACE AS pk, df.Z_PK AS face_pk, a.ZUUID AS asset_uuid
           FROM ZDETECTEDFACE df
           JOIN ZASSET a ON a.Z_PK = df.ZASSETFORFACE
           WHERE df.ZPERSONFORFACE IS NOT NULL AND a.ZUUID IS NOT NULL
           ORDER BY df.Z_PK DESC
           LIMIT 25000`,
          [],
          { ledger, storeLabel: 'sources/Photos.sqlite' },
        );
        const assetByFacePk = new Map();
        const fallbackAssetByPersonPk = new Map();
        for (const kr of keyFaceRows) {
          assetByFacePk.set(kr.face_pk, String(kr.asset_uuid));
          if (!fallbackAssetByPersonPk.has(kr.pk)) {
            fallbackAssetByPersonPk.set(kr.pk, String(kr.asset_uuid));
          }
        }

        for (const pr of pRows) {
          const uuid = String(pr.uuid || `person-${pr.pk}`);
          const name = String(pr.full_name || pr.display_name || '').trim();
          const keyAssetUuid =
            (pr.key_face != null ? assetByFacePk.get(pr.key_face) : null) ||
            fallbackAssetByPersonPk.get(pr.pk) ||
            '';
          const cluster = {
            pk: pr.pk,
            id: `ph-${pr.pk}`,
            uuid,
            name,
            faceCount: Number(pr.faces || 0),
            assetCount: Number(pr.asset_count || 0),
            verified: Number(pr.verified || 0),
            keyAssetUuid,
            avatarUrl: keyAssetUuid ? makePersonThumbUrl(`ph-${pr.pk}`) : undefined,
          };
          faceClusters.push(cluster);
          personByPk.set(pr.pk, cluster);
          if (keyAssetUuid) {
            personKeyAssetByPk.set(`ph-${pr.pk}`, keyAssetUuid);
            personKeyAssetByPk.set(String(pr.pk), keyAssetUuid);
            personKeyAssetByUuid.set(uuid, keyAssetUuid);
          }
        }

        // Person-to-person co-occurrence edges in Photos
        const coRows = safeAll(
          db,
          `SELECT fa.ZPERSONFORFACE AS a, fb.ZPERSONFORFACE AS b,
                  COUNT(DISTINCT fa.ZASSETFORFACE) AS shared
           FROM ZDETECTEDFACE fa
           JOIN ZDETECTEDFACE fb
             ON fb.ZASSETFORFACE = fa.ZASSETFORFACE
            AND fb.ZPERSONFORFACE > fa.ZPERSONFORFACE
           WHERE fa.ZASSETFORFACE IS NOT NULL AND fa.ZPERSONFORFACE IS NOT NULL
           GROUP BY 1, 2
           HAVING shared >= 1
           ORDER BY shared DESC
           LIMIT 1000`,
          [],
          { ledger, storeLabel: 'sources/Photos.sqlite' },
        );
        for (const cr of coRows) {
          const a = personByPk.get(cr.a);
          const b = personByPk.get(cr.b);
          if (!a || !b) continue;
          coPhotoEdges.push({
            aPk: a.pk,
            bPk: b.pk,
            aUuid: a.uuid,
            bUuid: b.uuid,
            aName: a.name,
            bName: b.name,
            sharedCount: Number(cr.shared || 0),
          });
        }

        // Asset -> people names map
        const apRows = safeAll(
          db,
          `SELECT df.ZASSETFORFACE AS apk, df.ZPERSONFORFACE AS ppk
           FROM ZDETECTEDFACE df
           WHERE df.ZASSETFORFACE IS NOT NULL AND df.ZPERSONFORFACE IS NOT NULL
           LIMIT 50000`,
          [],
          { ledger, storeLabel: 'sources/Photos.sqlite' },
        );
        for (const apr of apRows) {
          const p = personByPk.get(apr.ppk);
          if (!p || !p.name) continue;
          if (!assetPeopleMap.has(apr.apk)) assetPeopleMap.set(apr.apk, new Set());
          assetPeopleMap.get(apr.apk).add(p.name);
        }
      }

      // Additional asset attributes (original filename, timezone)
      const extraByAssetPk = new Map();
      if (hasTable(db, 'ZADDITIONALASSETATTRIBUTES')) {
        const eCols = tableColumns(db, 'ZADDITIONALASSETATTRIBUTES');
        const hasFn = eCols.has('ZORIGINALFILENAME');
        const hasTz = eCols.has('ZTIMEZONENAME');
        const hasTitle = eCols.has('ZTITLE');
        if (eCols.has('ZASSET')) {
          const eRows = safeAll(
            db,
            `SELECT ZASSET AS apk,
                    ${hasFn ? 'ZORIGINALFILENAME' : "''"} AS fn,
                    ${hasTz ? 'ZTIMEZONENAME' : "''"} AS tz,
                    ${hasTitle ? 'ZTITLE' : "''"} AS title
             FROM ZADDITIONALASSETATTRIBUTES
             LIMIT 10000`,
            [],
            { ledger, storeLabel: 'sources/Photos.sqlite' },
          );
          for (const er of eRows) {
            extraByAssetPk.set(er.apk, {
              fileName: String(er.fn || '').trim(),
              timezone: String(er.tz || '').trim(),
              title: String(er.title || '').trim(),
            });
          }
        }
      }

      const aRows = safeAll(
        db,
        `SELECT Z_PK AS pk, ZUUID AS uuid, ZDATECREATED AS created,
                ${hasKind ? 'ZKIND' : '0'} AS kind,
                ${hasFav ? 'ZFAVORITE' : '0'} AS fav,
                ${hasWidth ? 'ZWIDTH' : '0'} AS width,
                ${hasHeight ? 'ZHEIGHT' : '0'} AS height,
                ${hasDuration ? 'ZDURATION' : '0'} AS duration,
                ${hasLat ? 'ZLATITUDE' : 'NULL'} AS lat,
                ${hasLon ? 'ZLONGITUDE' : 'NULL'} AS lon
         FROM ZASSET
         WHERE ${liveFilter}
         ORDER BY ZDATECREATED DESC
         LIMIT 2000`,
        [],
        { ledger, storeLabel: 'sources/Photos.sqlite' },
      );

      for (const ar of aRows) {
        const uuid = String(ar.uuid || '').trim();
        if (!uuid) continue;
        const unix = appleTimeToUnix(ar.created);
        if (!unix) continue;
        const takenAt = appleTimeToIso(ar.created) || '';
        const date = unixToYmd(unix);
        const extra = extraByAssetPk.get(ar.pk) || {};
        const city = zoneToCity(extra.timezone);
        const validGps = isValidCoord(ar.lat, ar.lon);
        const people = [...(assetPeopleMap.get(ar.pk) || [])];

        assets.push({
          id: uuid,
          takenAt,
          date,
          ...(city ? { city } : {}),
          ...(extra.title ? { description: extra.title } : {}),
          ...(people.length ? { people } : {}),
          ...(Number(ar.width) > 0 ? { width: Number(ar.width) } : {}),
          ...(Number(ar.height) > 0 ? { height: Number(ar.height) } : {}),
          ...(extra.fileName ? { fileName: extra.fileName } : {}),
          type: Number(ar.kind) === 1 ? 'video' : 'image',
          ...(Number(ar.kind) === 1 && Number(ar.duration) > 0
            ? { duration: `${Math.round(Number(ar.duration))}s` }
            : {}),
          isFavorite: Boolean(ar.fav),
          ...(validGps ? { lat: Number(ar.lat), lon: Number(ar.lon) } : {}),
          thumbnailUrl: makePhotoUrl(uuid, 'thumbnail'),
          previewUrl: makePhotoUrl(uuid, 'preview'),
        });
      }
    },
    { ledger, storeLabel: 'sources/Photos.sqlite' },
  );

  // Build years/months & places overview
  const yearMap = new Map();
  const placeMap = new Map();
  const placeSpots = [];

  for (const item of assets) {
    const year = item.date.slice(0, 4);
    const ym = item.date.slice(0, 7);
    if (year) {
      let ySlot = yearMap.get(year);
      if (!ySlot) {
        ySlot = { year, count: 0, coverUrl: item.thumbnailUrl, months: new Map() };
        yearMap.set(year, ySlot);
      }
      ySlot.count += 1;
      let mSlot = ySlot.months.get(ym);
      if (!mSlot) {
        mSlot = { ym, count: 0, coverUrl: item.thumbnailUrl };
        ySlot.months.set(ym, mSlot);
      }
      mSlot.count += 1;
    }

    if (item.lat !== undefined && item.lon !== undefined) {
      const gridKey = item.city || `${item.lat.toFixed(1)},${item.lon.toFixed(1)}`;
      let pSlot = placeMap.get(gridKey);
      if (!pSlot) {
        pSlot = {
          id: `place-${placeMap.size + 1}`,
          city: item.city || `${item.lat.toFixed(2)}, ${item.lon.toFixed(2)}`,
          label: item.city || `${item.lat.toFixed(2)}, ${item.lon.toFixed(2)}`,
          filterKind: 'city',
          filterValue: item.city || gridKey,
          count: 0,
          lat: item.lat,
          lon: item.lon,
          coverUrl: item.thumbnailUrl,
          latestDate: item.date,
        };
        placeMap.set(gridKey, pSlot);
      }
      pSlot.count += 1;

      if (placeSpots.length < 400) {
        placeSpots.push({
          id: item.id,
          lat: item.lat,
          lon: item.lon,
          city: item.city || '',
          state: '',
          country: '',
          label: item.city || `${item.lat.toFixed(2)}, ${item.lon.toFixed(2)}`,
          countryLabel: '',
          coverUrl: item.thumbnailUrl,
          takenAt: item.takenAt,
        });
      }
    }
  }

  const years = [...yearMap.values()]
    .sort((a, b) => b.year.localeCompare(a.year))
    .map(y => ({
      year: y.year,
      count: y.count,
      coverUrl: y.coverUrl,
      months: [...y.months.values()].sort((a, b) => b.ym.localeCompare(a.ym)),
    }));

  const places = [...placeMap.values()].sort((a, b) => b.count - a.count);

  const overview = {
    available,
    total: totalAssets,
    favoritesCount,
    years,
    people: faceClusters
      .filter(c => c.name)
      .slice(0, 60)
      .map(c => ({
        id: c.id,
        name: c.name,
        avatarUrl: c.avatarUrl || makePersonThumbUrl(c.id),
      })),
    places,
    placeSpots,
  };

  function fetchPhotoBinary({ id }) {
    const thumbPath = resolveDerivativeThumbPath(paths.photosRoot, id);
    if (!thumbPath) return null;
    try {
      return {
        buffer: readFileSync(thumbPath),
        contentType: 'image/jpeg',
      };
    } catch {
      return null;
    }
  }

  function fetchPersonThumbnail({ id }) {
    const assetUuid =
      personKeyAssetByPk.get(String(id)) || personKeyAssetByUuid.get(String(id)) || '';
    if (!assetUuid) return null;
    return fetchPhotoBinary({ id: assetUuid });
  }

  return {
    available,
    totalAssets,
    favoritesCount,
    faceClusters,
    coPhotoEdges,
    assets,
    overview,
    places,
    placeSpots,
    fetchPhotoBinary,
    fetchPersonThumbnail,
    personKeyAssetByUuid,
  };
}
