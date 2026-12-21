import { randomUUID } from 'node:crypto';
import { fail } from '../arithmetic.mjs';
import {
  BANK_PROVIDER_DEFINITIONS,
  providerId,
  environment,
  isBankAuthorized,
} from './bank-common.mjs';
import { readPlaid, startPlaidAuthorization, completePlaidAuthorization } from './plaid.mjs';
import { readTeller, startTellerAuthorization, completeTellerAuthorization } from './teller.mjs';
import {
  readTrueLayer,
  startTrueLayerAuthorization,
  completeTrueLayerAuthorization,
} from './truelayer.mjs';

export { BANK_PROVIDER_DEFINITIONS, isBankAuthorized } from './bank-common.mjs';

export async function readBankSnapshot(
  id,
  config,
  { fetchImpl = fetch, now = () => Date.now(), ...extra } = {},
) {
  providerId(id);
  const options = { fetchImpl, now, ...extra };
  return id === 'plaid'
    ? readPlaid(config, options)
    : id === 'teller'
      ? readTeller(config, options)
      : readTrueLayer(config, options);
}

export async function startBankAuthorization(
  id,
  config,
  {
    origin,
    redirectUri,
    now = () => Date.now(),
    fetchImpl = fetch,
    nonce = randomUUID(),
    ...extra
  } = {},
) {
  providerId(id);
  const env = environment(id, config),
    options = { fetchImpl, now, ...extra },
    expiresAt = new Date(now() + 10 * 60_000).toISOString();
  if (id === 'plaid') return startPlaidAuthorization(config, { env, nonce, expiresAt, options });
  if (id === 'teller') return startTellerAuthorization(config, { env, expiresAt });
  return startTrueLayerAuthorization(config, { env, origin, redirectUri, expiresAt, options });
}

export async function completeBankAuthorization(
  id,
  config,
  input,
  { pending, now = () => Date.now(), fetchImpl = fetch, ...extra } = {},
) {
  providerId(id);
  if (pending?.providerId !== id || pending.environment !== environment(id, config) || input.error)
    fail('授权未完成，请重新开始。', 'finance_callback_invalid', 400);
  const options = { fetchImpl, now, ...extra };
  if (id === 'plaid') return completePlaidAuthorization(config, { pending, now, options });
  if (id === 'teller') return completeTellerAuthorization(config, input, { now, options });
  return completeTrueLayerAuthorization(config, input, { pending, now, options });
}
