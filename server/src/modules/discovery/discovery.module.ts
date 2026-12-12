import { Module } from '@nestjs/common';

import { HardcoverModule } from '../hardcover/hardcover.module';
import { MetadataPreferencesModule } from '../metadata-preferences/metadata-preferences.module';
import { UserBookStatusModule } from '../user-book-status/user-book-status.module';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryHardcoverShelfService } from './discovery-hardcover-shelf.service';
import { DiscoveryProfileService } from './discovery-profile.service';
import { DiscoveryRefreshService } from './discovery-refresh.service';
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
    DiscoveryService,
  ],
})
export class DiscoveryModule {}
