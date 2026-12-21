import {
  baseMarker,
  currency,
  decimal,
  digest,
  fixed,
  fraction,
  minor,
  multiply,
  sum,
  valuation,
} from './arithmetic.mjs';
import { accountTypeOf, isValuedAssetType } from '../../shared/asset-taxonomy.mjs';
import { withAccountProfile } from './asset-profile.mjs';

const totals = rows =>
  Object.fromEntries(
    [...new Set(rows.map(row => row.currency))].map(code => [
      code,
      sum(rows.filter(row => row.currency === code).map(row => row.amount)),
    ]),
  );

export const canAddNativePosition = account =>
  account.kind === 'asset' &&
  account.provider === 'manual' &&
  account.readOnly === false &&
  !isValuedAssetType(accountTypeOf(account));

export function positionsRevision(accounts, positions) {
  return digest({ accounts: accounts.map(baseMarker), positions });
}

function nativePortfolio(accounts, positions, market, rates) {
  const convert = (amount, from, to) =>
    amount === null
      ? null
      : valuation([{ id: 'value', amount, currency: from }], [], to, rates).assets;
  const holdings = positions.map(row => {
    const official = row.observationType === 'official' && row.editable === false;
    const quote = official
      ? {
          price: row.marketPrice,
          currency: row.currency,
          asOf: row.asOf,
          status: row.readStatus === 'stale' ? 'stale' : 'official',
          sourceName: row.sourceName || 'Moomoo Open API',
        }
      : (market.quotes || []).find(item => item.positionIds?.includes(row.id));
    const issues = [];
    let marketValue = official ? row.recordedMarketValue : null;
    if (
      !official &&
      quote?.price &&
      quote.currency === row.currency &&
      !['unmapped', 'unavailable'].includes(quote.status)
    ) {
      if (Date.parse(quote.asOf) >= Date.parse(row.asOf))
        marketValue = multiply(row.quantity, quote.price);
      else
        issues.push({
          code: 'QUOTE_PRECEDES_BASELINE',
          message: '可用报价早于持仓记录，暂不用于估值。',
        });
    }
    if (!official && !row.baselineCurrent)
      issues.push({ code: 'ACCOUNT_BASELINE_CHANGED', message: '账户与持仓基线尚未同时核对。' });
    const costValue = row.costPrice === null ? null : multiply(row.quantity, row.costPrice);
    const holdingPnl = official
      ? row.holdingPnl
      : marketValue !== null && costValue !== null
        ? fixed(minor(marketValue) - minor(costValue))
        : null;
    const holdingPnlPct = official
      ? row.holdingPnlPct
      : holdingPnl !== null && costValue !== null && minor(costValue) > 0n
        ? fixed(minor(holdingPnl) * 100n, minor(costValue))
        : null;
    return {
      id: row.id,
      accountId: row.accountId,
      symbol: row.symbol,
      name: row.name,
      kind: row.kind,
      quantity: row.quantity,
      costPrice: row.costPrice,
      costValue,
      baselineValue: row.recordedMarketValue,
      baselineMarketValue: row.recordedMarketValue,
      baselinePrice: row.marketPrice ?? null,
      marketValue,
      price: quote?.price ?? null,
      valuationCurrency: row.currency,
      recordedCurrency: row.currency,
      baselineAsOf: row.asOf,
      quoteAsOf: quote?.asOf ?? null,
      quoteStatus: quote?.status ?? 'unavailable',
      quote: quote ?? null,
      status: official
        ? 'official'
        : marketValue === null
          ? 'recorded'
          : quote.status === 'stale'
            ? 'stale'
            : 'estimated',
      valuationBasis: official ? 'official_api' : 'public_quote',
      positionCurrent: row.baselineCurrent,
      latestPositionUpdateId: row.latestPositionUpdateId,
      linkedToAccount: false,
      priceChange:
        marketValue !== null && row.recordedMarketValue !== null
          ? fixed(minor(marketValue) - minor(row.recordedMarketValue))
          : null,
      holdingPnl,
      holdingPnlPct,
      recordedHoldingPnl: row.holdingPnl ?? null,
      issues,
      sourceName: official ? row.sourceName || 'Moomoo Open API' : quote?.sourceName || '手工记录',
      observationType: row.observationType,
      readStatus: row.readStatus,
      readOnly: official,
      fetchedAt: official ? row.asOf : null,
    };
  });
  const projected = accounts.map(account => {
    const own = holdings.filter(row => row.accountId === account.id),
      official = account.readOnly === true && account.observationType === 'official',
      issues = [];
    const candidates = own
      .filter(
        row =>
          row.marketValue !== null && (official || (row.positionCurrent && !row.issues.length)),
      )
      .map(row => ({
        row,
        current: convert(row.marketValue, row.valuationCurrency, account.currency),
        baseline: convert(row.baselineMarketValue, row.valuationCurrency, account.currency),
      }))
      .filter(item => item.current !== null && item.baseline !== null);
    let accepted = candidates,
      reconciliationRequired = !official && own.some(row => !row.positionCurrent);
    if (!official && minor(sum(candidates.map(item => item.baseline))) > minor(account.amount)) {
      accepted = [];
      reconciliationRequired = true;
      issues.push({
        code: 'HOLDINGS_EXCEED_ACCOUNT',
        message: '已记录持仓超过账户基线，请核对账户与持仓金额。',
      });
    }
    let change = 0n;
    for (const { row, current, baseline } of accepted) {
      Object.assign(row, {
        linkedToAccount: true,
        accountCurrency: account.currency,
        marketValueInAccountCurrency: current,
        baselineValueInAccountCurrency: baseline,
        priceChangeInAccountCurrency: fixed(minor(current) - minor(baseline)),
      });
      if (!official) change += minor(current) - minor(baseline);
    }
    const coveredBookValue = sum(accepted.map(item => item.baseline)),
      coveredCurrentValue = sum(accepted.map(item => item.current));
    return {
      accountId: account.id,
      currency: account.currency,
      bookAmount: account.amount,
      estimatedAmount: fixed(minor(account.amount) + change),
      priceChange: fixed(change),
      coveredBookValue,
      coveredCurrentValue,
      bookResidual: fixed(minor(account.amount) - minor(coveredBookValue)),
      residualBasis: 'balancing_term_at_current_fx_not_cash',
      coveredCount: accepted.length,
      holdingCount: own.length,
      status: official
        ? account.readStatus === 'stale'
          ? 'stale'
          : 'official'
        : reconciliationRequired
          ? 'reconciliation_required'
          : accepted.some(item => item.row.status === 'stale')
            ? 'stale'
            : accepted.length
              ? accepted.length < own.length
                ? 'partial'
                : 'estimated'
              : 'recorded',
      reconciliationRequired,
      bookAsOf: account.asOf,
      asOf: official
        ? account.asOf
        : accepted
            .map(item => item.row.quoteAsOf)
            .filter(Boolean)
            .sort()[0] || account.asOf,
      issues,
    };
  });
  return { holdings, accounts: projected };
}

