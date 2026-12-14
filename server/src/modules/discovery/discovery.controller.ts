import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post } from '@nestjs/common';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { DiscoveryBookService } from './discovery-book.service';
import { DiscoveryRefreshService } from './discovery-refresh.service';
import { DiscoveryShelvesService } from './discovery-shelves.service';
import { DiscoveryService } from './discovery.service';
import { DISCOVERY_WORK_ID_PATTERN, DismissSuggestionDto } from './dto/dismiss-suggestion.dto';

/** A reader's own book suggestions. Everything here is scoped to the signed-in user. */
@Controller('discovery')
export class DiscoveryController {
  constructor(
    private readonly service: DiscoveryService,
    private readonly refreshService: DiscoveryRefreshService,
    private readonly bookService: DiscoveryBookService,
    private readonly shelvesService: DiscoveryShelvesService,
  ) {}

  @Get()
  overview(@CurrentUser() user: RequestUser) {
    return this.service.getOverview(user);
  }

  @Get('status')
  status(@CurrentUser() user: RequestUser) {
    return this.refreshService.status(user.id);
  }

  @Get('shelves')
  shelves(@CurrentUser() user: RequestUser) {
    return this.shelvesService.getShelves(user);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.ACCEPTED)
  refresh(@CurrentUser() user: RequestUser) {
    return this.refreshService.start(user);
  }

  @Get('books/:bookId/similar')
  bookSimilar(@CurrentUser() user: RequestUser, @Param('bookId', ParseIntPipe) bookId: number) {
    return this.bookService.getSimilar(user, bookId);
  }

  /** Asks Goodreads about one book, on the reader's request. Answers once it has, so it can take a few seconds. */
  @Post('books/:bookId/similar')
  @HttpCode(HttpStatus.OK)
  fetchBookSimilar(@CurrentUser() user: RequestUser, @Param('bookId', ParseIntPipe) bookId: number) {
    return this.bookService.fetchSimilar(user, bookId);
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
