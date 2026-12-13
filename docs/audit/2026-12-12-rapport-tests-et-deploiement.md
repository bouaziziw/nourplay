# Rapport de tests, améliorations et préparation du déploiement — 2026-12-12

Branche : `fix/audit-conformite` (depuis `dev`), 2 commits locaux, **rien poussé, rien déployé**.

## 1. Changements
| Écart | Correction |
|---|---|
| E1 | `GET /playlists?profileId=` : vérifie la propriété du profil, ne renvoie que les playlists de CE profil (plus de playlists partagées). |
| E2 | Mode parent imposé côté serveur : `verify-parent-password` / `verify-parent-pin` renvoient un `parentToken` (15 min, clé dérivée, distinct du jeton d'accès). `ParentModeGuard` l'exige (en-tête `X-Parent-Token`) sur `/users/me/history`, `/stats`, `/export` et l'export par profil. Web et mobile/TV l'envoient et se reverrouillent sur `PARENT_UNLOCK_REQUIRED`. CORS autorise l'en-tête. |
| E2 bis | **Faille supprimée** : le PIN d'un profil enfant déverrouillait le mode parent (étape « secours »). Retirée. |
| E3 | `GET /playlists` accepte `q`, `visibility`, `createdFrom`, `createdTo`. |
| E4 | Limites premium via `PREMIUM_MAX_PROFILES` (défaut 10) et `PREMIUM_MAX_PLAYLISTS` (défaut 100). Admin/modérateur inchangés (999). |
| E5 | Décision : « parent » = le compte ; pas de nouveau champ. |
| E6 | Message d'upgrade présent sur web (profils, playlists) et mobile (écrans d'édition). |
| Build | `eas.json` : profil `production-apk` ajouté. `app.json` : version 1.0.2 → 1.0.3 (`versionCode` incrémenté par EAS, source distante). |

## 2. Résultats des tests (exécutés)
| Suite | Résultat |
|---|---|
| API, vitest (unitaires + intégration) | **355/355** (24 fichiers) |
| API, `tsc --noEmit` | OK |
| Web, tests unitaires (`npm test`) | **36/36** |
| Web, `tsc --noEmit` | OK |
| Mobile/TV, tests unitaires | **57/57** (à lancer depuis la racine du dépôt) |
| Mobile, `tsc --noEmit` | OK |

Cas obligatoires couverts par des tests automatisés :
- Connexion refusée si e-mail non validé : `auth-activation.spec.ts` (existant).
- Blocage au 3e profil et à la 6e playlist (gratuit) : `user.service.spec.ts`, `playlist.service.spec.ts`, mobile `accountLimits.test.ts`.
- Playlist impossible sans profil : DTO + `assertProfileOwnedBy` + FK NOT NULL.
- Seules les playlists du profil : **nouveaux tests** (propriété du profil, pas d'accès partagés).
- Historique parent protégé : **nouveaux tests** `parent-mode.guard.spec.ts` (sans jeton, jeton d'un autre, expiré, mauvaise clé) et refus du PIN enfant.
- Limites premium configurables : **nouveau test**.

## 3. NON exécuté (à faire avant de promouvoir)
- Playwright e2e web (`apps/web/e2e`) : nécessite API + base de données. Surtout `shared-playlist.spec.ts`, à vérifier après le retrait des playlists partagées de la vue profil.
- Maestro (mobile) et tests sur appareil Android / Android TV (D-pad, focus).
- Tests responsive réels (mobile/tablette/desktop) et navigateurs (Chrome, Safari, Firefox, Edge).
- Vérification manuelle du flux : déverrouiller le mode parent → historique → attendre 15 min → re-verrouillage.
- Audit accessibilité/performance/SEO (WCAG, Core Web Vitals) : non fait dans cette passe.

## 4. Améliorations proposées
| Priorité | Proposition | Intérêt | Effort |
|---|---|---|---|
| P1 | Tests e2e Playwright dans la CI pour parent/enfant (jeton parent, limites) | Empêcher les régressions de sécurité | M |
| P1 | Réinitialisation du mot de passe testée de bout en bout + 2FA obligatoire pour premium | Sécurité des comptes | M |
| P1 | PIN par profil enfant avec verrouillage après essais ratés | Anti-force brute | S |
| P2 | « Reprendre la lecture » + recommandations par profil (progression existe déjà côté API) | Rétention | M |
| P2 | Sélecteur de profil avec avatars | UX | S |
| P2 | i18n FR/EN complète (messages d'erreur API encore en français en dur) | Marché | M |
| P2 | Alertes (e-mail/push) quand une limite quotidienne est atteinte | Confiance des parents | M |
| P3 | Onboarding guidé (créer profil → première playlist) | Activation | S |
| P3 | Mode hors ligne (cache playlists) | Confort | L |
| P3 | Synchronisation entre appareils (temps réel existe déjà : l'étendre à la progression) | Cohérence | M |

## 5. Déploiement : étapes préparées (aucune exécutée)
Chaque étape n'a lieu qu'après validation de la précédente et de votre accord.
1. **Revue** : relire les 2 commits ; lancer Playwright/Maestro (section 3).
2. **Dev** : pousser `fix/audit-conformite`, ouvrir une PR vers `dev` → Vercel crée la préversion ; vérifier `/health`, connexion, profils, playlists, mode parent.
3. **Variables** : définir `PREMIUM_MAX_PROFILES` / `PREMIUM_MAX_PLAYLISTS` (optionnel) ; aucune nouvelle migration de base.
4. **Prod** : fusionner `dev` → `main` (il n'y a pas de branche `prod` ; `main` déploie la production). Vérifier après déploiement.
5. **Mobile** (depuis `apps/mobile`, compte EAS requis, clé de signature gérée par EAS) :
   - `eas build --platform android --profile production` → `.aab` (Google Play)
   - `eas build --platform android --profile production-apk` → `.apk` (installation directe)
   - Vérifier la signature (`apksigner verify`) et la version/`versionCode` incrémentés.
6. **Play Store** : téléverser l'`.aab` sur la piste interne d'abord.

Points d'attention : l'API doit être déployée **avant** les nouveaux clients ; les anciennes sessions parent déverrouillées sans jeton seront re-verrouillées automatiquement (une seule ressaisie).
