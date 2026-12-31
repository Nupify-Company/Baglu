import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
// Only http(s) links: a stored javascript: or data: URL would reach shoppers' browsers.
const HTTP_URL = { protocols: ['http', 'https'], require_protocol: true };
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Every field is optional; null clears a nullable one. */
export class UpdateSettingsDto {
  @ApiPropertyOptional({ maxLength: 150 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsEmail()
  @MaxLength(255)
  email?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Digits only, 10-13' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @Matches(/^\d{10,13}$/, { message: 'phone must have 10 to 13 digits' })
  phone?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Digits only, with country code',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @Matches(/^\d{12,13}$/, {
    message: 'whatsappNumber must be digits only, country code included',
  })
  whatsappNumber?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsUrl(HTTP_URL)
  @MaxLength(500)
  instagramUrl?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsUrl(HTTP_URL)
  @MaxLength(500)
  logoUrl?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsUrl(HTTP_URL)
  @MaxLength(500)
  faviconUrl?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '#1A1A1A' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Matches(HEX_COLOR, { message: 'primaryColor must look like #RRGGBB' })
  primaryColor?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Matches(HEX_COLOR, { message: 'secondaryColor must look like #RRGGBB' })
  secondaryColor?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Matches(HEX_COLOR, { message: 'accentColor must look like #RRGGBB' })
  accentColor?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Matches(HEX_COLOR, { message: 'backgroundColor must look like #RRGGBB' })
  backgroundColor?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Matches(HEX_COLOR, { message: 'textColor must look like #RRGGBB' })
  textColor?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 2000 })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 2000 })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  deliveryInfo?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'e.g. Pix, Cartão de crédito',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(15)
  @Transform(({ value }) =>
    Array.isArray(value)
      ? value.map((item: unknown) =>
          typeof item === 'string' ? item.trim() : item,
        )
      : value,
  )
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(40, { each: true })
  paymentMethods?: string[];
}

export class OpeningDayDto {
  @ApiPropertyOptional({ minimum: 0, maximum: 6, description: '0 = Sunday' })
  @IsInt()
  @Min(0)
  @Max(6)
  day!: number;

  @IsBoolean()
  closed!: boolean;

  @ApiPropertyOptional({ nullable: true, example: '09:00' })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'use HH:MM, 00:00 to 23:59',
  })
  opensAt?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '18:00' })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'use HH:MM, 00:00 to 23:59',
  })
  closesAt?: string | null;
}

export class UpdateHoursDto {
  @ApiPropertyOptional({
    type: [OpeningDayDto],
    description: 'Exactly one entry per weekday',
  })
  @IsArray()
  @ArrayMinSize(7)
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => OpeningDayDto)
  days!: OpeningDayDto[];
}
