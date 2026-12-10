# À faire (validé, pas encore développé)

## Classements

1. **Admin : carte « Viewers »**
   - Top 10 des viewers (points, temps) et classement des équipes.
   - Mise à jour à chaque réponse révélée.
2. **Joueur : classements après chaque réponse révélée**
   - Sous la question : classement des 4 joueurs (points + temps cumulé).
   - Phase 2 : classement des équipes de viewers (pour juger si son équipe est fiable avant d'utiliser un bonus).
   - Pas de top viewers côté joueur (écran de téléphone trop chargé).

## Page « Comment jouer » pour les viewers

- Page explicative accessible depuis l'accueil et l'écran viewer.
- Fonctionnement du jeu : les 2 phases, les 10 s pour répondre, les points (1 en Phase 1, 2 en Phase 2),
  l'équipe du joueur soutenu, le bonus des joueurs (avis de l'équipe), les classements.
- Bien signaler : **un clic sur une proposition valide la réponse tout de suite, sans retour en arrière.**
  À rappeler aussi brièvement sur l'écran de question (ex. « Ta première réponse est définitive »).

## Justification à la révélation

- Afficher la colonne « Source / justification » **partout** au moment de la révélation :
  diffusion, joueurs et viewers, sous la bonne réponse.
- Uniquement si elle est remplie (beaucoup de questions n'en ont pas) : rien ne s'affiche sinon.
- Jamais avant la révélation (elle peut contenir la réponse).

## Mode test : réponses aléatoires

- Bouton admin sur la question en cours : « Réponses aléatoires ».
- Remplit au hasard la réponse des joueurs sollicités et des viewers inscrits qui n'ont pas encore répondu,
  pour tester rapidement une partie entière.
- Validé : bouton « Créer N viewers fictifs » (ex. 20), répartis dans les équipes comme de vrais viewers,
  pour tester équipes, classements et bonus. Ils répondent via « Réponses aléatoires ».
- Validé : boutons visibles seulement si la case « Mode test » est cochée dans les Réglages
  (décochée par défaut), pour éviter un clic par erreur pendant l'émission.
  « Nouvelle partie » repart de zéro : les viewers fictifs disparaissent avec l'ancienne partie.

## Autres pistes

- Test de charge sur Supabase : le script est prêt. Il faut une partie de test en Phase 1, et vérifier la limite de connexions temps réel (spend cap, « Max concurrent clients »).
- Bonus : stock séparé par phase ? (aujourd'hui : un seul stock, Phase 2 par défaut, Phase 1 en option)
- Points d'équipe dès la Phase 1 ? (aujourd'hui : Phase 2 seulement)
