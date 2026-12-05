export { PrismaClient, Prisma } from '../generated/client'

// Enums exportés comme valeurs (pas `export type`) — nécessaire à l'exécution
export {
  UserRole,
  UserStatus,
  AgeGroup,
  PlaylistVisibility,
  PlaylistAccessRole,
  PlaylistImportStatus,
  VideoValidationStatus,
  AgeRating,
  ConsentType,
  BlockType,
  GdprRequestType,
  GdprRequestStatus,
  PlanInterval,
  NotificationFrequency,
} from '../generated/client'

// Types Prisma (models)
export type {
  User,
  ChildProfile,
  RefreshToken,
  EmailVerificationToken,
  VideoSource,
  Video,
  Tag,
  VideoTag,
  Playlist,
  PlaylistImportJob,
  PlaylistVideo,
  PlaylistAccess,
  Category,
  WatchHistory,
  ChildActivityEvent,
  UserBlock,
  ConsentRecord,
  GdprRequest,
  VideoReport,
  Notification,
  NotificationPreference,
  AuditLog,
  TvSession,
  Classroom,
  ClassroomMember,
} from '../generated/client'
