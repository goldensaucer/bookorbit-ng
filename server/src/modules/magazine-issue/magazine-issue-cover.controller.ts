import { Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';

import { Permission, type MagazineIssueCoverReading, type MagazineIssueCoverReadingStatus } from '@bookorbit/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { MagazineIssueCoverService } from './magazine-issue-cover.service';

/** Each reading is a paid model request, so a burst is limited. */
const READ_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

@Controller()
export class MagazineIssueCoverController {
  constructor(private readonly covers: MagazineIssueCoverService) {}

  @Get('magazine-issues/cover-reading')
  status(): Promise<MagazineIssueCoverReadingStatus> {
    return this.covers.status();
  }

  /**
   * POST because each call is a new paid reading; nothing is stored. An editor that gives up drops
   * the request, and the model call is cancelled with it.
   */
  @Post('books/:id/magazine-issue/cover-reading')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(Permission.LibraryEditMetadata)
  @Throttle(READ_THROTTLE)
  async read(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<MagazineIssueCoverReading> {
    const disconnected = new AbortController();
    const handleClose = () => {
      if (!reply.raw.writableEnded) disconnected.abort();
    };
    reply.raw.on('close', handleClose);
    try {
      return await this.covers.read(id, user, disconnected.signal);
    } finally {
      reply.raw.off('close', handleClose);
    }
  }
}
