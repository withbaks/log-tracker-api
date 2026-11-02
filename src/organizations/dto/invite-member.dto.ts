import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { ProjectAssignmentDto } from './project-assignment.dto';

export class InviteMemberDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'email must be a valid email address.' })
  email!: string;

  @IsOptional()
  @IsIn(['owner', 'member'], { message: 'role must be owner or member.' })
  role?: 'owner' | 'member';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProjectAssignmentDto)
  projects?: ProjectAssignmentDto[];
}
