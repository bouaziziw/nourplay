-- Free plan marketing copy follows the new limits (2 profiles, 5 playlists per profile).
UPDATE "subscription_plans"
SET "features" = '["2 profils enfants","5 playlists par profil","Vidéothèque complète","Support par email"]'::jsonb
WHERE "slug" = 'free';
