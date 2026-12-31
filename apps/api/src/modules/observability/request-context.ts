import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  /** The store this request is about, once the application has resolved it. */
  storeId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const runInRequestContext = <T>(work: () => T): T =>
  storage.run({}, work);

export const currentStoreId = (): string | undefined =>
  storage.getStore()?.storeId;

/** Called where a request learns its store; later logs and spans carry it. */
export function setRequestStore(storeId: string): void {
  const context = storage.getStore();
  if (context) context.storeId = storeId;
}
