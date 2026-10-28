import { Transform } from 'class-transformer';
import { IsString, MinLength } from 'class-validator';

export class AssignMemberDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'userId is required.' })
  userId!: string;
}
