import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { detectImage } from '../storage/image-file.js';
import { ObjectStorage } from '../storage/object-storage.js';
import { TenantDatabase } from '../tenancy/tenant-database.service.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import {
  SettingsRepository,
  type StoreSettings,
} from './repositories/settings.repository.js';

export type BrandingAsset = 'logo' | 'favicon';

const FIELD = { logo: 'logoUrl', favicon: 'faviconUrl' } as const;

/** The logo and the favicon: images the store uploads instead of linking. */
@Injectable()
export class BrandingService {
  private readonly logger = new Logger(BrandingService.name);

  constructor(
    private readonly tenants: TenantDatabase,
    private readonly settings: SettingsRepository,
    private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
  ) {}

  async upload(
    tenant: TenantContext,
    asset: BrandingAsset,
    data: Buffer,
  ): Promise<StoreSettings> {
    const image = detectImage(data);
    // The key is built from ids the server controls, never from the file name.
    const key = `stores/${tenant.storeId}/branding/${asset}-${randomUUID()}.${image.extension}`;
    await this.storage.put(key, data, image.contentType);
    try {
      return await this.change(tenant, asset, this.storage.urlFor(key));
    } catch (error) {
      await this.discard(key);
      throw error;
    }
  }

  remove(tenant: TenantContext, asset: BrandingAsset): Promise<StoreSettings> {
    return this.change(tenant, asset, null);
  }

  private async change(
    tenant: TenantContext,
    asset: BrandingAsset,
    url: string | null,
  ): Promise<StoreSettings> {
    const field = FIELD[asset];
    const { result, previous } = await this.tenants.run(
      { storeId: tenant.storeId },
      async (tx) => {
        const before = await this.settings.find(tx, tenant.storeId);
        await this.settings.saveSettings(tx, tenant.storeId, {
          [field]: url,
        });
        await this.audit.recordStoreUser(tx, tenant, `settings.${asset}`);
        const after = await this.settings.find(tx, tenant.storeId);
        return { result: after!, previous: before?.[field] ?? null };
      },
    );
    // Only files this storage produced are ours to delete; a linked address is not.
    const oldKey = previous ? this.storage.keyFor(previous) : null;
    if (oldKey && previous !== url) await this.discard(oldKey);
    return result;
  }

  private async discard(key: string): Promise<void> {
    await this.storage.delete(key).catch((cause: unknown) => {
      this.logger.warn(`Could not remove file ${key}: ${String(cause)}`);
    });
  }
}
