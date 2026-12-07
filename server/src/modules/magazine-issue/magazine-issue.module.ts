import { Module } from '@nestjs/common';

import { BookModule } from '../book/book.module';
import { MagazineModule } from '../magazine/magazine.module';
import { ScannerModule } from '../scanner/scanner.module';
import { MagazineIssueController } from './magazine-issue.controller';
import { MagazineIssueService } from './magazine-issue.service';

/** Issue edits sit apart from the magazine module, which the book module itself depends on. */
@Module({
  imports: [BookModule, MagazineModule, ScannerModule],
  controllers: [MagazineIssueController],
  providers: [MagazineIssueService],
})
export class MagazineIssueModule {}
