import { IsBoolean, IsNumber, IsOptional, Min } from 'class-validator';

export class UpdateRuleDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(1, { message: 'threshold must be at least 1.' })
  threshold?: number;
}
