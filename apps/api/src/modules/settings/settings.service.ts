import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import {
  type OpeningDay,
  storeSettings,
  stores,
} from '../../database/schema/index.js';
import { AuditService } from '../audit/audit.service.js';
import { TenantDatabase } from '../tenancy/tenant-database.service.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import type { UpdateHoursDto, UpdateSettingsDto } from './dto/settings.dto.js';

export const TIMEZONE = 'America/Sao_Paulo';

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

export interface OpeningHours {
  timezone: string;
  days: OpeningDay[];
}

const SETTINGS_FIELDS = [
  'whatsappNumber',
  'instagramUrl',
  'logoUrl',
  'faviconUrl',
  'primaryColor',
  'secondaryColor',
  'accentColor',
  'backgroundColor',
  'textColor',
  'description',
  'deliveryInfo',
  'paymentMethods',
] as const;

/** Closed on every day until the owner sets it, so nothing is claimed by default. */
export const defaultHours = (): OpeningDay[] =>
  Array.from({ length: 7 }, (_, day) => ({
    day,
    closed: true,
    opensAt: null,
    closesAt: null,
  }));

/** Validates the week and returns it ordered by weekday. */
export function normalizeHours(input: UpdateHoursDto['days']): OpeningDay[] {
  const seen = new Set<number>();
  const days = input.map((entry) => {
    if (seen.has(entry.day)) {
      throw new BadRequestException(`Weekday ${entry.day} appears twice`);
    }
    seen.add(entry.day);
    if (entry.closed) {
      if (entry.opensAt || entry.closesAt) {
        throw new BadRequestException(
          `Weekday ${entry.day} is closed and must not have times`,
        );
      }
      return { day: entry.day, closed: true, opensAt: null, closesAt: null };
    }
    if (!entry.opensAt || !entry.closesAt) {
      throw new BadRequestException(
        `Weekday ${entry.day} needs opensAt and closesAt, or closed: true`,
      );
    }
    if (entry.opensAt >= entry.closesAt) {
      throw new BadRequestException(
        `Weekday ${entry.day}: opensAt must be before closesAt`,
      );
    }
    return {
      day: entry.day,
      closed: false,
      opensAt: entry.opensAt,
      closesAt: entry.closesAt,
    };
  });
  return days.sort((a, b) => a.day - b.day);
}

@Injectable()
export class SettingsService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly audit: AuditService,
  ) {}

  get(tenant: TenantContext): Promise<StoreSettings> {
    return this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.load(tx, tenant.storeId),
    );
  }

  async update(
    tenant: TenantContext,
    dto: UpdateSettingsDto,
  ): Promise<StoreSettings> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const storeChanges: Partial<typeof stores.$inferInsert> = {};
      if (dto.name !== undefined) storeChanges.name = dto.name;
      if (dto.email !== undefined) storeChanges.email = dto.email;
      if (dto.phone !== undefined) storeChanges.phone = dto.phone;
      if (Object.keys(storeChanges).length > 0) {
        await tx
          .update(stores)
          .set({ ...storeChanges, updatedAt: sql`now()` })
          .where(eq(stores.id, tenant.storeId));
      }
      const settingChanges: Record<string, unknown> = {};
      for (const field of SETTINGS_FIELDS) {
        if (dto[field] !== undefined) settingChanges[field] = dto[field];
      }
      if (Object.keys(settingChanges).length > 0) {
        await tx
          .insert(storeSettings)
          .values({ storeId: tenant.storeId, ...settingChanges })
          .onConflictDoUpdate({
            target: storeSettings.storeId,
            set: { ...settingChanges, updatedAt: sql`now()` },
          });
      }
      // Only the names of the fields: values may be personal or large.
      await this.audit.recordStoreUser(
        tx,
        tenant,
        'settings.update',
        undefined,
        {
          fields: Object.keys(dto)
            .filter((key) => dto[key as keyof UpdateSettingsDto] !== undefined)
            .sort(),
        },
      );
      return this.load(tx, tenant.storeId);
    });
  }

  async getHours(tenant: TenantContext): Promise<OpeningHours> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const [row] = await tx
        .select({ hours: storeSettings.openingHours })
        .from(storeSettings)
        .where(eq(storeSettings.storeId, tenant.storeId))
        .limit(1);
      return { timezone: TIMEZONE, days: row?.hours ?? defaultHours() };
    });
  }

  async setHours(
    tenant: TenantContext,
    dto: UpdateHoursDto,
  ): Promise<OpeningHours> {
    const days = normalizeHours(dto.days);
    if (days.length !== 7) {
      throw new BadRequestException('Send exactly one entry per weekday');
    }
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await tx
        .insert(storeSettings)
        .values({ storeId: tenant.storeId, openingHours: days })
        .onConflictDoUpdate({
          target: storeSettings.storeId,
          set: { openingHours: days, updatedAt: sql`now()` },
        });
      await this.audit.recordStoreUser(tx, tenant, 'settings.hours');
      return { timezone: TIMEZONE, days };
    });
  }

  private async load(
    tx: Parameters<Parameters<TenantDatabase['run']>[1]>[0],
    storeId: string,
  ): Promise<StoreSettings> {
    const [store] = await tx
      .select()
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    if (!store) throw new NotFoundException('Store not found');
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
}
