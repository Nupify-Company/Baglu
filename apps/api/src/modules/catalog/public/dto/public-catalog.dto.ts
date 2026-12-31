import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { SLUG_FORMAT } from '../../../../common/http/slugify.js';
import { ProductSearchDto } from '../../products/dto/product-search.dto.js';

export class PublicProductsQueryDto extends ProductSearchDto {
  @ApiPropertyOptional({ description: 'Slug of a category' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(SLUG_FORMAT)
  category?: string;
}
