import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/http/pagination.js';

export class ListStockMovementsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Only movements of this variant' })
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @ApiPropertyOptional({ description: 'Only movements of this product' })
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional({ enum: ['IN', 'OUT', 'ADJUSTMENT', 'RETURN'] })
  @IsOptional()
  @IsIn(['IN', 'OUT', 'ADJUSTMENT', 'RETURN'])
  type?: 'IN' | 'OUT' | 'ADJUSTMENT' | 'RETURN';

  @ApiPropertyOptional({ description: 'ISO date, inclusive' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ description: 'ISO date, exclusive' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}
