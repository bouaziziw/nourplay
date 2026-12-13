# Audit détaillé exécuté en local (Docker) — 2026-12-13

Environnement : API compilée (`node dist/main`) + PostgreSQL 16 + Redis 7 (Docker) sur une base dédiée `nourplay_audit`, e-mails en mode `console` (aucun envoi réel), clés IA vidées. Web : `next dev` sur le port 3000 branché sur cette API. Rejouable : `node scripts/audit-e2e.mjs`, `apps/web/scripts/audit-responsive.mjs`, `npx playwright test` (voir en-têtes des scripts).

## Défauts trouvés et corrigés
| # | Défaut | Gravité | Correction |
|---|---|---|---|
| 1 | **Un e-mail saisi avec une majuscule ne pouvait jamais se connecter** : l'inscription stockait l'e-mail tel quel, la connexion et le renvoi le comparaient en minuscules. Le renvoi d'activation répondait « envoyé » sans rien envoyer. | Haute | Normalisation à l'inscription + migration `20261212200000_normalize_user_emails` (comptes existants, sauf doublons) + test unitaire. |
| 2 | Ma modification précédente (`PATCH /playlists/:id`) refusait **tout renommage** (« doit rester rattachée à un profil ») : avec la validation NestJS, `profileId` existe toujours (valeur `undefined`). Les tests unitaires ne le voyaient pas (objet simple). | Haute (régression de mon correctif) | Test avec une vraie instance de DTO + correction. |
| 3 | Pages du tableau de bord parent : **débordement horizontal** sur mobile (jusqu'à 347 px) et tablette (44 px) à cause de l'en-tête. | Moyenne | `min-w-0` / `flex-wrap` sur l'en-tête : 0 débordement sur 50 combinaisons. |
| 4 | Boutons « retour » (icône seule) **sans nom accessible** (5 pages). | Moyenne (WCAG) | `aria-label="Retour"`, `type="button"`, cible 36 px. |
| 5 | Pas de `robots.txt` ni `sitemap.xml`. | Faible (SEO) | `robots.ts` (espaces connectés non indexés) et `sitemap.ts`. |

## Résultats
| Suite | Résultat |
|---|---|
| Audit API de bout en bout (`scripts/audit-e2e.mjs`) | **66/66** |
| Tests unitaires API | 362/362 |
| Tests unitaires web / mobile | 40/40 · 57/57 |
| Playwright (Chromium) | tous les tests passent ; voir « limite de débit » ci-dessous |
| Responsive (360, 390, 768, 1440, 1920 px × 10 pages) | 0 débordement, viewport présent partout |
| `tsc` API / web / mobile | OK |

Couverture de l'audit API (66 contrôles) : création inactive, connexion refusée + message clair, renvoi limité (60 s), lien expiré / à usage unique / invalide, limites 2 profils et 5 playlists par profil (serveur), message d'upgrade, playlist sans profil refusée, profil étranger refusé, déplacement de playlist, vue d'un profil limitée à ses playlists, recherche / filtre type / filtre date, suppression de profil (playlists, ajout de vidéo, NOT NULL en base), historique parent protégé (jeton absent, d'un autre compte, falsifié, jeton d'accès), PIN enfant refusé, filtres date et profil, champs titre/date/durée/appareil, en-têtes de sécurité, injection SQL, limitation de débit sur la connexion.

## Points d'attention (non corrigés)
1. **Limite de débit du déverrouillage parent (5/min)** : des tests en parallèle depuis la même adresse échouent (13 échecs sur la 1re passe, 0 une fois espacés). Normal en production ; en CI, espacer les tests ou prévoir une variable pour relever la limite en test.
2. **Limite de renvoi d'e-mail dépend de Redis** : sans Redis connecté, le cooldown n'est pas appliqué (fail-open). À surveiller en production.
3. **Titre de page identique partout** (`NourPlay`), pas de balises `canonical` / Open Graph : recommandé (SEO).
4. Cibles tactiles < 24 px sur quelques cases/boutons de `playlists/new` ; polices de 10 px dans le tableau de bord (lisibilité).
5. Une adresse e-mail est codée en dur dans `auth.service.ts` et `playlist.service.ts` (promotion automatique en administrateur/modérateur). Antérieur à cet audit ; à remplacer par une configuration.
6. Docker local redémarre par intermittence (démon WSL `nourplay-docker`) : sans effet sur le produit, mais source d'échecs de test locaux.

## Non exécuté
Firefox, Safari/WebKit et Edge (seul Chromium est installé) ; émulateur ou appareil Android / Android TV (D-pad, focus, `.aab` / `.apk`) ; Maestro ; mesures Core Web Vitals / Lighthouse ; contraste automatisé sur toutes les pages (les tests unitaires de contraste existent).
