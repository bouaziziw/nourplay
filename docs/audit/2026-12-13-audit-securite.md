# Audit de sécurité — 2026-12-13 (passe 1)

Périmètre lu : `packages/api` (auth, user, admin, playlist, subscription, main.ts), CI, dépôt. Méthode : revue de code ciblée et recherche de motifs (secrets, SQL brut, `innerHTML`, `fetch`). **Ce n'est pas encore un audit complet** : voir « Non couvert ».

## Failles trouvées et corrigées
| # | Faille | Où (avant) | Gravité | Scénario d'attaque | Correctif |
|---|---|---|---|---|---|
| S1 | **Prise de contrôle du compte admin par l'inscription** (A01/A07, CVSS ~9.8) | `auth.service.ts` `register()` : si l'e-mail existait et était l'e-mail admin/modérateur codé en dur, le mot de passe était remplacé, le rôle forcé et le compte activé sans validation | Critique | `POST /auth/register` avec l'e-mail admin et un mot de passe choisi → connexion admin | Inscription : toujours `409` si l'e-mail existe ; plus aucun rôle privilégié ni activation à l'inscription |
| S2 | **Comptes admin/modérateur créés au démarrage avec mots de passe publics** (A07, CVSS ~9.8) | `prisma.service.ts` `ensureAdminRoles()` créait un compte avec un mot de passe fixe si l'e-mail était absent (base neuve, dev, staging, base restaurée) | Critique | Se connecter avec le mot de passe par défaut sur tout environnement neuf | Plus de création : seulement une promotion d'un compte existant à e-mail vérifié |
| S3 | **Connexion par mot de passe qui active et vérifie le compte** (A07, CVSS ~8.1) | `auth.service.ts` `validateUser()` : pour l'e-mail privilégié, statut `ACTIVE` + `emailVerified` forcés | Haute | Sur un environnement où le compte n'existe pas encore, s'inscrire avec cet e-mail puis se connecter contourne la validation | Promotion seulement si compte déjà actif et vérifié ; connexion, refresh et profil ne posent plus `emailVerified` |
| S4 | **Adresses privilégiées codées en dur** dans 6 fichiers + `make-admin.ts` | voir S1 | Moyenne (A05) | Fuite d'information, rôle lié au code et non à la configuration | Helper unique `common/privileged-accounts.ts` ; configuration via `ADMIN_EMAILS` / `MODERATOR_EMAILS` |

