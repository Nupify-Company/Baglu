import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PasswordResetService } from '../auth/password-reset.service.js';
import { PasswordService } from '../auth/password.service.js';
import { TenantDatabase } from '../tenancy/tenant-database.service.js';
import { categoryTemplateRows } from '../catalog/category-template-rows.js';
import { CategoriesRepository } from '../catalog/categories/repositories/categories.repository.js';
import { UsersRepository } from '../users/repositories/users.repository.js';
import { MembersRepository } from './repositories/members.repository.js';
import {
  DuplicateStoreSlugError,
  StoresRepository,
} from './repositories/stores.repository.js';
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

/**
 * Creates a store and its first owner. This is a platform operation, not a
 * public sign-up: nothing here is reachable without being run by the platform.
 */
@Injectable()
export class StoreProvisioningService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly storeRepo: StoresRepository,
    private readonly categories: CategoriesRepository,
    private readonly users: UsersRepository,
    private readonly members: MembersRepository,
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
        await this.storeRepo.create(tx, {
          id: storeId,
          name: storeName,
          slug,
          storeType: input.storeType,
        });
        // Starting categories, option groups and fields for this kind of store.
        await this.categories.createMany(
          tx,
          storeId,
          categoryTemplateRows(input.storeType),
        );

        const owner = await this.users.findOrCreate(tx, {
          name: ownerName,
          email: ownerEmail,
          unusablePasswordHash: unusableHash,
        });
        await this.members.add(tx, storeId, owner.id, 'OWNER');
        return { ownerId: owner.id, ownerCreated: owner.created };
      });
    } catch (error) {
      if (error instanceof DuplicateStoreSlugError) {
        throw new ConflictException('Store slug is already in use');
      }
      throw error;
    }

    // After commit, so a failed email never leaves a half-created store.
    if (result.ownerCreated) await this.passwordReset.request(ownerEmail);

    return { storeId, slug, ...result };
  }
}
