# À faire

## Fait (10/12)

- Carte « Viewers » côté admin (top 10, équipes).
- Joueur : classement des joueurs (+ équipes en Phase 2) après chaque révélation.
- Page « Comment jouer » (`regles.html`, versions viewer et joueur `?pour=joueur`), aussi affichée sur les écrans d'attente avant le début, + rappel « ta première réponse est définitive ».
- Justification affichée partout à la révélation, si elle existe.
- Mode test : réponses aléatoires et viewers fictifs (case « Mode test » dans les Réglages).
- Phase 2 : liste des thèmes visible pendant la préparation, grille grise partout (thèmes jamais envoyés), étape « Mémorisation » (durée réglable), cases jouées révélées.

## 3 joueurs (13/12)

- Partie à 3 joueurs : 2 thèmes chacun, les 2 thèmes non choisis deviennent neutres au démarrage de la Phase 2, 27 tours (9 chacun). Règles rédigées pour 3 ou 4 joueurs.

## Test de charge (13/12)

- 600 viewers simulés + 1 joueur, 4 questions de Phase 1 : 600/600 viewers ont reçu chaque question (retard max 32 ms), 2 400 votes sans erreur (p95 < 0,7 s), scores à jour, aucune coupure.
- Supabase Realtime : « Max concurrent clients » passé de 200 à 1 000. La limite de 100 événements/s n'a pas freiné la diffusion à 600 viewers.
