// Browser-safe runtime helpers used by embedded server modules in place of the desktop SQLite store.
export { HttpError } from '../../../server/http-error.mjs';
export const now = () => new Date().toISOString();
export const id = prefix => `${prefix}-${crypto.randomUUID()}`;
