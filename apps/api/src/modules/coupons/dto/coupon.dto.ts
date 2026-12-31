import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  PaginationQueryDto,
  queryBoolean,
} from '../../../common/http/pagination.js';

const upper = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export const COUPON_TYPES = ['PERCENT', 'FIXED'] as const;
export type CouponKind = (typeof COUPON_TYPES)[number];
export const COUPON_CODE = /^[A-Z0-9_-]{3,40}$/;
export const MAX_FIXED_CENTS = 100_000_000;

export class CreateCouponDto {
  @ApiProperty({
    example: 'BEMVINDO10',
    description: 'Letters, digits, - and _; stored in upper case',
  })
  @Transform(upper)
  @Matches(COUPON_CODE, {
    message: 'code must have 3 to 40 letters, digits, - or _',
  })
  code!: string;

  @ApiProperty({ enum: COUPON_TYPES })
  @IsIn(COUPON_TYPES)
  type!: CouponKind;

  @ApiProperty({ description: 'PERCENT: 1 to 100. FIXED: amount in cents.' })
  @IsInt()
  @Min(1)
  @Max(MAX_FIXED_CENTS)
  value!: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Date)
  @IsDate()
  expiresAt?: Date | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Null or absent: unlimited',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxUses?: number | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** The code and the kind of discount never change; make a new coupon instead. */
export class UpdateCouponDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_FIXED_CENTS)
  value?: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Date)
  @IsDate()
  expiresAt?: Date | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxUses?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListCouponsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  active?: boolean;
}
