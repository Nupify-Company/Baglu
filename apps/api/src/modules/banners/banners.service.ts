import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { detectImage } from '../storage/image-file.js';
import { ObjectStorage } from '../storage/object-storage.js';
import { TenantDatabase } from '../tenancy/tenant-database.service.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import {
  type CreateBannerDto,
  MAX_BANNERS,
  type UpdateBannerDto,
} from './dto/banner.dto.js';
import {
  type Banner,
  BannersRepository,
} from './repositories/banners.repository.js';

export type { Banner };

export const BANNER_NOT_FOUND = 'Banner not found';
export const TOO_MANY_BANNERS = `A store can have at most ${MAX_BANNERS} banners`;

@Injectable()
export class BannersService {
  private readonly logger = new Logger(BannersService.name);

  constructor(
    private readonly tenants: TenantDatabase,
    private readonly banners: BannersRepository,
    private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
  ) {}

  list(tenant: TenantContext): Promise<Banner[]> {
    return this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.banners.list(tx, tenant.storeId),
    );
  }

  async create(
    tenant: TenantContext,
    fields: CreateBannerDto,
    data: Buffer,
  ): Promise<Banner> {
    const key = await this.store(tenant, data);
    try {
      return await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        const existing = await this.banners.list(tx, tenant.storeId);
        if (existing.length >= MAX_BANNERS) {
          throw new ConflictException(TOO_MANY_BANNERS);
        }
        const banner = await this.banners.create(tx, tenant.storeId, {
          title: fields.title ?? null,
          targetUrl: fields.targetUrl ?? null,
          imageUrl: this.storage.urlFor(key),
          position: existing.length,
        });
        await this.audit.recordStoreUser(tx, tenant, 'banner.create', {
          type: 'banner',
          id: banner.id,
        });
        return banner;
      });
    } catch (error) {
      await this.discard(key);
      throw error;
    }
  }

  async update(
    tenant: TenantContext,
    id: string,
    dto: UpdateBannerDto,
  ): Promise<Banner> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const changes = {
        ...(dto.title !== undefined && { title: dto.title || null }),
        ...(dto.targetUrl !== undefined && { targetUrl: dto.targetUrl }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      };
      const banner =
        Object.keys(changes).length > 0
          ? await this.banners.update(tx, tenant.storeId, id, changes)
          : await this.banners.find(tx, tenant.storeId, id);
      if (!banner) throw new NotFoundException(BANNER_NOT_FOUND);
      await this.audit.recordStoreUser(
        tx,
        tenant,
        'banner.update',
        { type: 'banner', id },
        { fields: Object.keys(changes).sort() },
      );
      return banner;
    });
  }

  async replaceImage(
    tenant: TenantContext,
    id: string,
    data: Buffer,
  ): Promise<Banner> {
    const key = await this.store(tenant, data);
    try {
      const { banner, previous } = await this.tenants.run(
        { storeId: tenant.storeId },
        async (tx) => {
          const current = await this.banners.find(tx, tenant.storeId, id);
          if (!current) throw new NotFoundException(BANNER_NOT_FOUND);
          const updated = await this.banners.update(tx, tenant.storeId, id, {
            imageUrl: this.storage.urlFor(key),
          });
          await this.audit.recordStoreUser(tx, tenant, 'banner.image', {
            type: 'banner',
            id,
          });
          return { banner: updated!, previous: current.imageUrl };
        },
      );
      await this.discardUrl(previous);
      return banner;
    } catch (error) {
      await this.discard(key);
      throw error;
    }
  }

  async reorder(tenant: TenantContext, ids: string[]): Promise<Banner[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const current = await this.banners.list(tx, tenant.storeId);
      const wanted = new Set(ids);
      if (
        wanted.size !== ids.length ||
        wanted.size !== current.length ||
        current.some((banner) => !wanted.has(banner.id))
      ) {
        throw new BadRequestException(
          'bannerIds must list every banner of the store exactly once',
        );
      }
      for (const [position, id] of ids.entries()) {
        await this.banners.update(tx, tenant.storeId, id, { position });
      }
      await this.audit.recordStoreUser(tx, tenant, 'banner.reorder');
      return this.banners.list(tx, tenant.storeId);
    });
  }

  async remove(tenant: TenantContext, id: string): Promise<void> {
    const imageUrl = await this.tenants.run(
      { storeId: tenant.storeId },
      async (tx) => {
        const banner = await this.banners.find(tx, tenant.storeId, id);
        if (!banner) throw new NotFoundException(BANNER_NOT_FOUND);
        await this.banners.delete(tx, tenant.storeId, id);
        // Keep the positions without a gap.
        const rest = await this.banners.list(tx, tenant.storeId);
        for (const [position, other] of rest.entries()) {
          if (other.position !== position) {
            await this.banners.update(tx, tenant.storeId, other.id, {
              position,
            });
          }
        }
        await this.audit.recordStoreUser(tx, tenant, 'banner.delete', {
          type: 'banner',
          id,
        });
        return banner.imageUrl;
      },
    );
    await this.discardUrl(imageUrl);
  }

  /** The key comes from ids the server controls, never from the file name. */
  private async store(tenant: TenantContext, data: Buffer): Promise<string> {
    const image = detectImage(data);
    const key = `stores/${tenant.storeId}/banners/${randomUUID()}.${image.extension}`;
    await this.storage.put(key, data, image.contentType);
    return key;
  }

  private async discardUrl(url: string): Promise<void> {
    const key = this.storage.keyFor(url);
    if (key) await this.discard(key);
  }

  private async discard(key: string): Promise<void> {
    await this.storage.delete(key).catch((cause: unknown) => {
      this.logger.warn(`Could not remove file ${key}: ${String(cause)}`);
    });
  }
}
