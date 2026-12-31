import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { SLUG_FORMAT } from '../../../../common/http/slugify.js';

// Largest price in cents that fits a 32-bit integer column.
export const MAX_CENTS = 2_000_000_000;

export class CreateProductDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({ description: 'Defaults to a slug made from the name' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(SLUG_FORMAT, {
    message: 'slug must be lowercase letters, digits and hyphens',
  })
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  brand?: string;

  @ApiPropertyOptional({ description: 'Base SKU, unique in the store' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  sku?: string;

  @ApiPropertyOptional({ enum: ['NEW', 'USED'], default: 'NEW' })
  @IsOptional()
  @IsIn(['NEW', 'USED'])
  condition?: 'NEW' | 'USED';

  @ApiPropertyOptional({ example: '12 meses' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  warranty?: string;

  @ApiPropertyOptional({ description: 'Price in cents', minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTS)
  priceCents?: number;

  @ApiPropertyOptional({ description: 'Sold on request: no price is shown' })
  @IsOptional()
  @IsBoolean()
  priceOnRequest?: boolean;

  @ApiPropertyOptional({
    description: 'Original price in cents, never below the price',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTS)
  compareAtPriceCents?: number;

  @ApiPropertyOptional({
    description: 'Free fields: technical specs, olfactory notes, material...',
    example: { notas_de_topo: 'bergamota' },
  })
  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  categoryIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;
}

export class UpdateProductDto extends PartialType(CreateProductDto) {}

export const PRODUCT_STATUSES = ['DRAFT', 'ACTIVE', 'HIDDEN'] as const;

export class ChangeProductStatusDto {
  @ApiProperty({ enum: PRODUCT_STATUSES })
  @IsIn(PRODUCT_STATUSES)
  status!: (typeof PRODUCT_STATUSES)[number];
}
