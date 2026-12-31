import type { OpeningDay } from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';

export type { OpeningDay };

export interface StoreSettings {
  name: string;
  slug: string;
  email: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  instagramUrl: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  accentColor: string | null;
  backgroundColor: string | null;
  textColor: string | null;
  description: string | null;
  deliveryInfo: string | null;
  paymentMethods: string[];
  updatedAt: Date;
}

/** Fields that live on the store itself. */
export interface StoreChanges {
  name?: string;
  email?: string | null;
  phone?: string | null;
}

/** Fields of the store's public settings. */
export type SettingChanges = Partial<
  Omit<StoreSettings, 'name' | 'slug' | 'email' | 'phone' | 'updatedAt'>
>;

/** Where a store's identity, branding and opening hours are kept. */
export abstract class SettingsRepository {
  abstract find(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<StoreSettings | undefined>;

  abstract updateStore(
    tx: TenantTransaction,
    storeId: string,
    changes: StoreChanges,
  ): Promise<void>;

  /** Creates the settings row on first use. */
  abstract saveSettings(
    tx: TenantTransaction,
    storeId: string,
    changes: SettingChanges,
  ): Promise<void>;

  /** Null until the owner sets the hours. */
  abstract findHours(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<OpeningDay[] | null>;

  abstract saveHours(
    tx: TenantTransaction,
    storeId: string,
    days: OpeningDay[],
  ): Promise<void>;
}
