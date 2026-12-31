import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_STOCK_QUANTITY } from '../stock.service.js';

export const MANUAL_MOVEMENT_TYPES = ['IN', 'OUT', 'ADJUSTMENT'] as const;

export class CreateStockMovementDto {
  @ApiProperty({
    enum: MANUAL_MOVEMENT_TYPES,
    description:
      'IN adds units, OUT removes them, ADJUSTMENT sets the counted quantity',
  })
  @IsIn(MANUAL_MOVEMENT_TYPES)
  type!: (typeof MANUAL_MOVEMENT_TYPES)[number];

  @ApiPropertyOptional({ minimum: 1, description: 'Required for IN and OUT' })
  @ValidateIf((o: CreateStockMovementDto) => o.type !== 'ADJUSTMENT')
  @IsInt()
  @Min(1)
  @Max(MAX_STOCK_QUANTITY)
  quantity?: number;

  @ApiPropertyOptional({ minimum: 0, description: 'Required for ADJUSTMENT' })
  @ValidateIf((o: CreateStockMovementDto) => o.type === 'ADJUSTMENT')
  @IsInt()
  @Min(0)
  @Max(MAX_STOCK_QUANTITY)
  targetQuantity?: number;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