function financeRates(...sources) {
  const selected = new Map([
      [
        'CNY',
        {
          currency: 'CNY',
          rate: '1',
          baseCurrency: 'CNY',
          asOf: null,
          sourceName: '原币',
          sourceUrl: null,
        },
      ],
    ]),
    times = new Map();
  for (const rows of sources) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (
        !row ||
        row.currency === 'CNY' ||
        (row.baseCurrency != null && row.baseCurrency !== 'CNY')
      )
        continue;
      let rate;
      try {
        currency(row.currency);
        rate = decimal(row.rate);
        if (fraction(rate).n <= 0n) continue;
      } catch {
        continue;
      }
      let stamp = -Infinity;
      if (row.asOf != null) {
        if (
          typeof row.asOf !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(
            row.asOf,
          )
        )
          continue;
        stamp = Date.parse(row.asOf);
        const day = row.asOf.slice(0, 10),
          dayStamp = Date.parse(day + 'T00:00:00Z');
        if (
          !Number.isFinite(stamp) ||
          !Number.isFinite(dayStamp) ||
          new Date(dayStamp).toISOString().slice(0, 10) !== day ||
          (row.asOf.length > 10 &&
            (Number(row.asOf.slice(11, 13)) > 23 ||
              Number(row.asOf.slice(14, 16)) > 59 ||
              Number(row.asOf.slice(17, 19)) > 59))
        )
          continue;
      }
      const previous = selected.get(row.currency),
        previousTime = times.get(row.currency);
      // Undated legacy rates are a fallback, never a replacement for a dated
      // observation. At the same instant retain a non-stale source if present.
      if (
        previous &&
        (stamp < previousTime ||
          (stamp === previousTime && previous.status !== 'stale' && row.status === 'stale'))
      )
        continue;
      selected.set(row.currency, { ...row, rate, baseCurrency: 'CNY' });
      times.set(row.currency, stamp);
    }
  }
  return [...selected.values()];
}

