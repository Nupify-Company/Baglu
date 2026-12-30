import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Every route requires authentication by default. Use this decorator, on a
 * handler or a whole controller, to explicitly mark a route as public.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
