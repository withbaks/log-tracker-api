import { Transform } from 'class-transformer';
import { IsString, MinLength } from 'class-validator';

export class OpenOrganizationDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'organizationId is required.' })
  organizationId!: string;

  @IsString()
  @MinLength(1, { message: 'accessKey is required.' })
  accessKey!: string;
}
