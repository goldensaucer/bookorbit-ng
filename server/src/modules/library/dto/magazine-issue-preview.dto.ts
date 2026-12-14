import { PERIODICAL_LIBRARY_CONTENT_TYPES, type PeriodicalLibraryContentType } from '@bookorbit/types';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class MagazineIssuePreviewDto {
  /** Folders chosen for a magazine or newspaper library, before or after it exists. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(4096, { each: true })
  paths: string[];

  /** The kind of library the folders are for, which decides how a name that reads two ways is read. Omitted, magazines. */
  @IsOptional()
  @IsIn(PERIODICAL_LIBRARY_CONTENT_TYPES)
  contentType?: PeriodicalLibraryContentType;
}
