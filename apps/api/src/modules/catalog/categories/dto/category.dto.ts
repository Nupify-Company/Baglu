import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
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
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  PaginationQueryDto,
  queryBoolean,
} from '../../../../common/http/pagination.js';
import { SLUG_FORMAT } from '../../../../common/http/slugify.js';

export class SuggestedOptionGroupDto {
  @ApiProperty({ maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ enum: ['GENERIC', 'SIZE_BR'] })
  @IsIn(['GENERIC', 'SIZE_BR'])
  kind!: 'GENERIC' | 'SIZE_BR';

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(60, { each: true })
  values!: string[];
}

export class AttributeFieldDto {
  @ApiProperty({ example: 'notas_de_topo' })
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{0,39}$/, {
    message: 'key must be lowercase letters, digits and underscores',
  })
  key!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  label!: string;

  @ApiProperty({ enum: ['text', 'number', 'boolean'] })
  @IsIn(['text', 'number', 'boolean'])
  type!: 'text' | 'number' | 'boolean';
}

export class CreateCategoryDto {
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ description: 'Defaults to a slug made from the name' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(SLUG_FORMAT, {
    message: 'slug must be lowercase letters, digits and hyphens',
  })
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  position?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ type: [SuggestedOptionGroupDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SuggestedOptionGroupDto)
  suggestedOptionGroups?: SuggestedOptionGroupDto[];

  @ApiPropertyOptional({ type: [AttributeFieldDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => AttributeFieldDto)
  attributeFields?: AttributeFieldDto[];
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}

export const CATEGORY_SORTS = ['position', 'name', 'createdAt'] as const;

export class ListCategoriesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Matches the name, case-insensitively' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(queryBoolean)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: CATEGORY_SORTS, default: 'position' })
  @IsOptional()
  @IsIn(CATEGORY_SORTS)
  sort: (typeof CATEGORY_SORTS)[number] = 'position';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'asc';
}
