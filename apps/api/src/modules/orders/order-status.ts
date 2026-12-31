import type { OrderStatus } from './dto/order.dto.js';

/**
 * Allowed moves. COMPLETED and CANCELLED are final. Going back is never
 * allowed, so the history reads as a straight line.
 */
export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  NEW: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus): boolean =>
  TRANSITIONS[from].includes(to);

/** Stock leaves when the order is confirmed and returns if it is cancelled. */
export const DEDUCTS_STOCK_ON: OrderStatus = 'CONFIRMED';
