import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { HttpError } from '../../http-error.mjs';

export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_ROWS = 10000;
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  trimValues: true,
});

export const BROKER_PROVIDER_DEFINITIONS = Object.freeze([
  {
    id: 'ibkr_flex',
    name: 'Interactive Brokers Flex',
    description:
      '使用自己的 Flex Token 和 Query ID 读取账户净值与期末持仓。请创建 XML Activity Flex Query，日期格式 yyyyMMdd，勾选 NAV in Base 的 Account ID、Currency、Report Date、Total，以及 Open Positions 的 Summary 和全部字段。账户净值与持仓均使用报表日期；不导入交易流水。',
    regions: ['以 IBKR 账户及 Flex Web Service 可用范围为准'],
    capabilities: ['accounts', 'balances', 'positions'],
    docsUrl:
      'https://www.interactivebrokers.com/docs/web-api/flex-web-service/using-flex-web-service/generate-the-report',
    setupUrl:
      'https://www.interactivebrokers.com/docs/web-api/flex-web-service/client-portal-configuration/create-a-flex-query',
    fields: [
      { key: 'token', label: 'Flex Token', type: 'password', required: true },
      { key: 'queryId', label: 'Flex Query ID', type: 'text', required: true },
    ],
  },
  {
    id: 'snaptrade',
    name: 'SnapTrade Personal',
    description:
      '读取你已在 SnapTrade 连接的实盘账户净值与持仓。需要自己的 Personal Client ID 和 Consumer Key；账户总值使用每日缓存，并保留来源更新时间。不导入交易流水。',
    regions: ['以 SnapTrade 支持的机构及个人账户资格为准'],
    capabilities: ['accounts', 'balances', 'positions'],
    docsUrl: 'https://docs.snaptrade.com/docs/authentication-methods',
    setupUrl: 'https://docs.snaptrade.com/docs/getting-started',
    fields: [
      { key: 'clientId', label: 'Personal Client ID', type: 'text', required: true },
      { key: 'consumerKey', label: 'Personal Consumer Key', type: 'password', required: true },
    ],
  },
]);

export const fail = (code, message, status = 502) => {
  throw new HttpError(status, message, code);
};
export const incomplete = () =>
  fail('finance_provider_incomplete', '供应方数据缺少完整金额、币种、日期或持仓字段，未导入。');
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const array = value => {
  if (!Array.isArray(value) || value.length > MAX_ROWS) incomplete();
  return value;
};
export const asArray = value => (value == null ? [] : Array.isArray(value) ? value : [value]);
export const optionalDecimal = value =>
  value == null || value === '' ? null : preciseDecimal(value);

// Preserve JSON numeric lexemes before JavaScript can round an account total.
// XML numeric attributes and the current positions API already provide strings.
export function preciseDecimal(value) {
  if (typeof value !== 'string' || value.length > 80) incomplete();
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/.exec(value);
  if (!match) incomplete();
  const [, sign, whole, tail = '', exponent = '0'] = match;
  const point = whole.length + Number(exponent);
  if (point < -36 || point > 36) incomplete();
  const digits = whole + tail;
  let expanded =
    point <= 0
      ? `0.${'0'.repeat(-point)}${digits}`
      : point >= digits.length
        ? digits + '0'.repeat(point - digits.length)
        : `${digits.slice(0, point)}.${digits.slice(point)}`;
  expanded = expanded
    .replace(/^0+(?=\d)/, '')
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
  const [integer, fraction = ''] = expanded.split('.');
  if (integer.length > 15 || fraction.length > 18) incomplete();
  return expanded === '0' ? '0' : sign + expanded;
}

export function product(...values) {
  let n = 1n,
    places = 0;
  for (const value of values) {
    const [whole, fraction = ''] = value.split('.');
    n *= BigInt(whole + fraction);
    places += fraction.length;
  }
  const negative = n < 0n;
  let digits = (negative ? -n : n).toString().padStart(places + 1, '0');
  if (places) digits = `${digits.slice(0, -places)}.${digits.slice(-places)}`;
  return preciseDecimal((negative ? '-' : '') + digits);
}

export function requiredText(value, secrets, max = 200) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    incomplete();
  if (
    secrets.some(
      secret =>
        value.includes(secret) ||
        value.includes(encodeURIComponent(secret)) ||
        value.includes(encodeURI(secret)),
    )
  ) {
    fail('finance_provider_unsafe_response', '供应方返回的展示字段包含认证信息，未导入。');
  }
  return value.trim();
}

