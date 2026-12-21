import { fail } from './broker-common.mjs';
import { readIbkr } from './ibkr-flex.mjs';
import { readSnapTrade } from './snaptrade.mjs';

export { BROKER_PROVIDER_DEFINITIONS } from './broker-common.mjs';

/** Only provider GET reads are exposed; this module never connects or trades. */
export async function readBrokerSnapshot(
  providerId,
  config,
  { fetchImpl = fetch, now = () => Date.now() } = {},
) {
  const context = { fetchImpl, now };
  const readers = { ibkr_flex: readIbkr, snaptrade: readSnapTrade };
  const read = Object.hasOwn(readers, providerId) ? readers[providerId] : null;
  if (!read) fail('finance_provider_unsupported', '不支持此券商数据来源。', 400);
  const data = await read(config, context);
  return {
    provider: providerId,
    readOnly: true,
    fetchedAt: new Date(now()).toISOString(),
    environment: 'production',
    complete: true,
    ...data,
    transactions: [],
    transactionMode: 'none',
  };
}
