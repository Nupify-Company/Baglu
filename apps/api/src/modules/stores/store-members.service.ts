import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PasswordResetService } from '../auth/password-reset.service.js';
import { PasswordService } from '../auth/password.service.js';
import { canManageRole } from '../tenancy/permissions.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../tenancy/tenant-database.service.js';
import type { MemberRole, TenantContext } from '../tenancy/tenant.guard.js';
import { AuditService } from '../audit/audit.service.js';
import { UsersRepository } from '../users/repositories/users.repository.js';
import {
  MembersRepository,
  type StoreMember,
} from './repositories/members.repository.js';

export type { StoreMember };

export const LAST_OWNER_MESSAGE = 'A store must keep at least one owner';
export const NOT_ALLOWED_MESSAGE = 'Insufficient permissions';

@Injectable()
export class StoreMembersService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly members: MembersRepository,
    private readonly users: UsersRepository,
    private readonly passwords: PasswordService,
    private readonly passwordReset: PasswordResetService,
    private readonly audit: AuditService,
  ) {}

  /** Every query names the store itself: the scope is a second line of defence. */
  list(actor: TenantContext): Promise<StoreMember[]> {
    return this.tenants.run({ storeId: actor.storeId }, (tx) =>
      this.members.list(tx, actor.storeId),
    );
  }

  async add(
    actor: TenantContext,
    input: { email: string; name?: string; role: MemberRole },
  ): Promise<StoreMember> {
    // A member can only create roles they are allowed to manage.
    if (!canManageRole(actor.role, input.role)) {
      throw new ForbiddenException(NOT_ALLOWED_MESSAGE);
    }
    const email = input.email.trim().toLowerCase();
    const unusablePasswordHash = await this.passwords.hash(
      randomBytes(32).toString('base64url'),
    );

    const { member, invited } = await this.tenants.run(
      { storeId: actor.storeId },
      async (tx) => {
        const user = await this.users.findOrCreate(tx, {
          name: input.name?.trim() || '',
          email,
          unusablePasswordHash,
        });
        if (user.created && !input.name?.trim()) {
          // Rolled back with the transaction: no half-created account.
          throw new BadRequestException(
            'name is required when the email has no account yet',
          );
        }
        if (await this.members.exists(tx, actor.storeId, user.id)) {
          throw new ConflictException('User is already a member');
        }
        await this.members.add(tx, actor.storeId, user.id, input.role);
        await this.audit.recordStoreUser(
          tx,
          actor,
          'member.add',
          { type: 'user', id: user.id },
          { role: input.role, newAccount: user.created },
        );
        const members = await this.members.list(tx, actor.storeId);
        return {
          member: members.find((m) => m.userId === user.id)!,
          invited: user.created,
        };
      },
    );

    // After commit: a new account chooses its own password through a reset link.
    if (invited) await this.passwordReset.request(email);
    return member;
  }

  changeRole(
    actor: TenantContext,
    targetUserId: string,
    newRole: MemberRole,
  ): Promise<StoreMember> {
    if (targetUserId === actor.userId) {
      throw new BadRequestException('You cannot change your own role');
    }
    return this.tenants.run({ storeId: actor.storeId }, async (tx) => {
      const target = await this.lockTarget(tx, actor, targetUserId);
      // The actor must outrank both the current and the requested role.
      if (
        !canManageRole(actor.role, target.role) ||
        !canManageRole(actor.role, newRole)
      ) {
        throw new ForbiddenException(NOT_ALLOWED_MESSAGE);
      }
      if (target.role === 'OWNER' && newRole !== 'OWNER') {
        await this.assertAnotherOwner(tx, actor.storeId, targetUserId);
      }
      await this.members.setRole(tx, actor.storeId, targetUserId, newRole);
      await this.audit.recordStoreUser(
        tx,
        actor,
        'member.change_role',
        { type: 'user', id: targetUserId },
        { from: target.role, to: newRole },
      );
      const members = await this.members.list(tx, actor.storeId);
      return members.find((m) => m.userId === targetUserId)!;
    });
  }

  remove(actor: TenantContext, targetUserId: string): Promise<void> {
    return this.tenants.run({ storeId: actor.storeId }, async (tx) => {
      const target = await this.lockTarget(tx, actor, targetUserId);
      const leaving = targetUserId === actor.userId;
      if (!leaving && !canManageRole(actor.role, target.role)) {
        throw new ForbiddenException(NOT_ALLOWED_MESSAGE);
      }
      if (target.role === 'OWNER') {
        await this.assertAnotherOwner(tx, actor.storeId, targetUserId);
      }
      await this.members.remove(tx, actor.storeId, targetUserId);
      await this.audit.recordStoreUser(
        tx,
        actor,
        leaving ? 'member.leave' : 'member.remove',
        { type: 'user', id: targetUserId },
        { role: target.role },
      );
    });
  }

  /** Locks the target row; 404 when they are not a member of this store. */
  private async lockTarget(
    tx: TenantTransaction,
    actor: TenantContext,
    targetUserId: string,
  ): Promise<{ role: MemberRole }> {
    const role = await this.members.findRoleForUpdate(
      tx,
      actor.storeId,
      targetUserId,
    );
    if (!role) throw new NotFoundException('Member not found');
    return { role };
  }

  /** Locks every owner row, so two concurrent demotions cannot both succeed. */
  private async assertAnotherOwner(
    tx: TenantTransaction,
    storeId: string,
    leavingUserId: string,
  ): Promise<void> {
    const owners = await this.members.lockOwnerIds(tx, storeId);
    if (!owners.some((userId) => userId !== leavingUserId)) {
      throw new ConflictException(LAST_OWNER_MESSAGE);
    }
  }
}
