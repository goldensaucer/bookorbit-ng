import { Body, Controller, Delete, Param, ParseIntPipe, Put } from '@nestjs/common';
import { AuditAction, AuditResource, Permission } from '@bookorbit/types';

import { Auditable } from '../../common/decorators/auditable.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { UpdateMagazineIssueDto } from './dto/update-magazine-issue.dto';
import { MagazineIssueService } from './magazine-issue.service';

@Controller('books')
export class MagazineIssueController {
  constructor(private readonly magazineIssueService: MagazineIssueService) {}

  @Put(':id/magazine-issue')
  @RequirePermission(Permission.LibraryEditMetadata)
  @Auditable({
    action: AuditAction.BookMetadataUpdate,
    resource: AuditResource.Book,
    getResourceId: (req) => parseInt(req.params['id'] as string, 10),
    description: (req) => `Edited issue details for book #${req.params['id']}`,
  })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateMagazineIssueDto, @CurrentUser() user: RequestUser) {
    return this.magazineIssueService.update(id, dto, user);
  }

  @Delete(':id/magazine-issue')
  @RequirePermission(Permission.LibraryEditMetadata)
  @Auditable({
    action: AuditAction.BookMetadataUpdate,
    resource: AuditResource.Book,
    getResourceId: (req) => parseInt(req.params['id'] as string, 10),
    description: (req) => `Reset issue details for book #${req.params['id']} to its file`,
  })
  reset(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.magazineIssueService.reset(id, user);
  }
}
