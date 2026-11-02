import { IsIn } from 'class-validator';

export class UpdateMemberDto {
  @IsIn(['owner', 'member'], { message: 'role must be owner or member.' })
  role!: 'owner' | 'member';
}
