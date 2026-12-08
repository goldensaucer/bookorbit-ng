import { MAGAZINE_ISSUE_SUGGESTION_PAGE, type DismissMagazineIssueSuggestions, type StartMagazineCoverRun } from '@bookorbit/types';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, Min } from 'class-validator';

/** A magazine's page, narrowed to one library as its listing may be. */
export class MagazinePageDto implements StartMagazineCoverRun {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  seriesId!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  libraryId?: number;
}

export class DismissMagazineIssueSuggestionsDto implements DismissMagazineIssueSuggestions {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAGAZINE_ISSUE_SUGGESTION_PAGE)
  @IsInt({ each: true })
  @Min(1, { each: true })
  bookIds!: number[];
}
