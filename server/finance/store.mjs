import { currency, digest, fail, fields, text } from './arithmetic.mjs';
import {
  createAccountOperation,
  updateAccountOperation,
  updateAccountProfileOperation,
} from './store-accounts.mjs';
import {
  createPositionOperation,
  importMoomooSnapshot,
  markMoomooSyncFailure,
  normalizePositionValues,
  updatePositionOperation,
} from './store-positions.mjs';
import { positionsRevision, projectFinance } from './store-projection.mjs';

export { positionsRevision, projectFinance };

const empty = () => ({
  version: 1,
  accounts: [],
  positions: [],
  updates: [],
  positionUpdates: [],
  providerSync: {},
  metadata: { onboarding: { completed: false, displayCurrency: 'CNY', method: null } },
});

export class NativeFinanceStore {
  constructor(store, { now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
  }
  document() {
    return this.store.get('meta', 'finance')?.value || empty();
  }
  save(document) {
    this.store.setMeta('finance', document);
  }
  stamp() {
    return new Date(Number(this.now())).toISOString();
  }
  replay(key, input) {
    const prior = this.store.get('financeOperations', key);
    if (prior && prior.fingerprint !== digest(input))
      fail('此更新标识已用于其他内容，请刷新后重试。', 'finance_idempotency_conflict', 409);
    return prior?.result;
  }
  mutate(key, input, change) {
    const replay = this.replay(key, input);
    if (replay) return { ...replay, replayed: true };
    return this.store.transaction(() => {
      const doc = this.document(),
        result = change(doc);
      this.save(doc);
      this.store.put('financeOperations', {
        id: key,
        fingerprint: digest(input),
        result,
        createdAt: this.stamp(),
      });
      return { ...result, replayed: false };
    });
  }
  onboarding(input) {
    fields(input, ['completed', 'displayCurrency', 'method']);
    if (
      typeof input.completed !== 'boolean' ||
      !['manual', 'connector', 'later', null].includes(input.method ?? null)
    )
      fail('财务引导状态无效。');
    const value = {
      completed: input.completed,
      displayCurrency: currency(input.displayCurrency),
      method: input.method ?? null,
    };
    const doc = this.document();
    doc.metadata.onboarding = value;
    this.save(doc);
    return value;
  }
  archiveAccount(input, accounts) {
    fields(input, ['accountId', 'archived']);
    const id = text(input.accountId, '账户标识');
    if (typeof input.archived !== 'boolean') fail('账户状态无效。');
    if (!accounts.some(account => account.id === id))
      fail('账户不存在于当前空间。', 'finance_account_not_found', 404);
    const doc = this.document(),
      ids = new Set(doc.metadata.archivedAccountIds || []);
    if (input.archived) ids.add(id);
    else ids.delete(id);
    doc.metadata.archivedAccountIds = [...ids];
    this.save(doc);
  }
  createAccount(input, options) {
    return createAccountOperation(this, input, options);
  }
  updateAccount(input, options) {
    return updateAccountOperation(this, input, options);
  }
  updateAccountProfile(input, options) {
    return updateAccountProfileOperation(this, input, options);
  }
  positionValues(input) {
    return normalizePositionValues(input, this.now());
  }
  createPosition(input) {
    return createPositionOperation(this, input);
  }
  updatePosition(input, options) {
    return updatePositionOperation(this, input, options);
  }
  importMoomoo(preview, method) {
    return importMoomooSnapshot(this, preview, method);
  }
  markMoomooFailure(method, code) {
    return markMoomooSyncFailure(this, method, code);
  }
  syncStatus(method) {
    return (
      this.document().providerSync[method] || {
        lastSyncedAt: null,
        syncStatus: 'not_synced',
        lastSyncError: null,
        syncedPositionCount: 0,
      }
    );
  }
  state(market = { quotes: [], rates: [], issues: [], status: 'idle', updatedAt: null }) {
    return projectFinance(this.document(), market);
  }
}
