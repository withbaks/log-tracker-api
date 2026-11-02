import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional } from 'class-validator';

export class InviteMemberDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'email must be a valid email address.' })
  email!: string;

  @IsOptional()
  @IsIn(['owner', 'member'], { message: 'role must be owner or member.' })
  role?: 'owner' | 'member';
}
