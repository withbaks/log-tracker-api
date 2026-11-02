import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { ProjectAssignmentDto } from './project-assignment.dto';

export class UpdateInviteDto {
  @IsOptional()
  @IsIn(['owner', 'member'], { message: 'role must be owner or member.' })
  role?: 'owner' | 'member';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProjectAssignmentDto)
  projects?: ProjectAssignmentDto[];
}
