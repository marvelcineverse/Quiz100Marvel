# Quiz du Multivers

Application de quiz Marvel pour le « 100% Marvel » de La Chaîne du Geek (live du 13/12/2026).
Pages web statiques + Supabase (base, temps réel). Aucune étape de compilation.

## Écrans

| Page | Pour qui |
|---|---|
| `admin.html` | Lucas : import, contrôle des questions, pilotage des deux phases, thèmes, grille, scores |
| `joueur.html` | Les 4 joueurs : code de partie + nom, QCM sans limite de temps |
| `viewer.html` | Viewers : pseudo, 10 s par question, score, classements, équipe du joueur soutenu |
| `diffusion.html` | Capture plein écran (1920×1080) : accueil, question, grille, classement, viewers |

Joueurs, viewers et diffusion ne voient que la question et les 4 propositions (mélangées).
Le programme (tag) n'est jamais affiché ; la bonne réponse n'arrive qu'à la révélation.
L'admin voit en plus programme, difficulté, thème, source et bonne réponse.

## Installation

1. **Supabase** : *SQL Editor* → `supabase/01_socle.sql` puis `supabase/02_partie.sql` → *Run*.
   Relancer `02_partie.sql` **efface les parties** (pas les questions).
   Code admin : `update quiz_config set valeur = 'MonCode' where cle = 'code_admin';`
   Tous les objets sont préfixés `quiz_`.
2. **Connexion** : `js/config.js` contient l'URL du projet et la clé publique (jamais la clé secrète).
3. **Hébergement** : Vercel (preset *Other*, sans build). Chaque envoi sur `main` republie le site.

En local : `python3 -m http.server` à la racine, puis http://localhost:8000/admin.html.

## Import des questions

Onglet *Questions* : fichier **xlsx** (Google Sheets → Fichier → Télécharger → .xlsx, méthode la plus sûre),
ods, csv, ou lien Google Sheets (partagé « Tous les utilisateurs disposant du lien », onglet `Questions`).

- seules les lignes au statut **Validée** sont chargées (les autres sont listées dans le rapport) ;
- *Manche / Zone* : ignorée en Phase 1 ; en Phase 2 `P2-Neutre` ou `P2-Thème` (+ colonne *Thème*) ;
- pas de média : tout est en texte, la bonne réponse est lue comme du texte (« 5 » reste « 5 ») ;
- import par ID : relancer l'import met à jour ; une correction faite dans l'appli n'est pas écrasée
  (sauf case cochée) ; une question absente du tableau est marquée « retirée » ;
- **Exporter (CSV)** sauvegarde localement toutes les questions chargées.

Le bilan vérifie : questions de Phase 1, au moins 3 questions par thème, au moins 12 neutres.
`exemples/questions_demo.csv` : questions de démonstration (fictives) pour répéter.

## Déroulé

**Avant le live** : *Nouvelle partie* → code de 4 caractères et lien à envoyer aux 4 joueurs
(`joueur.html?code=…`, volontairement absent de l'accueil ; 4 joueurs maximum).
Ordre de la Phase 1 : aléatoire (*Mélanger*) ou ajusté avec ▲▼.

**Phase 1** (50 questions) : *Démarrer la Phase 1*. Pour chaque question, l'admin lit la prochaine
(visible par lui seul) puis *Lancer* : question et propositions apparaissent partout, le chrono démarre.
Joueurs sans limite, viewers 10 s. Révélation automatique quand tous les joueurs ont répondu et que les
10 s sont écoulées (case à décocher dans *Réglages*), ou *Clôturer et révéler*.
1 point par bonne réponse. Classement : points, puis temps cumulé des bonnes réponses.

**Préparation de la Phase 2** :
1. Ordre de passage = classement Phase 1 (▲▼ pour corriger, *Question de départage* en cas d'égalité :
   question tirée parmi les questions non utilisées, le premier qui répond juste gagne et passe
   automatiquement devant les autres joueurs du départage).
2. *Tirer la grille* : 3 questions sur 4 par thème + 12 neutres sur 14, placées au hasard (36 cases).
3. Thèmes choisis à l'oral (ordre 1-2-3-4-1-2-3-4) : les attribuer dans les menus (2 par joueur).
   Pendant la préparation, joueurs et viewers voient la liste des thèmes (et à qui ils sont), jamais leur place :
   la grille publique (joueurs, viewers, diffusion) reste grise, le serveur n'envoie pas les thèmes des cases.
4. *Démarrer la Phase 2* : ordre et thèmes figés. Il faut 2 thèmes par joueur. À 3 joueurs, les 2 thèmes non
   choisis deviennent des cases neutres, et le nombre de tours est arrondi pour que chacun joue autant (28 → 27).
5. *Lancer la mémorisation* : tout le monde voit la vraie grille pendant la durée réglée (30 s par défaut,
   Réglages), avec un compte à rebours, puis elle redevient grise. Une case jouée affiche ensuite son thème.
   *Remontrer la grille* relance une mémorisation entre deux tours.

**Phase 2** (28 tours, 7 par joueur) : le joueur annonce une case, l'admin la clique, voit la question,
puis *Lancer*. Case neutre ou de son thème : +2 si juste. Case d'un adversaire = **vol** : voleur et
propriétaire répondent à l'aveugle ; voleur juste +2 (le propriétaire rien), sinon propriétaire juste +1.
*Remplacer la question* pioche une question non utilisée du même thème.

**Viewers** : 1 pt par bonne réponse en Phase 1, 2 en Phase 2 (réponses après 10 s refusées).
Une équipe par joueur : au démarrage de la Phase 1, chaque viewer est rattaché à un joueur (répartition
équilibrée ; un nouvel arrivant rejoint l'équipe la moins fournie). Score d'équipe = moyenne des points
de ses viewers, dès la Phase 1 (classement pour le fun, aucun effet sur le score des joueurs).

**Bonus** (3 par joueur pour toute la partie, Phases 1 et 2, réglable) : pendant une question où il doit
répondre, le joueur touche « Bonus : avis de mon équipe ». À la fin du vote des viewers, il voit la réponse
majoritaire de son équipe et celle de son viewer le mieux classé, puis choisit sa réponse.
Un bonus utilisé sur une question annulée est rendu.

**Fin** : bouton *Podium final* (vainqueur, podium, meilleur viewer, équipe gagnante).

Tous les points sont modifiables dans *Réglages*. *Annuler la question* retire ce qu'elle a donné.
Rechargement de page : joueurs et viewers retrouvent leur place (jeton mémorisé dans le navigateur).

## Temps réel

La base diffuse elle-même chaque changement d'état (`realtime.send`) sur deux canaux publics :
`quiz-plateau` (admin, joueurs, diffusion) et `quiz-public` (viewers, quelques messages par question).
Si le temps réel est coupé, les écrans se resynchronisent automatiquement par interrogation
(voyant orange dans le bandeau).

## Sécurité

- Les tables ne sont pas lisibles depuis le navigateur (RLS sans policy) : les bonnes réponses ne fuient pas.
- La bonne réponse n'est envoyée aux écrans qu'au moment de la révélation ; l'ordre des propositions est mélangé côté serveur.
- Toute action admin passe par une fonction SQL qui vérifie le code admin.

## Après le live

`supabase/99_desinstaller.sql` supprime toutes les tables et fonctions `quiz_*` (irréversible).
