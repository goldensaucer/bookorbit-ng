import {
  MAGAZINE_ISSUE_EDITION_MAX_LENGTH,
  NEWSPAPER_SECTION_WORDS_MAX,
  PERIODICAL_LIBRARY_CONTENT_TYPES,
  type PeriodicalLibraryContentType,
} from '@bookorbit/types';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';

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

  /** The library the folders are of, once it exists: its names then read as its scans read them, with what its hand edits teach. */
  @IsOptional()
  @IsInt()
  @Min(1)
  libraryId?: number;

  /** A newspaper library's section words as its editor has them, saved or not. Omitted, the ones saved for the library. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(NEWSPAPER_SECTION_WORDS_MAX)
  @IsString({ each: true })
  @MaxLength(MAGAZINE_ISSUE_EDITION_MAX_LENGTH, { each: true })
  newspaperSectionWords?: string[];
}
