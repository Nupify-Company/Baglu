import { pgEnum } from 'drizzle-orm/pg-core';
export const storeStatus = pgEnum('store_status', [
  'ACTIVE',
  'INACTIVE',
  'SUSPENDED',
]);
export const storeType = pgEnum('store_type', [
  'APPAREL_FOOTWEAR',
  'ELECTRONICS',
  'PERFUME',
]);
export const memberRole = pgEnum('member_role', ['OWNER', 'ADMIN', 'STAFF']);
export const productStatus = pgEnum('product_status', [
  'DRAFT',
  'ACTIVE',
  'HIDDEN',
]);
export const movementType = pgEnum('movement_type', [
  'IN',
  'OUT',
  'ADJUSTMENT',
  'RETURN',
]);
export const productCondition = pgEnum('product_condition', ['NEW', 'USED']);
// SIZE_BR options hold Brazilian sizes (whole or half numbers); GENERIC is free text.
export const optionKind = pgEnum('option_kind', ['GENERIC', 'SIZE_BR']);
export const orderStatus = pgEnum('order_status', [
  'NEW',
  'CONFIRMED',
  'PREPARING',
  'DISPATCHED',
  'COMPLETED',
  'CANCELLED',
]);
export const couponType = pgEnum('coupon_type', ['PERCENT', 'FIXED']);
