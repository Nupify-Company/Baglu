import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export const MAX_BANNERS = 10;

// Only http(s) links: a stored javascript: or data: URL would reach shoppers' browsers.
const HTTP_URL = { protocols: ['http', 'https'], require_protocol: true };
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
// An empty form field means "nothing".
const blankToNull = ({ value }: { value: unknown }): unknown => {
  const text = typeof value === 'string' ? value.trim() : value;
  return text === '' ? null : text;
};

/** The text fields sent next to the image when a banner is created. */
export class CreateBannerDto {
  @ApiPropertyOptional({ maxLength: 150 })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(blankToNull)
  @IsString()
  @MaxLength(150)
  title?: string | null;

  @ApiPropertyOptional({ description: 'Where a click leads (http or https)' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(blankToNull)
  @IsUrl(HTTP_URL)
  @MaxLength(500)
  targetUrl?: string | null;
}

export class UpdateBannerDto {
  @ApiPropertyOptional({ nullable: true, maxLength: 150 })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(150)
  title?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsUrl(HTTP_URL)
  @MaxLength(500)
  targetUrl?: string | null;

  @ApiPropertyOptional({ description: 'False hides it from the storefront' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReorderBannersDto {
  @ApiProperty({
    type: [String],
    description: 'Every banner, in the new order',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BANNERS)
  @IsUUID('all', { each: true })
  bannerIds!: string[];
}
