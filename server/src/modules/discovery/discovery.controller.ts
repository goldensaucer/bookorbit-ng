import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { DiscoveryRefreshService } from './discovery-refresh.service';
import { DiscoveryService } from './discovery.service';
import { DISCOVERY_WORK_ID_PATTERN, DismissSuggestionDto } from './dto/dismiss-suggestion.dto';

/** A reader's own book suggestions. Everything here is scoped to the signed-in user. */
@Controller('discovery')
export class DiscoveryController {
  constructor(
    private readonly service: DiscoveryService,
    private readonly refreshService: DiscoveryRefreshService,
  ) {}

  @Get()
  overview(@CurrentUser() user: RequestUser) {
    return this.service.getOverview(user);
  }

  @Get('status')
  status(@CurrentUser() user: RequestUser) {
    return this.refreshService.status(user.id);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.ACCEPTED)
  refresh(@CurrentUser() user: RequestUser) {
    return this.refreshService.start(user);
  }

  @Post('dismissals')
  @HttpCode(HttpStatus.NO_CONTENT)
  async dismiss(@CurrentUser() user: RequestUser, @Body() dto: DismissSuggestionDto): Promise<void> {
    await this.service.dismiss(user.id, dto);
  }

  @Delete('dismissals')
  @HttpCode(HttpStatus.NO_CONTENT)
  async restoreAll(@CurrentUser() user: RequestUser): Promise<void> {
    await this.service.restoreAll(user.id);
  }

  @Delete('dismissals/:workId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async restore(@CurrentUser() user: RequestUser, @Param('workId') workId: string): Promise<void> {
    if (!DISCOVERY_WORK_ID_PATTERN.test(workId)) throw new BadRequestException('Invalid work id');
    await this.service.restore(user.id, workId);
  }
}
