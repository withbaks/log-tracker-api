import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MinLength } from 'class-validator';

export class ProjectAssignmentDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'projectId is required.' })
  projectId!: string;

  @IsOptional()
  @IsIn(['admin', 'member'], { message: 'role must be admin or member.' })
  role?: 'admin' | 'member';
}
