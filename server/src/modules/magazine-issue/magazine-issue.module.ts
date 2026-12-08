import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { BookModule } from '../book/book.module';
import { BulkRunsModule } from '../bulk-runs/bulk-runs.module';
import { MagazineModule } from '../magazine/magazine.module';
import { ScannerModule } from '../scanner/scanner.module';
import { SeriesModule } from '../series/series.module';
import { MagazineIssueCoverRunHandler } from './magazine-issue-cover-run.handler';
import { MagazineIssueCoverController } from './magazine-issue-cover.controller';
import { MagazineIssueCoverService } from './magazine-issue-cover.service';
import { MagazineIssueSuggestionRepository } from './magazine-issue-suggestion.repository';
import { MagazineIssueSuggestionsController } from './magazine-issue-suggestions.controller';
import { MagazineIssueSuggestionsService } from './magazine-issue-suggestions.service';
import { MagazineIssueController } from './magazine-issue.controller';
import { MagazineIssueService } from './magazine-issue.service';

/** Issue edits sit apart from the magazine module, which the book module itself depends on. */
@Module({
  imports: [AiModule, BookModule, BulkRunsModule, MagazineModule, ScannerModule, SeriesModule],
  controllers: [MagazineIssueController, MagazineIssueCoverController, MagazineIssueSuggestionsController],
  providers: [
    MagazineIssueService,
    MagazineIssueCoverService,
    MagazineIssueSuggestionRepository,
    MagazineIssueSuggestionsService,
    MagazineIssueCoverRunHandler,
  ],
})
export class MagazineIssueModule {}
