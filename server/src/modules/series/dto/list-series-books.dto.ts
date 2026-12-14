import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

import {
  ISSUE_PERIOD_PATTERN,
  SERIES_BOOK_SORTS,
  SERIES_UNIT_CLASSES,
  type IssuePeriod,
  type SeriesBookSort,
  type SeriesUnitClass,
} from '@bookorbit/types';

import { SORT_DIRECTIONS, type SortDirection } from './list-series.dto';

export class ListSeriesBooksDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  page?: number = 0;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  size?: number = 50;

  @IsOptional()
  @IsIn(SERIES_BOOK_SORTS)
  sort?: SeriesBookSort = 'seriesIndex';

  /** Omitted, the series' own direction: newest first for a magazine in issue order, else ascending. */
  @IsOptional()
  @IsIn(SORT_DIRECTIONS)
  order?: SortDirection;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  libraryId?: number;

  /** Fold linked editions into one card, the one this user read last, else the main one. Released clients never send it. */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  collapseLinked?: boolean;

  /** `volume` lists volumes with unclassified books, `chapter` chapters with issues; omitted lists all. Sent only to series-units servers. */
  @IsOptional()
  @IsIn(SERIES_UNIT_CLASSES)
  unit?: SeriesUnitClass;

  /** Send a magazine's year runs with page 0 of its issue order. They read the whole listing, so only the page that shows them asks. */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  withIssueYears?: boolean;

  /**
   * Ask how a long newspaper is paged: page 0 then lists one month and sends the count of every month.
   * Ignored for books, magazines and short newspapers, which list whole.
   */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  withIssueMonths?: boolean;

  /** List only the issues dated in this month (`2025-11`), or only the undated ones (`undated`). */
  @IsOptional()
  @Matches(ISSUE_PERIOD_PATTERN)
  issuePeriod?: IssuePeriod;
}
