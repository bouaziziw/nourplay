# Audit de conformité aux règles métier — 2026-12-12

Périmètre : API (`packages/api`), base (`packages/db`). Web, mobile et TV : lecture ciblée seulement, à compléter.
Base de test : `vitest` API = 23 fichiers, 344 tests, tous verts ; `tsc --noEmit` sans erreur.

## Conforme
| Règle | Où |
|---|---|
| Compte créé `PENDING`, connexion refusée (`ACCOUNT_PENDING`) | `auth.service.ts:90,315` |
| Lien de validation à usage unique et expirant, erreurs distinctes (`TOKEN_EXPIRED`, `TOKEN_INVALID`, `ACCOUNT_ALREADY_ACTIVE`) | `auth.service.ts:117-146` |
| Renvoi de l'e-mail : 60 s de délai + 5 envois/heure | `auth.service.ts:186-225` |
| Limite gratuite : 2 profils (serveur) | `user.service.ts:308` |
| Limite gratuite : 5 playlists par profil (serveur) | `playlist.service.ts:195` |
| `profileId` obligatoire (DTO, vérification de propriété, FK NOT NULL + cascade) | `create-playlist.dto.ts`, `schema.prisma:412` |
| Migration des playlists orphelines | `20261212100000_playlist_profile_required` |
| CRUD profils, PIN par profil | `user.controller.ts:94-205` |
| Historique parent : titre, date, durée, appareil, filtres date/profil/recherche | `getParentHistory`, `WatchHistory` |
| PIN parent + vérification | `auth.controller.ts:109-123` |

## Écarts (à corriger)
| # | Écart | Gravité | Règle visée |
|---|---|---|---|
| E1 | `GET /playlists?profileId=` : sans `profileId`, renvoie toutes les playlists du compte ; avec `profileId`, n'en vérifie pas la propriété et ajoute les playlists partagées (`accesses`). Un profil peut donc voir autre chose que ses propres playlists. | Haute | « uniquement les playlists liées à ce profil » |
| E2 | `GET /users/me/history` (et stats, export) n'exige ni PIN ni mot de passe côté serveur. Le contrôle semble n'exister que dans l'interface : tout jeton du compte (donc une session enfant) peut lire l'historique. À confirmer sur web/mobile/TV. | Haute | « mode parent protégé, l'enfant ne peut pas le voir » |
| E3 | Pas de recherche ni de filtre sur la liste des playlists (nom, date, type/visibilité). | Moyenne | filtre et recherche |
| E4 | Limite premium codée en dur (999) dans `subscription.service.ts:125`, non configurable. | Moyenne | « limite à définir (configurable) » |
| E5 | Pas de type de profil « parent » / « enfant » : seul `ChildProfile` existe, le parent est le compte. À trancher : ajouter un champ `kind`, ou documenter que parent = compte. | Moyenne | types de profil |
| E6 | Message d'upgrade présent côté API ; présence et cohérence dans web, mobile et TV non vérifiées. | À vérifier | message d'upgrade |

## Non vérifié à ce stade
Écrans web/mobile/TV (Tailwind mobile-first, navigation D-pad, focus), accessibilité, CSRF/XSS/rate limiting global, tests Playwright et Maestro (exécution), test sur appareil Android/TV.

## Déploiement : état
- Pas de branche `prod` : `main` est la production (Vercel déploie `dev` en preview et `main` en prod, `ci.yml:184`).
- Mobile : `eas.json` → profil `production` = `.aab` (`autoIncrement` actif, `appVersionSource: remote`), profil `preview` = `.apk`. Il n'existe pas de profil produisant un `.apk` signé de production : à ajouter.
- `app.json` : version 1.0.2, `versionCode` 1 (le compteur réel est géré à distance par EAS).
- Clé de signature : non présente dans le dépôt (normal). À fournir via EAS credentials.
