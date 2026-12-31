const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';

function hasCode(error: unknown, code: string): boolean {
  let current: unknown = error;
  while (current && typeof current === 'object') {
    if ((current as { code?: unknown }).code === code) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export const isUniqueViolation = (error: unknown) =>
  hasCode(error, UNIQUE_VIOLATION);
export const isForeignKeyViolation = (error: unknown) =>
  hasCode(error, FOREIGN_KEY_VIOLATION);
export const isCheckViolation = (error: unknown) =>
  hasCode(error, CHECK_VIOLATION);
