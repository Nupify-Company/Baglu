import type { CouponKind } from './dto/coupon.dto.js';

/** Percent rounds down in the store's favour; a fixed amount never exceeds the subtotal. */
export function discountFor(
  type: CouponKind,
  value: number,
  subtotalCents: number,
): number {
  const raw =
    type === 'PERCENT' ? Math.floor((subtotalCents * value) / 100) : value;
  return Math.min(raw, subtotalCents);
}
