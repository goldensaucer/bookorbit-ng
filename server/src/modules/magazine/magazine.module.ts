import { Module } from '@nestjs/common';

import { MagazineMetadataRepository } from './magazine-metadata.repository';

@Module({
  providers: [MagazineMetadataRepository],
  exports: [MagazineMetadataRepository],
})
export class MagazineModule {}
