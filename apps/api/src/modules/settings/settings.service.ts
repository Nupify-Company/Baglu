import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../tenancy/tenant-database.service.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import type { UpdateHoursDto, UpdateSettingsDto } from './dto/settings.dto.js';
import {
  type OpeningDay,
  type SettingChanges,
  SettingsRepository,
  type StoreChanges,
  type StoreSettings,
} from './repositories/settings.repository.js';

export type { StoreSettings };

export const TIMEZONE = 'America/Sao_Paulo';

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
    private readonly settings: SettingsRepository,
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
      const storeChanges: StoreChanges = {};
      if (dto.name !== undefined) storeChanges.name = dto.name;
      if (dto.email !== undefined) storeChanges.email = dto.email;
      if (dto.phone !== undefined) storeChanges.phone = dto.phone;
      if (Object.keys(storeChanges).length > 0) {
        await this.settings.updateStore(tx, tenant.storeId, storeChanges);
      }
      const settingChanges: Record<string, unknown> = {};
      for (const field of SETTINGS_FIELDS) {
        if (dto[field] !== undefined) settingChanges[field] = dto[field];
      }
      if (Object.keys(settingChanges).length > 0) {
        await this.settings.saveSettings(
          tx,
          tenant.storeId,
          settingChanges as SettingChanges,
        );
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
      const days = await this.settings.findHours(tx, tenant.storeId);
      return { timezone: TIMEZONE, days: days ?? defaultHours() };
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
      await this.settings.saveHours(tx, tenant.storeId, days);
      await this.audit.recordStoreUser(tx, tenant, 'settings.hours');
      return { timezone: TIMEZONE, days };
    });
  }

  private async load(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<StoreSettings> {
    const found = await this.settings.find(tx, storeId);
    if (!found) throw new NotFoundException('Store not found');
    return found;
  }
}
