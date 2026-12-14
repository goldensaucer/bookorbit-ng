import { Body, Controller, Get, HttpCode, HttpStatus, Ip, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Permission, type MagazineCoverRun, type MagazineIssueSuggestionsResponse, type OpenIssueDaysResponse } from '@bookorbit/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ForbidPermission } from '../../common/decorators/forbid-permission.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { DismissMagazineIssueSuggestionsDto, MagazinePageDto } from './dto/magazine-issue-suggestions.dto';
import { MagazineIssueSuggestionsService } from './magazine-issue-suggestions.service';
import { MagazineIssueService } from './magazine-issue.service';

/** Reading the covers of a magazine's undated issues, and the readings waiting for review. */
@Controller('magazine-issues')
@RequirePermission(Permission.LibraryEditMetadata)
export class MagazineIssueSuggestionsController {
  constructor(
    private readonly suggestions: MagazineIssueSuggestionsService,
    private readonly issues: MagazineIssueService,
  ) {}

  @Get('open-days')
  openDays(@Query() query: MagazinePageDto, @CurrentUser() user: RequestUser): Promise<OpenIssueDaysResponse> {
    return this.issues.openDays(user, query);
  }

  @Get('suggestions')
  list(@Query() query: MagazinePageDto, @CurrentUser() user: RequestUser): Promise<MagazineIssueSuggestionsResponse> {
    return this.suggestions.list(user, query);
  }

  @Post('suggestions/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(@Body() dto: DismissMagazineIssueSuggestionsDto, @CurrentUser() user: RequestUser): Promise<{ dismissed: number }> {
    return this.suggestions.dismiss(user, dto.bookIds);
  }

  @Post('cover-runs')
  @ForbidPermission(Permission.DemoRestricted)
  @HttpCode(HttpStatus.ACCEPTED)
  start(@Body() dto: MagazinePageDto, @CurrentUser() user: RequestUser, @Ip() ip: string): Promise<MagazineCoverRun> {
    return this.suggestions.startRun(user, dto, ip);
  }

  @Get('cover-runs/:runId')
  run(@Param('runId', new ParseUUIDPipe({ version: '4' })) runId: string, @CurrentUser() user: RequestUser): Promise<MagazineCoverRun> {
    return this.suggestions.runStatus(runId, user);
  }
}
