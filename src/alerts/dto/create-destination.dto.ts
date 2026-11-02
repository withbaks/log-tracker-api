import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MinLength, ValidateIf } from 'class-validator';

export class CreateDestinationDto {
  @IsIn(['discord', 'slack', 'whatsapp'], {
    message: 'kind must be discord, slack, or whatsapp.',
  })
  kind!: 'discord' | 'slack' | 'whatsapp';

  @ValidateIf((body: CreateDestinationDto) => body.kind !== 'whatsapp')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(12, { message: 'url is required.' })
  url?: string;

  @ValidateIf((body: CreateDestinationDto) => body.kind === 'whatsapp')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(5, { message: 'phoneNumberId is required.' })
  phoneNumberId?: string;

  @ValidateIf((body: CreateDestinationDto) => body.kind === 'whatsapp')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(20, { message: 'accessToken is required.' })
  accessToken?: string;

  @ValidateIf((body: CreateDestinationDto) => body.kind === 'whatsapp')
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(8, { message: 'recipient is required.' })
  recipient?: string;
}
