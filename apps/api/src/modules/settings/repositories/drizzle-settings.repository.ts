import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import {
  type OpeningDay,
  storeSettings,
  stores,
} from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import {
  type SettingChanges,
  SettingsRepository,
  type StoreChanges,
  type StoreSettings,
} from './settings.repository.js';

@Injectable()
export class DrizzleSettingsRepository extends SettingsRepository {
  async find(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<StoreSettings | undefined> {
    const [store] = await tx
      .select()
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    if (!store) return undefined;
    const [settings] = await tx
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.storeId, storeId))
      .limit(1);
    return {
      name: store.name,
      slug: store.slug,
      email: store.email,
      phone: store.phone,
      whatsappNumber: settings?.whatsappNumber ?? null,
      instagramUrl: settings?.instagramUrl ?? null,
      logoUrl: settings?.logoUrl ?? null,
      faviconUrl: settings?.faviconUrl ?? null,
      primaryColor: settings?.primaryColor ?? null,
      secondaryColor: settings?.secondaryColor ?? null,
      accentColor: settings?.accentColor ?? null,
      backgroundColor: settings?.backgroundColor ?? null,
      textColor: settings?.textColor ?? null,
      description: settings?.description ?? null,
      deliveryInfo: settings?.deliveryInfo ?? null,
      paymentMethods: settings?.paymentMethods ?? [],
      updatedAt: settings?.updatedAt ?? store.updatedAt,
    };
  }

  async updateStore(
    tx: TenantTransaction,
    storeId: string,
    changes: StoreChanges,
  ): Promise<void> {
    await tx
      .update(stores)
      .set({ ...changes, updatedAt: sql`now()` })
      .where(eq(stores.id, storeId));
  }

  async saveSettings(
    tx: TenantTransaction,
    storeId: string,
    changes: SettingChanges,
  ): Promise<void> {
    await tx
      .insert(storeSettings)
      .values({ storeId, ...changes })
      .onConflictDoUpdate({
        target: storeSettings.storeId,
        set: { ...changes, updatedAt: sql`now()` },
      });
  }

  async findHours(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<OpeningDay[] | null> {
    const [row] = await tx
      .select({ hours: storeSettings.openingHours })
      .from(storeSettings)
      .where(eq(storeSettings.storeId, storeId))
      .limit(1);
    return row?.hours ?? null;
  }

  async saveHours(
    tx: TenantTransaction,
    storeId: string,
    days: OpeningDay[],
  ): Promise<void> {
    await tx
      .insert(storeSettings)
      .values({ storeId, openingHours: days })
      .onConflictDoUpdate({
        target: storeSettings.storeId,
        set: { openingHours: days, updatedAt: sql`now()` },
      });
  }
}
