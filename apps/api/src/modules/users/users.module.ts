import { Module } from '@nestjs/common';
import { DrizzleUsersRepository } from './repositories/drizzle-users.repository.js';
import { UsersRepository } from './repositories/users.repository.js';

@Module({
  providers: [{ provide: UsersRepository, useClass: DrizzleUsersRepository }],
  exports: [UsersRepository],
})
export class UsersModule {}
