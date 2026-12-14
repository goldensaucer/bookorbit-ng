import {
  MAGAZINE_ISSUE_DATE_PRECISIONS,
  MAGAZINE_ISSUE_EDITION_MAX_LENGTH,
  MAGAZINE_ISSUE_EDITION_PATTERN,
  MAGAZINE_ISSUE_KINDS,
  MAGAZINE_ISSUE_LABEL_MAX_LENGTH,
  MAGAZINE_ISSUE_NUMBER_PATTERN,
  type MagazineIssueDatePrecision,
  type MagazineIssueInput,
  type MagazineIssueKind,
} from '@bookorbit/types';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** An issue as someone enters it on a book's page. A missing or empty label takes the one the facts give. */
export class UpdateMagazineIssueDto implements MagazineIssueInput {
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) issueDate!: string | null;
  @IsOptional() @IsIn(MAGAZINE_ISSUE_DATE_PRECISIONS) precision!: MagazineIssueDatePrecision | null;
  @IsOptional() @IsString() @Matches(MAGAZINE_ISSUE_NUMBER_PATTERN) issueNumber!: string | null;
  @IsOptional() @IsString() @Matches(MAGAZINE_ISSUE_NUMBER_PATTERN) issueVolume!: string | null;
  @IsIn(MAGAZINE_ISSUE_KINDS) kind!: MagazineIssueKind;
  @IsOptional() @IsString() @MaxLength(MAGAZINE_ISSUE_LABEL_MAX_LENGTH) label!: string | null;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) issueEndDate?: string | null;
  @IsOptional() @IsString() @Matches(MAGAZINE_ISSUE_NUMBER_PATTERN) issueNumberEnd?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(MAGAZINE_ISSUE_EDITION_MAX_LENGTH)
  @Matches(MAGAZINE_ISSUE_EDITION_PATTERN)
  issueEdition?: string | null;
}
