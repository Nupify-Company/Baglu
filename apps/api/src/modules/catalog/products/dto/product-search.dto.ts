import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  PaginationQueryDto,
  queryBoolean,
} from '../../../../common/http/pagination.js';
import { MAX_CENTS } from './product.dto.js';

export const PRODUCT_SORTS = ['createdAt', 'name', 'price'] as const;

const toArray = ({ value }: { value: unknown }): unknown =>
  value === undefined ? undefined : Array.isArray(value) ? value : [value];

/** Search and filters shared by the admin list and the public storefront. */
export class ProductSearchDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Matches the name, brand or SKU' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ description: 'Exact brand, case-insensitive' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  brand?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_CENTS)
  minPriceCents?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_CENTS)
  maxPriceCents?: number;

  @ApiPropertyOptional({ description: 'Has an active variant in stock' })
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  available?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  featured?: boolean;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Repeatable "Group:Value", e.g. option=Cor:Azul&option=Tamanho:38',
  })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Matches(/^[^:]{1,60}:.{1,60}$/, {
    each: true,
    message: 'option must look like Group:Value',
  })
  option?: string[];

  @ApiPropertyOptional({ enum: PRODUCT_SORTS, default: 'createdAt' })
  @IsOptional()
  @IsIn(PRODUCT_SORTS)
  sort: (typeof PRODUCT_SORTS)[number] = 'createdAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'desc';
}
