import type { Page } from '../../../../common/http/pagination.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';

export type MovementType = 'IN' | 'OUT' | 'ADJUSTMENT' | 'RETURN';

export interface MovementResult {
  id: string;
  variantId: string;
  type: MovementType;
  quantityDelta: number;
  previousQuantity: number;
  newQuantity: number;
  reason: string | null;
  createdAt: Date;
}

export interface NewMovement {
  variantId: string;
  userId: string;
  type: MovementType;
  quantityDelta: number;
  previousQuantity: number;
  newQuantity: number;
  reason: string | null;
}

export interface StockHistoryEntry {
  id: string;
  type: MovementType;
  quantityDelta: number;
  previousQuantity: number;
  newQuantity: number;
  reason: string | null;
  createdAt: Date;
  actor: { id: string; name: string };
  variant: { id: string; sku: string | null };
  product: { id: string; name: string };
}

export interface StockHistoryFilter {
  variantId?: string;
  productId?: string;
  type?: MovementType;
  from?: Date;
  to?: Date;
  page: number;
  pageSize: number;
}

/** The balance of each variant and the movements that explain it. */
export abstract class StockRepository {
  /** The current balance, with the variant row locked until the transaction ends. */
  abstract lockBalance(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
  ): Promise<number | undefined>;

  abstract setBalance(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
    quantity: number,
  ): Promise<void>;

  abstract recordMovement(
    tx: TenantTransaction,
    storeId: string,
    movement: NewMovement,
  ): Promise<MovementResult>;

  /** Newest first. Movements are never edited or removed. */
  abstract history(
    tx: TenantTransaction,
    storeId: string,
    filter: StockHistoryFilter,
  ): Promise<Page<StockHistoryEntry>>;
}
