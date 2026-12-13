-- Les e-mails enregistrés avec des majuscules ne pouvaient pas se connecter (la connexion compare en minuscules).
-- On les normalise, sauf si une version en minuscules existe déjà (doublon : on ne touche à rien).
UPDATE "users" u
SET "email" = lower(trim(u."email"))
WHERE u."email" <> lower(trim(u."email"))
  AND NOT EXISTS (
    SELECT 1 FROM "users" o WHERE o."email" = lower(trim(u."email")) AND o."id" <> u."id"
  );