export function identifier(value, secrets) {
  const id = requiredText(value, secrets, 160);
  if (!/^[\w.:-]+$/.test(id)) incomplete();
  return id;
}

export function currency(value) {
  if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) incomplete();
  return value;
}

export function isoDate(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  )
    incomplete();
  const timestamp = Date.parse(value);
  const day = Date.parse(value.slice(0, 10) + 'T00:00:00Z');
  if (
    !Number.isFinite(timestamp) ||
    new Date(day).toISOString().slice(0, 10) !== value.slice(0, 10) ||
    +value.slice(11, 13) > 23 ||
    +value.slice(14, 16) > 59 ||
    +value.slice(17, 19) > 59
  )
    incomplete();
  return new Date(timestamp).toISOString();
}

export function flexDate(value) {
  if (typeof value !== 'string' || !/^\d{8}$/.test(value)) {
    fail(
      'finance_provider_incomplete',
      'Flex 日期或字段不完整。请使用 yyyyMMdd 日期格式，并包含 NAV 和 Open Positions 的 Report Date。',
    );
  }
  return isoDate(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}T00:00:00Z`);
}

export function credentials(config, keys) {
  if (!object(config) || Object.keys(config).some(key => !keys.includes(key)))
    fail('finance_provider_config', '连接配置包含不支持的字段。', 400);
  return Object.fromEntries(
    keys.map(key => {
      const value = config[key];
      if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > 1024 ||
        /[\u0000-\u0020\u007f]/.test(value)
      )
        fail('finance_provider_config', '请填写完整且有效的连接凭据。', 400);
      return [key, value];
    }),
  );
}

export async function requestText(url, headers, { fetchImpl }) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      headers: {
        Accept: 'application/json, application/xml, text/plain',
        'User-Agent': 'SecondU-Finance/1.0',
        ...headers,
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (['AbortError', 'TimeoutError'].includes(error?.name))
      fail('finance_provider_timeout', '读取供应方数据超时，请稍后重试。', 504);
    fail('finance_provider_network', '暂时无法连接供应方，请检查网络后重试。');
  }
  if (response.status === 429) {
    await response.body?.cancel?.().catch(() => {});
    fail('finance_provider_rate_limited', '供应方请求过于频繁，请稍后重试。', 429);
  }
  if ([401, 403].includes(response.status)) {
    await response.body?.cancel?.().catch(() => {});
    fail('finance_provider_auth', '供应方未接受认证信息，请检查凭据及读取权限。', 401);
  }
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    fail('finance_provider_unavailable', '供应方暂未返回可用数据，请稍后重试。');
  }
  if (Number(response.headers.get('content-length')) > MAX_BYTES) {
    await response.body?.cancel?.().catch(() => {});
    fail('finance_provider_response_too_large', '供应方报表过大，请缩短报表期间后重试。');
  }
  if (!response.body) incomplete();
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        fail('finance_provider_response_too_large', '供应方报表过大，请缩短报表期间后重试。');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (['AbortError', 'TimeoutError'].includes(error?.name))
      fail('finance_provider_timeout', '读取供应方数据超时，请稍后重试。', 504);
    fail('finance_provider_network', '供应方数据传输中断，请稍后重试。');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function requestJson(url, headers, context) {
  const body = await requestText(url, headers, context);
  try {
    return JSON.parse(body, (_key, value, source) => {
      if (typeof value !== 'number') return value;
      if (!source?.source) incomplete();
      return source.source;
    });
  } catch {
    fail('finance_provider_invalid_response', '供应方返回了无法读取的数据格式，未导入。');
  }
}

export async function requestXml(url, context) {
  const body = await requestText(url, {}, context);
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(body))
    fail('finance_provider_invalid_response', 'Flex 报表包含不支持的 XML 定义，未导入。');
  try {
    if (XMLValidator.validate(body) !== true) throw new Error();
    return xml.parse(body);
  } catch {
    fail('finance_provider_invalid_response', 'Flex 返回了无法读取的 XML 报表，未导入。');
  }
}

export function unique(rows, field) {
  if (new Set(rows.map(row => row[field])).size !== rows.length)
    fail('finance_provider_incomplete', '供应方返回了重复或重叠的账户、持仓记录，未导入。');
}
