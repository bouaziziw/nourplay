# Améliorations UX : état et priorités

Date : 2026-12-13. Colonne « État » : ce qui existe dans le code aujourd'hui, repéré par recherche dans `apps/web`, `apps/mobile` et `packages/api` ; **je n'ai pas évalué la qualité de chaque écran**, ni testé sur un appareil. Effort : S (≤ 1 jour), M (quelques jours), L (une semaine ou plus).

| Amélioration | Intérêt | Effort | Priorité | État |
|---|---|---|---|---|
| Avatars par profil (`avatarKey`) | Reconnaissance rapide du profil par l'enfant | S | Haute | Présent (web, mobile, API) |
| Code PIN par profil | L'enfant ne peut pas changer de profil ni ouvrir celui d'un autre | S | Haute | Présent (verrou 15 min après 5 échecs) |
| Réinitialisation du mot de passe | Récupération sans support | M | Haute | Présent (web, mobile, API) |
| Double authentification (2FA) | Protège le compte parent | M | Haute | Présent (web, mobile, API) |
| Reprendre la lecture | L'enfant retrouve sa position | M | Haute | Présent (position enregistrée, bannière de reprise sur le web) |
| États de chargement et états vides | L'utilisateur sait si l'écran charge ou est vide | S | Haute | Présent sur plusieurs écrans ; à homogénéiser |
| Messages d'erreur utiles | Dire quoi faire, sans jargon ni trace technique | S | Haute | Partiel ; l'API renvoie des raisons structurées (`VIEWING_DENIED`, `PARENT_UNLOCK_REQUIRED`) que tous les écrans n'exploitent pas |
| Écran explicatif après changement d'e-mail | Le compte repasse en attente et la session est coupée : l'utilisateur doit comprendre pourquoi | S | **Haute (nouveau)** | Absent : le web et le mobile n'affichent pas de message |
| Écran de blocage mobile : bon motif | Dire « heure du coucher » plutôt que « pause parentale » | S | Moyenne | Absent : le texte reste « mis en pause par un parent » |
| Notifications push et web push | Alertes parent (temps d'écran, approbations) | M | Haute | Présent ; retrait à la déconnexion corrigé |
| Internationalisation FR/EN | Audience plus large | M | Moyenne | Web présent (`fr`, `en`, `es`, `ar`) ; mobile non |
| Recommandations par profil | Découverte de contenu adapté à l'âge | L | Moyenne | Partiel (présence côté API et web) |
| Installation web (manifeste, service worker) | Accès rapide, cache de base | M | Moyenne | Présent |
| Mode hors ligne | Lecture dans les trajets | L | Basse | Absent : seul un test de connexion existe sur le web |
| Onboarding guidé | Premier profil et première playlist sans aide | M | Moyenne | Absent côté interface |
| Synchronisation entre appareils | Pause parentale et limites appliquées partout en temps réel | M | Haute | Présent (temps réel + relecture périodique) |
| Accessibilité (WCAG) | Clavier, lecteur d'écran, contrastes | M | Haute | Non évaluée en détail ; à auditer avec un outil automatisé puis à la main |
| Mode sombre | Confort visuel | S | Basse | Non vérifié |
| Navigation TV à la télécommande | Utilisable au D-pad, lisible de loin | M | Haute | Présent (zones de focus, tailles TV) ; non testé sur appareil |

## Ordre de travail proposé

1. **Tester sur un vrai téléphone et une TV** ce qui existe, avant d'en ajouter (aucun test sur appareil n'a été fait).
2. Messages après changement d'e-mail et motif exact sur l'écran de blocage mobile : petits, et ils expliquent des comportements récents.
3. Audit d'accessibilité automatisé (Lighthouse / axe) sur les écrans clés, puis corrections.
4. Onboarding guidé : le plus fort effet sur la première utilisation.
5. FR/EN sur le mobile, puis recommandations et mode hors ligne.
