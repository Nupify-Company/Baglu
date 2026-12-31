import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Page } from '../../common/http/pagination.js';
import { AuditService } from '../audit/audit.service.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../tenancy/tenant-database.service.js';
import type {
  ListPlatformProductsQueryDto,
  ListPlatformStoresQueryDto,
} from './dto/platform.dto.js';
import type { PlatformPrincipal } from './platform-session.service.js';
import {
  type PlatformProduct,
  type PlatformStore,
  PlatformStoresRepository,
  type StoreCounts,
} from './repositories/platform-stores.repository.js';

export type { PlatformProduct, PlatformStore };
import { ErrorTracker } from '../observability/error-tracker.js';

export const STORE_NOT_FOUND = 'Store not found';

export interface StoreHealth extends StoreCounts {
  errors: { last24Hours: number; lastAt: Date | null; note: string };
}

@Injectable()
export class PlatformStoresService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly stores: PlatformStoresRepository,
    private readonly audit: AuditService,
    private readonly errors: ErrorTracker,
  ) {}

  list(
    admin: PlatformPrincipal,
    query: ListPlatformStoresQueryDto,
  ): Promise<Page<PlatformStore>> {
    return this.run(admin, (tx) => this.stores.list(tx, query));
  }

  get(
    admin: PlatformPrincipal,
    id: string,
  ): Promise<PlatformStore & { health: StoreHealth }> {
    return this.run(admin, async (tx) => {
      const store = await this.find(tx, id);
      return { ...store, health: await this.health(tx, id) };
    });
  }

  suspend(admin: PlatformPrincipal, id: string, reason: string) {
    return this.setStatus(
      admin,
      id,
      'SUSPENDED',
      'platform.store.suspend',
      reason,
    );
  }

  reactivate(admin: PlatformPrincipal, id: string, reason: string) {
    return this.setStatus(
      admin,
      id,
      'ACTIVE',
      'platform.store.reactivate',
      reason,
    );
  }

  changePlan(admin: PlatformPrincipal, id: string, plan: string) {
    return this.run(admin, async (tx) => {
      const before = await this.find(tx, id);
      await this.stores.setPlan(tx, id, plan);
      await this.record(tx, admin, id, 'platform.store.plan', {
        from: before.plan,
        to: plan,
      });
      return this.find(tx, id);
    });
  }

  listProducts(
    admin: PlatformPrincipal,
    storeId: string,
    query: ListPlatformProductsQueryDto,
  ) {
    return this.run(admin, async (tx) => {
      await this.find(tx, storeId);
      return this.stores.listProducts(tx, storeId, query);
    });
  }

  /** Takes a product off the storefront and stops the store from putting it back. */
  moderate(
    admin: PlatformPrincipal,
    storeId: string,
    productId: string,
    hold: boolean,
    reason: string,
  ) {
    return this.run(admin, async (tx) => {
      await this.find(tx, storeId);
      const product = await this.stores.lockProductForModeration(
        tx,
        storeId,
        productId,
      );
      if (!product) throw new NotFoundException('Product not found');
      if (product.hold === hold) {
        throw new ConflictException(
          hold
            ? 'The product is already taken down'
            : 'The product is not taken down',
        );
      }
      await this.stores.setModerationHold(tx, storeId, productId, hold);
      await this.record(
        tx,
        admin,
        storeId,
        hold ? 'platform.product.take_down' : 'platform.product.release',
        { reason, previousStatus: product.status },
        { type: 'product', id: productId },
      );
    });
  }

  // ---- impersonation: read-only, time-boxed, on record ----------------------

  startImpersonation(
    admin: PlatformPrincipal,
    storeId: string,
    reason: string,
    minutes: number,
  ) {
    return this.run(admin, async (tx) => {
      await this.find(tx, storeId);
      const expiresAt = new Date(Date.now() + minutes * 60_000);
      const impersonationId = await this.stores.startImpersonation(tx, {
        adminId: admin.adminId,
        storeId,
        reason,
        expiresAt,
      });
      await this.record(
        tx,
        admin,
        storeId,
        'platform.impersonation.start',
        { reason, minutes },
        { type: 'impersonation', id: impersonationId },
      );
      return { id: impersonationId, storeId, expiresAt };
    });
  }

  endImpersonation(admin: PlatformPrincipal, id: string) {
    return this.run(admin, async (tx) => {
      const storeId = await this.stores.endImpersonation(tx, id, admin.adminId);
      if (!storeId) throw new NotFoundException('Impersonation not found');
      await this.record(
        tx,
        admin,
        storeId,
        'platform.impersonation.end',
        {},
        {
          type: 'impersonation',
          id,
        },
      );
    });
  }

  // ---- internals -----------------------------------------------------------

  private async setStatus(
    admin: PlatformPrincipal,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
    action: string,
    reason: string,
  ) {
    return this.run(admin, async (tx) => {
      const current = await this.stores.lockStatus(tx, id);
      if (!current) throw new NotFoundException(STORE_NOT_FOUND);
      if (current === status) {
        throw new ConflictException(
          status === 'SUSPENDED'
            ? 'The store is already suspended'
            : 'The store is already active',
        );
      }
      if (status === 'ACTIVE' && current !== 'SUSPENDED') {
        throw new ConflictException(
          'Only a suspended store can be reactivated',
        );
      }
      await this.stores.setStatus(tx, id, status);
      await this.record(tx, admin, id, action, {
        reason,
        from: current,
      });
      return this.find(tx, id);
    });
  }

  private async find(
    tx: TenantTransaction,
    id: string,
  ): Promise<PlatformStore> {
    const store = await this.stores.find(tx, id);
    if (!store) throw new NotFoundException(STORE_NOT_FOUND);
    return store;
  }

  private async health(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<StoreHealth> {
    const counts = await this.stores.counts(tx, storeId);
    const errors = await this.errors.summary(storeId);
    return {
      ...counts,
      errors: {
        last24Hours: errors.last24Hours,
        lastAt: errors.lastAt,
        note: 'Counted by this server process since it started',
      },
    };
  }

  private record(
    tx: TenantTransaction,
    admin: PlatformPrincipal,
    storeId: string,
    action: string,
    metadata: Record<string, unknown>,
    target: { type: string; id: string } = { type: 'store', id: storeId },
  ) {
    return this.audit.record(tx, {
      actor: { type: 'PLATFORM_ADMIN', id: admin.adminId, label: admin.email },
      storeId,
      action,
      target,
      metadata,
    });
  }

  private run<T>(
    admin: PlatformPrincipal,
    work: (tx: TenantTransaction) => Promise<T>,
  ) {
    return this.tenants.run({ platformAdminId: admin.adminId }, work);
  }
}