Tests ajoutés : `privileged-accounts.spec.ts` (3), `auth.service.spec.ts` (+2 : pas de prise de contrôle ; compte à l'e-mail privilégié créé en `PARENT`/`PENDING`). API : `tsc` OK, suite complète verte avant ajout des 5 tests, 51/51 sur les fichiers touchés.

## ⚠ Action requise avant déploiement
Définir `ADMIN_EMAILS` (et `MODERATOR_EMAILS`) dans l'environnement de chaque cible. **Sans cela, l'auto-promotion ne se fait plus** ; les rôles déjà enregistrés en base restent inchangés (aucune rétrogradation). Le mot de passe de l'admin actuel est inchangé ; **par prudence, le changer** : l'ancien comportement de S1 a été exploitable tant que le code précédent était en ligne.

## État par thème (étape 4 du cahier des charges)
Légende : Sécurisé / Partiel / Vulnérable / Non vérifié.

| Thème | État | Constat |
|---|---|---|
| Hachage des mots de passe | Sécurisé | Argon2id (64 Mo, 3 passes) |
| Limitation de débit | Partiel | `@nestjs/throttler` global + limites par route ; verrouillage après échecs de connexion via Redis. Le renvoi d'e-mail est fail-open sans Redis (déjà noté) |
| Cookies de session | Sécurisé | `httpOnly`, `secure` en prod, `sameSite=strict` en prod ; `none` en préversion (nécessaire, à surveiller) |
| JWT | Partiel | Accès 15 min, refresh 7 j avec rotation et détection de réutilisation. Pas de `iss`/`aud` vérifiés |
| Mode parent | Sécurisé | Jeton parent serveur (voir rapport du 12/12) |
| Injection SQL | Sécurisé (revue) | Prisma ; seul SQL brut : `ALTER TABLE` constant dans `UserService.onModuleInit` (aucune entrée utilisateur). À retirer au profit d'une migration (faible) |
| XSS | Partiel | Un seul `dangerouslySetInnerHTML`, chaîne constante, dev uniquement. CSP de l'API présente ; CSP du site web non vérifiée |
| En-têtes | Partiel | Helmet + HSTS 2 ans sur l'API. `styleSrc 'unsafe-inline'` ; Permissions-Policy absente côté API |
| CORS | Sécurisé | Liste blanche + motif Vercel du projet ; requêtes sans Origin autorisées (mobile) |
| Validation | Sécurisé | `ValidationPipe` global `whitelist` + `forbidNonWhitelisted` (anti mass assignment) |
| Swagger | Sécurisé | Désactivé en production |
| Secrets dans le dépôt | Partiel | Aucun fichier `.env` suivi ; recherche de motifs sans résultat. **Historique Git non scanné** : `gitleaks` ajouté au CI, à lancer une première fois |
| Dépendances / CI | Partiel | `pnpm audit` (non bloquant) + Trivy. Ajouté : `security.yml` (gitleaks, CodeQL). Dependabot présent |
| SSRF | Non vérifié | `video-validation.service.ts` appelle des URL fournies par l'utilisateur : à auditer (blocage des IP privées/métadonnées) |
| Upload / path traversal | Non vérifié | `storage.controller.ts`, avatars |
| Mobile (Keystore, pinning, R8, deep links, signature) | Non vérifié | |
| RGPD / mineurs | Partiel | Modules `gdpr` et `consent` et documents `docs/compliance` existent ; fonctionnement non testé |
| 2FA, réinitialisation, énumération de comptes | Partiel | 2FA et reset présents. L'inscription révèle qu'un e-mail existe (`409`) : énumération possible, atténuée par le débit |

## Non couvert (prochaine passe)
IDOR sur toutes les routes (revue systématique des contrôleurs), SSRF, uploads, CSP web, deep links et configuration Android, scan de l'historique Git, PIN enfant (verrouillage après échecs), tests de sécurité dynamiques, journalisation de sécurité avec alertes, sauvegardes et moindre privilège en base.

---

# Passe 2 — SSRF, IDOR, uploads, mobile, historique Git

## Corrigé
| # | Constat | Gravité | Correctif |
|---|---|---|---|
| S5 | Récupération d'image de miniature (`video-validation.service.ts`) : hôtes en liste blanche, mais `http:` accepté et redirections suivies | Moyenne (A10 SSRF) | HTTPS seul, sans identifiants ni port, `redirect: 'error'` |
| S6 | Conteneur API exécuté en root (`packages/api/Dockerfile`) | Moyenne | `USER node` |
| S7 | Site web sans Content-Security-Policy | Moyenne (A05) | CSP en **Report-Only** (`next.config.mjs`) ; à passer en application après observation des rapports (Next injecte des scripts inline : il faudra des nonces) |
| S8 | Android : sauvegarde automatique activée par défaut (Expo) | Faible | `allowBackup: false` dans `app.json` |

## Vérifié, sans faille
| Thème | État |
|---|---|
| IDOR/BOLA : profils (29 appels `assertProfileOwner`, requêtes filtrées par `userId`), playlists (`assertOwner`, `assertOwnerOrEditor`), notifications, tâches d'import, demandes RGPD | Sécurisé |
| Accès admin / modération | Sécurisé : `RolesGuard` ADMIN, ADMIN+MODERATOR |
| Routes cron | Sécurisé : secret `CRON_SECRET`, comparaison à temps constant, refus si non configuré |
| PIN enfant : force brute | Sécurisé : 5 échecs → verrou 15 min (Redis). Fail-open sans Redis, comme le renvoi d'e-mail |
| SSRF (URL de vidéo) | Sécurisé : seuls YouTube/Vimeo en HTTPS, identifiant validé par regex ; les appels sortants visent des hôtes fixes |
| Upload | Sécurisé : URL pré-signée S3/R2, dossiers `avatars`/`thumbnails`, 4 types d'image, 5 Mo imposés par la signature, nom aléatoire (pas de path traversal) |
| Historique Git (motifs de clés, `.env`, keystores) | Aucun résultat. Un outil dédié (gitleaks, ajouté au CI) reste plus fiable |
| Mobile : jetons dans `expo-secure-store` (Keystore), R8/minify et shrink activés en release, permissions minimales (INTERNET, état réseau) | Sécurisé |

## Reste à faire
- **Épinglage de certificat mobile : absent** (partiel, priorité P2 ; demande un module natif et une rotation de clés gérée).
- `EXPO_PUBLIC_API_URL` d'exemple en `http://` : s'assurer que les builds de production utilisent HTTPS (aucun `usesCleartextTraffic` trouvé dans les plugins).
- Liens profonds : seul le schéma `nourplay://` est déclaré (pas d'App Links vérifiés) ; vérifier que les écrans ciblés exigent une session.
- Inscription : l'énumération d'e-mails via le `409` subsiste (P3).
- Journalisation de sécurité avec alertes, sauvegardes et moindre privilège en base : non audités (infrastructure).
- Fail-open sans Redis (verrous PIN/connexion, renvoi d'e-mail) : exiger Redis en production.

# Passe 3 — retour de revue : adresses privilégiées inutilisées

| # | Faille | Gravité | Correctif |
|---|---|---|---|
| S9 | `PATCH /users/me` changeait l'e-mail sans invalider `emailVerified`. Un client vérifié pouvait prendre une adresse de `ADMIN_EMAILS` sans compte, puis être promu ADMIN (`GET /users/me`, connexion, refresh) | Critique (élévation de privilèges) | (1) adresses `ADMIN_EMAILS`/`MODERATOR_EMAILS` refusées dans `updateMe` ; (2) tout changement d'e-mail passe le compte en `PENDING`, efface `emailVerified`/`emailVerifiedAt`, révoque les sessions et envoie un lien de validation à la nouvelle adresse. Tests de régression ajoutés |

Conséquence produit : après un changement d'e-mail, l'utilisateur est déconnecté et doit valider la nouvelle adresse avant de se reconnecter. Les clients web et mobile ne montrent pas encore de message dédié (à ajouter, P2).

# Passe 4 — constats Vercel Security Review

Corrigés : redirection de connexion non validée (haute), échappement HTML des e-mails, jetons d'authentification dans les logs de préversion, reprise d'import par un éditeur révoqué, routes de contrôle parental accessibles avec le seul jeton de compte (`updateProfile`, `deleteProfile`, `block-viewing`, `reactivate`, `add-time`, `disable-timer` exigent maintenant `ParentModeGuard`).
Conséquence produit : une action parentale juste après la connexion redemande le mot de passe/PIN parent une fois (les clients envoient déjà `X-Parent-Token` et se reverrouillent sur `PARENT_UNLOCK_REQUIRED`).
Restent ouverts : heure du coucher non appliquée à la lecture (client + `status` à adapter) ; mobile : renouvellement de session après déconnexion, désinscription des notifications push à la déconnexion.

## Passe 5 — notifications push après déconnexion (finding Vercel n° 4)

- **Faille résiduelle :** le retrait de l'appareil exigeait un jeton de compte valide ; hors ligne ou avec un jeton d'accès expiré, il échouait en silence et l'appareil restait abonné aux alertes de l'ancien foyer.
- **Correctif :** `POST /notifications/device-tokens/release` (public, limité à 20/min, jeton Expo validé par motif, champs en trop refusés) supprime l'abonnement par jeton. Le jeton push est le secret de l'appareil et la suppression ne fait que réduire les notifications. Côté mobile, le jeton est marqué « à retirer » dans le stockage sécurisé, envoyé à la déconnexion et réessayé à chaque démarrage tant qu'il n'a pas réussi ; une reconnexion du même téléphone annule le retrait en attente.
- **Tests :** unitaire du service, 3 tests HTTP (public, jeton valide, jeton ou champ invalide).
