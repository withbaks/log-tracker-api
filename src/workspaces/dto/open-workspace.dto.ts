import { Transform } from 'class-transformer';
import { IsString, MinLength } from 'class-validator';

export class OpenWorkspaceDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'workspaceId is required.' })
  workspaceId!: string;

  @IsString()
  @MinLength(1, { message: 'apiKey is required.' })
  apiKey!: string;
}
