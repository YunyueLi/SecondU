import { createHash } from 'node:crypto';
import {
  fail,
  incomplete,
  object,
  array,
  asArray,
  optionalDecimal,
  preciseDecimal,
  requiredText,
  identifier,
  currency,
  flexDate,
  credentials,
  requestXml,
  unique,
} from './broker-common.mjs';

const IBKR_BASE = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService';
const pendingReports = new Map();
const activeReports = new Map();

function flexFailure(response) {
  const code = response?.ErrorCode;
  if (['1001', '1004', '1005', '1006', '1007', '1008', '1009', '1019', '1021'].includes(code))
    fail('finance_provider_pending', 'IBKR 报表尚未就绪，请稍后重试。', 503);
  if (['1018', '1025'].includes(code))
    fail('finance_provider_rate_limited', 'IBKR 请求过于频繁，请稍后重试。', 429);
  if (['1011', '1012', '1013', '1015', '1016'].includes(code))
    fail('finance_provider_auth', 'IBKR Token 无效、已过期或读取权限受限，请检查 Flex 设置。', 401);
  if (['1010', '1014'].includes(code))
    fail('finance_provider_config', '请检查 IBKR Activity Flex Query 的类型和 Query ID。', 400);
  fail('finance_provider_unavailable', 'IBKR 暂未提供有效报表，请检查 Flex 设置后重试。');
}

function normalizeFlex(report, secrets) {
  const root = report?.FlexQueryResponse;
  const wrapper = root?.FlexStatements;
  if (!object(root) || root.type !== 'AF' || !object(wrapper)) incomplete();
  const statements = array(asArray(wrapper.FlexStatement));
  if (!statements.length || wrapper.count !== String(statements.length)) incomplete();
  const latest = new Map();
  for (const statement of statements) {
    const ref = identifier(statement.accountId, secrets);
    const date = flexDate(statement.toDate);
    const prior = latest.get(ref);
    if (prior?.date === date)
      fail(
        'finance_provider_incomplete',
        'Flex 报表含同一账户同日期的多个分段，请使用未按模型拆分的账户汇总。',
      );
    if (!prior || prior.date < date) latest.set(ref, { statement, date });
  }
  const accounts = [],
    positions = [];
  for (const [accountRef, { statement, date }] of latest) {
    const rows = array(asArray(statement.EquitySummaryInBase?.EquitySummaryByReportDateInBase));
    if (!rows.length || !Object.hasOwn(statement, 'OpenPositions'))
      fail(
        'finance_provider_incomplete',
        'Flex 报表必须同时包含 NAV in Base 和 Open Positions（Summary）区段。',
      );
    const navs = rows
      .map(row => {
        if (identifier(row.accountId, secrets) !== accountRef || row.model) incomplete();
        return { ...row, date: flexDate(row.reportDate) };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
    const nav = navs[0];
    if (nav.date > date || navs[1]?.date === nav.date) incomplete();
    const info = statement.AccountInformation;
    if (info?.accountId && info.accountId !== accountRef) incomplete();
    const accountCurrency = currency(
      nav.currency === 'BASE_SUMMARY' ? info?.currency : nav.currency,
    );
    const name = requiredText(
      info?.acctAlias || nav.acctAlias || `IBKR · ${accountRef.slice(-4)}`,
      secrets,
    );
    accounts.push({
      accountRef,
      name,
      kind: 'asset',
      assetType: 'investment',
      amount: preciseDecimal(nav.total),
      currency: accountCurrency,
      asOf: nav.date,
      accountSuffix: accountRef.slice(-4),
      institution: 'Interactive Brokers',
      sourceName: 'IBKR Flex Activity Statement',
    });
    const holdings = array(asArray(statement.OpenPositions?.OpenPosition));
    for (const row of holdings) {
      if (row.levelOfDetail !== 'SUMMARY' || row.model)
        fail(
          'finance_provider_incomplete',
          'Flex 持仓必须使用 Summary 汇总，不支持逐批次或模型分段持仓。',
        );
      if (
        identifier(row.accountId, secrets) !== accountRef ||
        flexDate(row.reportDate) !== nav.date
      )
        incomplete();
      const conid = identifier(row.conid, secrets);
      const symbol = requiredText(row.symbol, secrets, 100);
      const kind =
        {
          STK: 'stock',
          ETF: 'etf',
          FUND: 'fund',
          BOND: 'bond',
          CASH: 'cash',
          OPT: 'option',
          FOP: 'option',
          FUT: 'futures',
          CRYPTO: 'crypto',
        }[row.assetCategory] || 'other';
      positions.push({
        positionRef: `${accountRef}:${conid}`,
        accountRef,
        name: requiredText(row.description || symbol, secrets),
        symbol,
        kind,
        currency: currency(row.currency),
        quantity: preciseDecimal(row.position),
        costPrice: optionalDecimal(row.costBasisPrice),
        marketPrice: optionalDecimal(row.markPrice),
        marketValue: optionalDecimal(row.positionValue),
        asOf: nav.date,
        ...(row.listingExchange
          ? { exchange: requiredText(row.listingExchange, secrets, 60) }
          : {}),
      });
    }
  }
  unique(accounts, 'accountRef');
  unique(positions, 'positionRef');
  return { accounts, positions };
}

async function readIbkrReport({ token, queryId, secrets, key }, context) {
  for (const [id, record] of pendingReports)
    if (record.expiresAt < context.now()) pendingReports.delete(id);
  let pending = pendingReports.get(key);
  if (!pending) {
    const url = `${IBKR_BASE}/SendRequest?${new URLSearchParams({ t: token, q: queryId, v: '3' })}`;
    const response = (await requestXml(url, context))?.FlexStatementResponse;
    if (response?.Status !== 'Success') flexFailure(response);
    if (typeof response.ReferenceCode !== 'string' || !/^\d{1,64}$/.test(response.ReferenceCode))
      incomplete();
    pending = { reference: response.ReferenceCode, expiresAt: context.now() + 10 * 60 * 1000 };
    if (pendingReports.size >= 256) pendingReports.delete(pendingReports.keys().next().value);
    pendingReports.set(key, pending);
  }
  const url = `${IBKR_BASE}/GetStatement?${new URLSearchParams({ t: token, q: pending.reference, v: '3' })}`;
  const response = await requestXml(url, context);
  if (response.FlexStatementResponse) {
    if (
      !['1001', '1004', '1005', '1006', '1007', '1008', '1009', '1018', '1019', '1021'].includes(
        response.FlexStatementResponse.ErrorCode,
      )
    )
      pendingReports.delete(key);
    flexFailure(response.FlexStatementResponse);
  }
  pendingReports.delete(key);
  return normalizeFlex(response, secrets);
}

export async function readIbkr(config, context) {
  const { token, queryId } = credentials(config, ['token', 'queryId']);
  if (!/^\d{1,30}$/.test(queryId))
    fail('finance_provider_config', 'Flex Query ID 必须为数字。', 400);
  const secrets = [token];
  const key = createHash('sha256')
    .update(JSON.stringify([token, queryId]))
    .digest('hex');
  if (activeReports.has(key)) return activeReports.get(key);
  const request = readIbkrReport({ token, queryId, secrets, key }, context);
  activeReports.set(key, request);
  try {
    return await request;
  } finally {
    activeReports.delete(key);
  }
}
