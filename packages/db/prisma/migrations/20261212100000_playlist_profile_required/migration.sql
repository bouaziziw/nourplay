-- Playlists must belong to a profile. Expand -> backfill -> constrain.
ALTER TABLE "playlists" ADD COLUMN "profileId" UUID;

-- Owners that have playlists but no live profile get a default one (needs a PIN hash:
-- reuse the parent PIN hash when set, otherwise a locked placeholder the parent must reset).
INSERT INTO "child_profiles" ("id", "userId", "displayName", "ageGroup", "pinHash", "createdAt", "updatedAt")
SELECT gen_random_uuid(), u."id", 'Profil principal', 'AGE_7_9', COALESCE(u."parent_pin_hash", '!'), NOW(), NOW()
FROM "users" u
WHERE EXISTS (SELECT 1 FROM "playlists" p WHERE p."ownerId" = u."id")
  AND NOT EXISTS (SELECT 1 FROM "child_profiles" c WHERE c."userId" = u."id" AND c."deletedAt" IS NULL);

-- Attach every existing playlist to its owner's oldest live profile.
UPDATE "playlists" p
SET "profileId" = (
  SELECT c."id" FROM "child_profiles" c
  WHERE c."userId" = p."ownerId" AND c."deletedAt" IS NULL
  ORDER BY c."createdAt" ASC LIMIT 1
);

ALTER TABLE "playlists" ALTER COLUMN "profileId" SET NOT NULL;
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_profileId_fkey"
  FOREIGN KEY ("profileId") REFERENCES "child_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "playlists_profileId_deletedAt_idx" ON "playlists"("profileId", "deletedAt");
