# À faire

## Fait (10/12)

- Carte « Viewers » côté admin (top 10, équipes).
- Joueur : classement des joueurs (+ équipes en Phase 2) après chaque révélation.
- Page « Comment jouer » (`regles.html`) + rappel « ta première réponse est définitive ».
- Justification affichée partout à la révélation, si elle existe.
- Mode test : réponses aléatoires et viewers fictifs (case « Mode test » dans les Réglages).

## Phase 2 : préparation de la grille (plus tard)

- Dès que l'admin prépare la grille, afficher la liste des thèmes sur l'écran des joueurs et des viewers (sans les positions).
- Diffusion : ne jamais afficher le thème sur les cases pendant la préparation (seulement A1, B2…), sinon tout le monde verrait la grille.
- Nouvelle étape « Mémorisation » une fois la grille validée : l'admin la lance, et les joueurs voient la vraie grille (thèmes et couleurs) pendant X secondes (durée réglable dans les Réglages), avec un compte à rebours.
- Ensuite, la grille redevient entièrement grise pour les joueurs : seulement A1, B2…, sans thème. Aujourd'hui, les joueurs voient les thèmes pendant toute la Phase 2 : c'est à corriger.
- À trancher :
  - la diffusion et les viewers voient-ils la grille pendant la mémorisation ?
  - une case jouée révèle-t-elle son thème ensuite ?

## Autres pistes

- Test de charge sur Supabase : le script est prêt. Il faut une partie de test en Phase 1, et vérifier la limite de connexions temps réel (spend cap, « Max concurrent clients »).
