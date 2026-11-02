import { Type } from 'class-transformer';
import { IsIn, IsInt } from 'class-validator';

export class PressureDto {
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 5, 20], { message: 'concurrency must be 1, 5, or 20.' })
  concurrency!: number;

  @Type(() => Number)
  @IsInt()
  @IsIn([15, 30, 60], { message: 'duration must be 15, 30, or 60 seconds.' })
  durationSeconds!: number;
}
