import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';

import { SERIES_BOOK_SORTS, type SeriesBookSort } from '@bookorbit/types';

import { SORT_DIRECTIONS, type SortDirection } from './list-series.dto';

export class ListSeriesBookIdsDto {
  @IsOptional()
  @IsIn(SERIES_BOOK_SORTS)
  sort?: SeriesBookSort = 'seriesIndex';

  /** Omitted, the series' own direction, as its listing has it. */
  @IsOptional()
  @IsIn(SORT_DIRECTIONS)
  order?: SortDirection;

  /** The library the series' page is narrowed to, as its listing is. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  libraryId?: number;
}
