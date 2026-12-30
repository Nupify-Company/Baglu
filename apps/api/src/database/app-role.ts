/**
 * Restricted PostgreSQL role the API runs as (created by migration 0003). It
 * is not a superuser and cannot bypass row-level security.
 */
export const APP_DATABASE_ROLE = 'baglu_app';
