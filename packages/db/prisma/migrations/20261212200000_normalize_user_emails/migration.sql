-- Les e-mails enregistrés avec des majuscules ne pouvaient pas se connecter (la connexion compare en minuscules).
-- On les normalise, sauf si une autre ligne aboutit à la MÊME adresse normalisée (doublon : on ne touche à aucune
-- des deux, les identités de comptes restent distinctes). Comparer les valeurs normalisées des DEUX côtés évite
-- qu'une paire « A@x.com » / « a@X.com » sans version minuscule ne viole l'index unique users_email_key
-- et ne bloque tout le déploiement.
UPDATE "users" u
SET "email" = lower(trim(u."email"))
WHERE u."email" <> lower(trim(u."email"))
  AND NOT EXISTS (
    SELECT 1 FROM "users" o
    WHERE lower(trim(o."email")) = lower(trim(u."email")) AND o."id" <> u."id"
  );
