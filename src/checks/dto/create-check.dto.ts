import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateCheckDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'name is required.' })
  @MaxLength(64, { message: 'name must be 64 characters or fewer.' })
  name!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(8, { message: 'url is required.' })
  url!: string;

  @IsOptional()
  @IsIn(['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'], {
    message: 'method must be GET, HEAD, OPTIONS, POST, PUT, PATCH, or DELETE.',
  })
  method?: 'GET' | 'HEAD' | 'OPTIONS' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(599)
  expectedStatus?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([60, 300, 900, 3600], { message: 'interval must be 60, 300, 900, or 3600 seconds.' })
  intervalSeconds?: number;

  @IsOptional()
  @IsObject()
  headers?: Record<string, string>;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(4096, { message: 'body must be 4096 characters or fewer.' })
  body?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(64, { message: 'expectHeader must be 64 characters or fewer.' })
  expectHeader?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(256, { message: 'expectValue must be 256 characters or fewer.' })
  expectValue?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(128, { message: 'expectJsonPath must be 128 characters or fewer.' })
  expectJsonPath?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(256, { message: 'expectJsonValue must be 256 characters or fewer.' })
  expectJsonValue?: string;
}