export function projectFinance(doc, market, upstream = null) {
  const archivedIds = new Set(doc.metadata.archivedAccountIds || []);
  const profiles = doc.metadata.accountProfiles || {};
  const archivedAccounts = [
    ...(upstream?.accounts || []).map(row => ({ ...row, kind: 'asset' })),
    ...(upstream?.liabilities || []).map(row => ({ ...row, kind: 'liability' })),
    ...doc.accounts,
  ]
    .filter(row => archivedIds.has(row.id))
    .map(row => withAccountProfile(row, profiles));
  const activeAccount = row => !archivedIds.has(row.id),
    activePosition = row => !archivedIds.has(row.accountId);
  doc = {
    ...doc,
    accounts: doc.accounts.filter(activeAccount),
    positions: doc.positions.filter(activePosition),
  };
  if (upstream)
    upstream = {
      ...upstream,
      accounts: upstream.accounts.filter(activeAccount),
      liabilities: upstream.liabilities.filter(activeAccount),
      positions: {
        ...upstream.positions,
        items: (upstream.positions?.items || []).filter(activePosition),
      },
      portfolio: {
        ...upstream.portfolio,
        accounts: (upstream.portfolio?.accounts || []).filter(activePosition),
        holdings: (upstream.portfolio?.holdings || []).filter(activePosition),
        summary: {
          ...upstream.portfolio?.summary,
          reconciliationRequiredAccounts: (
            upstream.portfolio?.summary?.reconciliationRequiredAccounts || []
          ).filter(id => !archivedIds.has(id)),
        },
      },
      snapshot: upstream.snapshot
        ? {
            ...upstream.snapshot,
            assets_selected: (upstream.snapshot.assets_selected || []).filter(activeAccount),
            liabilities: (upstream.snapshot.liabilities || []).filter(activeAccount),
          }
        : undefined,
    };
  const nativeAccounts = doc.accounts.map(row => ({
    ...withAccountProfile(row, profiles),
    canAddPosition: canAddNativePosition(row),
  }));
  const nativeAssets = nativeAccounts.filter(row => row.kind === 'asset'),
    nativeLiabilities = nativeAccounts.filter(row => row.kind === 'liability');
  // The legacy adapter can edit existing observations, but exposes no create
  // position route. Derive capabilities here instead of trusting upstream flags.
  const accounts = [
      ...(upstream?.accounts || []).map(row => ({
        ...withAccountProfile({ ...row, kind: 'asset' }, profiles),
        canAddPosition: false,
      })),
      ...nativeAssets,
    ],
    liabilities = [
      ...(upstream?.liabilities || []).map(row => ({
        ...withAccountProfile({ ...row, kind: 'liability' }, profiles),
        canAddPosition: false,
      })),
      ...nativeLiabilities,
    ],
    byId = new Map(accounts.map(row => [row.id, row]));
  const nativePositions = doc.positions.map(row => {
    const account = byId.get(row.accountId),
      marker = baseMarker(account);
    return {
      ...row,
      currentAccountBaseMarker: marker,
      baselineValue: row.recordedMarketValue,
      recordedCurrency: row.currency,
      baselineCurrent:
        account.asOf === row.asOf &&
        (row.observationType === 'official' || row.accountBaseMarker === marker),
      sourceRefs: [],
    };
  });
  const positionItems = [...(upstream?.positions?.items || []), ...nativePositions],
    positionRevision = upstream
      ? digest({
          upstream: upstream.positions?.revision,
          native: positionsRevision(doc.accounts, doc.positions),
        })
      : positionsRevision(doc.accounts, doc.positions);
  const rates = financeRates(
    upstream?.valuation?.rates,
    upstream?.portfolio?.rates,
    upstream?.market?.rates,
    market.rates,
  );
  market = { ...market, rates };
  const displayCurrency = doc.metadata.onboarding.displayCurrency,
    converted = valuation(accounts, liabilities, displayCurrency, rates);
  const native = nativePortfolio(nativeAssets, nativePositions, market, rates),
    nativeHoldings = native.holdings;
  const portfolioAccounts = [...(upstream?.portfolio?.accounts || []), ...native.accounts];
  const estimatedAccounts = accounts.map(row => ({
    ...row,
    amount:
      portfolioAccounts.find(item => item.accountId === row.id)?.estimatedAmount ?? row.amount,
  }));
  const portfolioValue = valuation(estimatedAccounts, liabilities, displayCurrency, rates);
  const reconciliationRequiredAccounts = [
    ...new Set([
      ...(upstream?.portfolio?.summary?.reconciliationRequiredAccounts || []),
      ...native.accounts.filter(row => row.reconciliationRequired).map(row => row.accountId),
    ]),
  ];
  const observedAt =
    [
      upstream?.observedAt,
      ...doc.accounts.map(row => row.updatedAt),
      ...doc.positions.map(row => row.updatedAt),
    ]
      .filter(Boolean)
      .sort()
      .at(-1) || null;
  return {
    ...(upstream || {}),
    revision: digest({ doc, upstream: upstream?.revision, market: market.revision }),
    observedAt,
    accounts,
    liabilities,
    archivedAccounts,
    metadata: doc.metadata,
    source: { mode: upstream ? 'local-adapter' : 'native' },
    snapshot: upstream?.snapshot || {
      snapshot_id: 'native',
      snapshot_date: observedAt?.slice(0, 10) || null,
      recorded_at: observedAt,
      assets_selected: accounts,
      liabilities,
      sources: [],
      securities: [],
      account_details: {},
    },
    totals: { assetsByCurrency: totals(accounts), liabilitiesByCurrency: totals(liabilities) },
    updates: [...(upstream?.updates || []), ...doc.updates].sort((a, b) =>
      String(b.recordedAt).localeCompare(String(a.recordedAt)),
    ),
    positions: {
      items: positionItems,
      revision: positionRevision,
      updates: [...(upstream?.positions?.updates || []), ...doc.positionUpdates],
      reconciliationRequiredAccounts,
    },
    valuation: converted,
    market,
    portfolio: {
      ...(upstream?.portfolio || {}),
      version: 1,
      basis: 'recorded_balances',
      baseCurrency: displayCurrency,
      estimated:
        Boolean(upstream?.portfolio?.estimated) ||
        nativeHoldings.some(row => row.linkedToAccount && row.valuationBasis !== 'official_api'),
      holdings: [...(upstream?.portfolio?.holdings || []), ...nativeHoldings],
      accounts: portfolioAccounts,
      summary: {
        ...portfolioValue,
        complete: portfolioValue.complete && !reconciliationRequiredAccounts.length,
        bookAssetsAtCurrentFx: converted.assets,
        priceChange:
          portfolioValue.assets !== null && converted.assets !== null
            ? fixed(minor(portfolioValue.assets) - minor(converted.assets))
            : null,
        reconciliationRequiredAccounts,
        liabilityScope: 'recorded_only',
      },
      rates: portfolioValue.rates,
      convertedAccounts: portfolioValue.convertedAccounts,
      issues: portfolioValue.issue ? [portfolioValue.issue] : [],
      coverage: {
        linkedHoldingCount:
          (upstream?.portfolio?.coverage?.linkedHoldingCount || 0) +
          nativeHoldings.filter(row => row.linkedToAccount).length,
        totalHoldingCount: positionItems.length,
        pricedAccounts:
          (upstream?.portfolio?.coverage?.pricedAccounts || 0) +
          native.accounts.filter(row => row.coveredCount).length,
        totalAccounts: accounts.length,
      },
    },
    connection: {
      mode: 'local',
      bankConnected: Boolean(
        [...accounts, ...liabilities].some(
          row => row.readOnly && row.observationType === 'official',
        ),
      ),
      source: upstream ? 'local_adapter_and_manual' : 'workspace_finance',
      stream: '/api/finance/events',
    },
  };
}
