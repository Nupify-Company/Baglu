import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import {
  storeMembers,
  storeSettings,
  stores,
  users,
} from '../../database/schema/index.js';
import { PasswordResetService } from '../auth/password-reset.service.js';
import { PasswordService } from '../auth/password.service.js';
import { TenantDatabase } from '../tenancy/tenant-database.service.js';
import { isValidSlug } from './slug.js';

export const STORE_TYPES = [
  'APPAREL_FOOTWEAR',
  'ELECTRONICS',
  'PERFUME',
] as const;
export type StoreType = (typeof STORE_TYPES)[number];

export interface ProvisionStoreInput {
  storeName: string;
  slug: string;
  storeType: StoreType;
  ownerName: string;
  ownerEmail: string;
}

export interface ProvisionedStore {
  storeId: string;
  slug: string;
  ownerId: string;
  /** False when the owner already had an account and keeps their password. */
  ownerCreated: boolean;
}

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  while (current && typeof current === 'object') {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Creates a store and its first owner. This is a platform operation, not a
 * public sign-up: nothing here is reachable without being run by the platform.
 */
@Injectable()
export class StoreProvisioningService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly passwords: PasswordService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  async provision(input: ProvisionStoreInput): Promise<ProvisionedStore> {
    const storeName = input.storeName.trim();
    const ownerName = input.ownerName.trim();
    const ownerEmail = input.ownerEmail.trim().toLowerCase();
    const slug = input.slug.trim().toLowerCase();

    if (!storeName || !ownerName) {
      throw new BadRequestException('Store name and owner name are required');
    }
    if (!isValidSlug(slug)) {
      throw new BadRequestException('Invalid or reserved slug');
    }
    if (!STORE_TYPES.includes(input.storeType)) {
      throw new BadRequestException('Unknown store type');
    }
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail) ||
      ownerEmail.length > 255
    ) {
      throw new BadRequestException('Invalid owner email');
    }

    // Nobody knows this password: it only fills the required column until the
    // owner chooses their own through the reset link sent below.
    const unusableHash = await this.passwords.hash(
      randomBytes(32).toString('base64url'),
    );
    const storeId = randomUUID();

    let result: Omit<ProvisionedStore, 'slug' | 'storeId'>;
    try {
      // One transaction: the store, its settings, the owner account and the
      // membership exist together or not at all.
      result = await this.tenants.run({ storeId }, async (tx) => {
        await tx.insert(stores).values({
          id: storeId,
          name: storeName,
          slug,
          storeType: input.storeType,
        });
        await tx.insert(storeSettings).values({ storeId });

        const [existing] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(sql`lower(${users.email})`, ownerEmail))
          .limit(1);
        let ownerId = existing?.id;
        if (!ownerId) {
          const [created] = await tx
            .insert(users)
            .values({
              name: ownerName,
              email: ownerEmail,
              passwordHash: unusableHash,
            })
            .returning({ id: users.id });
          ownerId = created!.id;
        }
        await tx
          .insert(storeMembers)
          .values({ storeId, userId: ownerId, role: 'OWNER' });
        return { ownerId, ownerCreated: !existing };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Store slug is already in use');
      }
      throw error;
    }

    // After commit, so a failed email never leaves a half-created store.
    if (result.ownerCreated) await this.passwordReset.request(ownerEmail);

    return { storeId, slug, ...result };
  }
}
