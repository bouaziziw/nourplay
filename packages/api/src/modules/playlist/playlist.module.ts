import { Module } from '@nestjs/common'
import { PlaylistController } from './playlist.controller'
import { PublicPlaylistController } from './public-playlist.controller'
import { PlaylistService } from './playlist.service'
import { PlaylistImportService } from './playlist-import.service'
import { PrismaService } from '../../common/prisma/prisma.service'
import { SubscriptionModule } from '../subscription/subscription.module'
import { CacheModule } from '../../common/cache/cache.module'

@Module({
  imports: [SubscriptionModule, CacheModule],
  controllers: [PublicPlaylistController, PlaylistController],
  providers: [
    PlaylistService,
    PlaylistImportService,
    { provide: 'PLAYLIST_IMPORT_SERVICE_REF', useExisting: PlaylistImportService },
    PrismaService,
  ],
  exports: [PlaylistService, PlaylistImportService],
})
export class PlaylistModule {}
