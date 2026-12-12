import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { DismissDiscoverySuggestionPayload } from '@bookorbit/types';

export const DISCOVERY_WORK_ID_PATTERN = /^\d{1,32}$/;

export class DismissSuggestionDto implements DismissDiscoverySuggestionPayload {
  @IsString()
  @Matches(DISCOVERY_WORK_ID_PATTERN)
  workId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  title!: string;
}
