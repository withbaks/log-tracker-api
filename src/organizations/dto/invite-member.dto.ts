import { Transform } from 'class-transformer';
import { IsEmail } from 'class-validator';

export class InviteMemberDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'email must be a valid email address.' })
  email!: string;
}
