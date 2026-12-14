import { Module } from '@nestjs/common';

import { HardcoverModule } from '../hardcover/hardcover.module';
import { MetadataPreferencesModule } from '../metadata-preferences/metadata-preferences.module';
import { UserBookStatusModule } from '../user-book-status/user-book-status.module';
import { DiscoveryBookService } from './discovery-book.service';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryHardcoverShelfService } from './discovery-hardcover-shelf.service';
import { DiscoveryLibraryService } from './discovery-library.service';
import { DiscoveryProfileService } from './discovery-profile.service';
import { DiscoveryRefreshService } from './discovery-refresh.service';
import { DiscoveryShelvesService } from './discovery-shelves.service';
import { DiscoveryRepository } from './discovery.repository';
import { DiscoveryService } from './discovery.service';
import { GoodreadsSimilarClient } from './goodreads-similar.client';

@Module({
  imports: [HardcoverModule, MetadataPreferencesModule, UserBookStatusModule],
  controllers: [DiscoveryController],
  providers: [
    DiscoveryRepository,
    DiscoveryProfileService,
    DiscoveryHardcoverShelfService,
    GoodreadsSimilarClient,
    DiscoveryRefreshService,
    DiscoveryLibraryService,
    DiscoveryService,
    DiscoveryBookService,
    DiscoveryShelvesService,
  ],
})
export class DiscoveryModule {}
