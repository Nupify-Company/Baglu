import { BadRequestException } from '@nestjs/common';

const MAX_VALUE_LENGTH = 60;

/**
 * Brazilian sizes are whole or half numbers ("38", "38.5"). Returns the
 * canonical text, so "38,0" and "38" are the same value.
 */
export function normalizeSizeBr(raw: string): string {
  const text = raw.trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d)?$/.test(text)) {
    throw new BadRequestException(`"${raw}" is not a valid Brazilian size`);
  }
  const number = Number(text);
  if (number < 10 || number > 60 || (number * 2) % 1 !== 0) {
    throw new BadRequestException(
      `"${raw}" is not a valid Brazilian size (10 to 60, in steps of 0.5)`,
    );
  }
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
}

export function normalizeOptionValue(
  kind: 'GENERIC' | 'SIZE_BR',
  raw: string,
): string {
  if (kind === 'SIZE_BR') return normalizeSizeBr(raw);
  const value = raw.trim();
  if (value.length === 0 || value.length > MAX_VALUE_LENGTH) {
    throw new BadRequestException('Option values must have 1 to 60 characters');
  }
  return value;
}
