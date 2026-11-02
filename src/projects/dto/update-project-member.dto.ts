import { IsIn } from 'class-validator';

export class UpdateProjectMemberDto {
  @IsIn(['admin', 'member'], { message: 'role must be admin or member.' })
  role!: 'admin' | 'member';
}
