import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'email must be a valid email address.' })
  email!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'name is required.' })
  @MaxLength(64, { message: 'name must be 64 characters or fewer.' })
  name!: string;

  @IsString()
  @MinLength(8, { message: 'password must be at least 8 characters.' })
  @MaxLength(128, { message: 'password must be 128 characters or fewer.' })
  password!: string;
}
