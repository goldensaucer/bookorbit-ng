import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { BookModule } from '../book/book.module';
import { MagazineModule } from '../magazine/magazine.module';
import { ScannerModule } from '../scanner/scanner.module';
import { MagazineIssueCoverController } from './magazine-issue-cover.controller';
import { MagazineIssueCoverService } from './magazine-issue-cover.service';
import { MagazineIssueController } from './magazine-issue.controller';
import { MagazineIssueService } from './magazine-issue.service';

/** Issue edits sit apart from the magazine module, which the book module itself depends on. */
@Module({
  imports: [AiModule, BookModule, MagazineModule, ScannerModule],
  controllers: [MagazineIssueController, MagazineIssueCoverController],
  providers: [MagazineIssueService, MagazineIssueCoverService],
})
export class MagazineIssueModule {}
