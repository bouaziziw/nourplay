# Checklist de sécurité à rejouer avant chaque mise en production

À cocher dans la PR `dev` → `main`. Chaque ligne est une vérification réelle, pas une intention.
Dernière mise à jour : 2026-12-13 (après l'audit, passes 1 à 5).

## 1. Avant de fusionner `dev` dans `main`

- [ ] **CI verte sur le dernier commit de `dev`** : lint et types, tests unitaires, tests d'intégration, Playwright E2E, build.
- [ ] **Scans automatiques verts** (`.github/workflows/security.yml` et `ci.yml`) : gitleaks (historique complet), CodeQL, audit des dépendances.
- [ ] **Vercel Security Review sans finding ouvert** sur `dev`. Un finding corrigé mais encore affiché doit être fermé à la main sur le tableau de bord (Vercel ne le ferme pas seul).
- [ ] **Alertes CodeQL ouvertes** : aucune, ou chaque alerte restante est fermée avec une justification écrite.
- [ ] **Relecture approuvée** par une personne autre que l'auteur (règle de protection de `main`). Ne pas contourner avec les droits d'administrateur.
- [ ] **Migrations** : relire chaque nouvelle migration `packages/db/prisma/migrations`. Pas de suppression de données sans sauvegarde ; toute normalisation doit tolérer les doublons existants (voir la migration d'e-mails). Le build de l'API applique les migrations : une migration qui échoue bloque le déploiement.
- [ ] **Tests de non-régression des règles métier** : connexion refusée sans e-mail validé ; blocage au 3e profil et à la 6e playlist en compte gratuit ; aucune playlist sans profil ; un profil n'affiche que ses playlists ; historique parent correct ; accès enfant au mode parent refusé.

## 2. Configuration de l'environnement cible (production)

- [ ] `ADMIN_EMAILS` et `MODERATOR_EMAILS` définies (listes séparées par des virgules). Sans elles, plus aucune promotion automatique : les rôles déjà en base restent.
- [ ] **Aucun compte privilégié créé par défaut.** Le démarrage ne crée plus de compte ; vérifier en base qu'il n'existe pas de compte admin ou modérateur inconnu.
- [ ] **Mots de passe admin et modérateur changés** si une version antérieure à la passe 1 de l'audit a été en ligne (la faille d'inscription permettait de prendre le compte).
- [ ] `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CRON_SECRET`, clés Resend, VAPID, Redis : définis comme secrets de la plateforme, jamais dans le dépôt, jamais dans les logs.
- [ ] **Redis défini et joignable.** Sans Redis, les verrous de connexion et de PIN et la limite de renvoi d'e-mail ne s'appliquent plus (fail-open connu). Contrôle : `/api/v1/health` renvoie `redis: ok`.
- [ ] `RESEND_API_KEY` définie : sans elle, l'envoi échoue explicitement hors développement (plus de simulation qui écrit les liens dans les logs).
- [ ] Base de données : l'utilisateur de l'application n'a pas les droits d'administration ; sauvegardes récentes vérifiées, **restauration testée** au moins une fois par trimestre.
- [ ] Origines CORS limitées aux domaines de l'application.
- [ ] Conteneur de l'API : s'exécute avec l'utilisateur `node`, pas `root`.

## 3. Après le déploiement

- [ ] `GET /api/v1/health` : statut `ok`, `database: ok`, `redis: ok`, `environment: production`.
- [ ] En-têtes de réponse présents : `Strict-Transport-Security`, `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`.
- [ ] Parcours réel sur la production, avec un compte de test : inscription (compte inactif), connexion refusée avant validation, validation par e-mail, création du 1er et du 2e profil, refus du 3e, création de playlists dans un profil, refus de la 6e, déverrouillage parent (mot de passe ou PIN), historique d'un enfant.
- [ ] **Contrôle d'accès** : avec la session d'un profil enfant, `block-viewing`, `reactivate`, `add-time`, `disable-timer`, la modification et la suppression de profil répondent 403 `PARENT_UNLOCK_REQUIRED`.
- [ ] **Changement d'e-mail** : le compte repasse en attente, la session est révoquée, une adresse de `ADMIN_EMAILS` est refusée.
- [ ] Journaux d'erreur de la première heure : aucun secret, aucune trace de pile exposée au client.

## 4. Builds mobiles

- [ ] Version incrémentée (`app.json` `version`) ; `versionCode` incrémenté par EAS (`appVersionSource: remote`).
- [ ] Build construit depuis `main` à jour, sur l'API de production (`EXPO_PUBLIC_API_URL`).
- [ ] Clé de signature gérée par EAS ; **ne jamais** versionner le keystore.
- [ ] `allowBackup: false`, minification R8 active, mode debug désactivé, permissions minimales.
- [ ] **`.apk` installé sur un vrai téléphone avant toute publication** : déverrouillage parent, blocage à l'heure du coucher, déconnexion (en ligne, hors ligne, après retour d'arrière-plan), notifications après déconnexion.
- [ ] Mêmes vérifications sur Android TV (navigation D-pad, focus visible, textes lisibles).
- [ ] La soumission à Google Play est une action séparée, faite par le propriétaire du compte.

## 5. Données des mineurs et conformité

- [ ] Export et effacement RGPD fonctionnels (demandes appartenant à l'utilisateur seulement).
- [ ] Aucune donnée d'enfant dans les logs, les e-mails de support ou les notifications visibles hors session.
- [ ] Consentement parental et textes légaux à jour avant toute nouvelle collecte.

## 6. Points ouverts connus (à réévaluer à chaque version)

| Priorité | Point | État |
|---|---|---|
| Moyenne | Épinglage de certificat mobile | Non fait : demande un module natif et une gestion de la rotation des clés |
| Moyenne | Redis obligatoire en production | Non imposé : l'application démarre sans Redis |
| Moyenne | CSP du site web | En mode rapport seulement (`Report-Only`) ; l'appliquer demande des nonces pour les scripts injectés par Next |
| Moyenne | Journalisation de sécurité avec alertes | Non auditée |
| Basse | Énumération de comptes à l'inscription (409) | Accepté : nécessaire pour ne pas écraser un compte existant |
| Basse | Liens profonds (`nourplay://`) | Non audités |
| Basse | Retrait des notifications hors ligne | Réessayé à chaque démarrage ; l'appareil reste abonné d'ici là |
| Basse | Privilèges liés à des identifiants d'utilisateurs approuvés plutôt qu'à des e-mails | Non fait ; plus robuste à terme |
