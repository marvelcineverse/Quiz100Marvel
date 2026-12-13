// Règles du jeu, version viewer et version joueur.
// Utilisées par regles.html et par les écrans d'attente (avant le début de la partie).
// Contenu statique : seuls des nombres sont insérés.

const carte = (icone, titre, corps, classe = '') =>
  `<section class="carte regle ${classe}"><h2><span class="regle-icone">${icone}</span>${titre}</h2>${corps}</section>`;

const pts = (n) => `<span class="pastille-pts">+${n} pt${n > 1 ? 's' : ''}</span>`;

// Mini-QCM d'exemple : montre qu'un toucher valide aussitôt
const qcmExemple = `
  <div class="qcm-exemple" aria-hidden="true">
    <p class="qcm-exemple-question">Dans le MCU, la Civil War démarre suite aux Accords de Sokovie. Quelle en est la raison dans les comics ?</p>
    <span><b>A</b> Les Accords de Sokovie</span>
    <span class="choisi"><b>B</b> L'obligation pour les héros de dévoiler leur identité <i>✓ validé</i></span>
    <span><b>C</b> Wilson Fisk est devenu Maire de New York</span>
    <span><b>D</b> Landri qui a quitté 100% Marvel</span>
  </div>`;

function avertissement() {
  return carte('⚠️', 'Une seule chance par question',
    `<p>Dès que tu touches une proposition, ta réponse est <b>validée tout de suite</b>.
      Pas de bouton « Valider », pas de retour en arrière : lis bien les 4 propositions avant de toucher.</p>${qcmExemple}`,
    'avertissement');
}

function phases(ptsP1, ptsP2, extraP2 = '') {
  return `<div class="phases">
    <div class="phase"><span class="phase-num">1</span><b>Phase 1</b><span>50 questions à la suite</span>${pts(ptsP1)}</div>
    <div class="phase"><span class="phase-num">2</span><b>Phase 2</b><span>La grille de 36 cases</span>${pts(ptsP2)}</div>
  </div>${extraP2}`;
}

function grilleMemo() {
  // 4 cases en couleurs (mémorisation) puis grises
  const c = ['#e62429', '#8a8fa8', '#2f7bff', '#2fbf71'];
  const cases = (gris) => c.map((x, i) => `<span style="--c:${gris ? '#4a4f66' : x}">${'AB'[i % 2]}${i < 2 ? 1 : 2}</span>`).join('');
  return `<div class="memo-exemple" aria-hidden="true">
    <div><div class="mini-grille">${cases(false)}</div><small>Pendant quelques secondes</small></div>
    <span class="fleche">→</span>
    <div><div class="mini-grille">${cases(true)}</div><small>Ensuite</small></div>
  </div>`;
}

function bonAsavoir(joueur) {
  return carte('💡', 'Bon à savoir', `<ul class="liste-icones">
    <li><span>📱</span>Garde la page ouverte : ${joueur ? 'tout' : 'les questions'} arrive${joueur ? '' : 'nt'} tout seul${joueur ? '' : 'es'}.</li>
    <li><span>🔄</span>Si tu recharges la page ou perds la connexion, tu retrouves ta place${joueur ? ' et ton score' : ', ton score et ton équipe'} sur le même téléphone.</li>
    <li><span>🟢</span>La pastille en haut à droite est verte quand tout est bien connecté.</li>
  </ul>`);
}

export function reglesViewer({ nbBonus = 3, duree = 10, ptsP1 = 1, ptsP2 = 2 } = {}) {
  return [
    avertissement(),
    carte('🎬', 'Le principe', `<p>Les joueurs s'affrontent en direct dans un quiz Marvel. Toi, tu joues en même temps qu'eux depuis ton téléphone :
      chaque question apparaît sur ton écran avec 4 propositions.</p>
      <ul class="liste-icones">
        <li><span>⏱️</span>Tu as <b>${duree} secondes</b> pour répondre. Après, ta réponse ne compte plus.</li>
        <li><span>✅</span>Quand l'animateur révèle la bonne réponse, tu vois si tu as juste et, parfois, une petite explication.</li>
      </ul>`),
    carte('🏁', 'Les deux phases', phases(ptsP1, ptsP2,
      `<p>En Phase 2, les joueurs choisissent tour à tour une case de la grille, chaque case cache une question.
        La vraie grille est montrée quelques secondes, puis elle redevient grise : ils doivent se souvenir où sont les thèmes.</p>${grilleMemo()}`)),
    carte('🤝', 'Ton équipe', `<p>Au début de la partie, tu es rattaché automatiquement à l'un des joueurs : tu fais partie de son équipe.
      Ton équipe est indiquée en haut de ton écran.</p>
      <ul class="liste-icones">
        <li><span>🎁</span>Chaque joueur a <b>${nbBonus} bonus</b> pour toute la partie : quand il hésite, il peut consulter l'avis de son équipe,
          c'est-à-dire la réponse la plus choisie par ses viewers et celle du meilleur viewer de l'équipe. <b>Tes réponses peuvent l'aider !</b></li>
        <li><span>📊</span>Le score de ton équipe est la <b>moyenne des points</b> de ses viewers, dès la première question.</li>
        <li><span>🎉</span>Le classement des équipes est là pour le fun : il ne change pas le score des joueurs.</li>
      </ul>`),
    carte('🏆', 'Les classements', `<p>Ton score et ta place s'affichent en haut de ton écran. Après chaque réponse, tu vois le top 10 des viewers
      et le classement des équipes. En cas d'égalité de points, le plus rapide (temps cumulé des bonnes réponses) passe devant.</p>`),
    bonAsavoir(false),
  ].join('');
}

export function reglesJoueur({ nbBonus = 3, duree = 10, ptsP1 = 1, ptsP2 = 2, ptsVol = 2, ptsDroit = 1 } = {}) {
  return [
    avertissement(),
    carte('🎬', 'Le principe', `<p>Tu affrontes les autres joueurs en direct. Chaque question apparaît sur ton téléphone avec 4 propositions,
      et en même temps à l'écran du live.</p>
      <ul class="liste-icones">
        <li><span>⚡</span>Pas de minuteur pour toi, mais <b>la vitesse compte</b> : à égalité de points, le plus rapide (temps cumulé des bonnes réponses) passe devant.</li>
        <li><span>✅</span>À la révélation, tu vois la bonne réponse, ton résultat et le classement.</li>
      </ul>`),
    carte('1️⃣', 'Phase 1 : 50 questions', `<p>Tous les joueurs répondent à toutes les questions. Chaque bonne réponse rapporte ${pts(ptsP1)}.</p>
      <p>Le classement de la Phase 1 décide de l'ordre de passage en Phase 2. En cas d'égalité, une <b>question de départage</b> :
        le premier qui répond juste passe devant.</p>`),
    carte('2️⃣', 'Phase 2 : la grille', `<ul class="liste-icones">
        <li><span>🎨</span>Chacun choisit <b>2 thèmes</b>, dans l'ordre du classement (du 1er au dernier, deux fois). Les thèmes que personne ne choisit deviennent des cases neutres.</li>
        <li><span>🧠</span>La vraie grille est montrée quelques secondes, puis elle redevient grise : <b>mémorise où sont les thèmes</b>.</li>
      </ul>${grilleMemo()}
      <ul class="liste-icones">
        <li><span>🗣️</span>À ton tour (chacun joue le même nombre de tours), annonce une case à voix haute.</li>
        <li><span>⚪</span>Case neutre ou de ton thème : ${pts(ptsP2)} si tu as juste.</li>
        <li><span>🦹</span>Case d'un adversaire = <b>vol</b> ! Vous répondez tous les deux, à l'aveugle. Voleur juste : ${pts(ptsVol)} pour lui.
          Sinon, le propriétaire juste : ${pts(ptsDroit)} (droit de réponse).</li>
      </ul>`),
    carte('🎁', `${nbBonus} bonus : l'avis de ton équipe`, `<p>Les viewers sont répartis en équipes, une par joueur. Tu as <b>${nbBonus} bonus</b> pour toute la partie
      (Phases 1 et 2, pas sur les départages).</p>
      <ul class="liste-icones">
        <li><span>👆</span>Avant de répondre, touche « Bonus » : à la fin du vote des viewers (${duree} s), tu vois la <b>réponse majoritaire</b>
          de ton équipe et celle de ton <b>meilleur viewer</b>.</li>
        <li><span>🤔</span>À toi de décider ensuite : tu n'es pas obligé de les suivre !</li>
      </ul>`),
    bonAsavoir(true),
  ].join('');
}

// Bloc à insérer dans un écran d'attente
export function blocRegles(pour, etat) {
  const p = etat?.partie ?? {};
  const opts = { nbBonus: p.nb_bonus ?? 3, duree: p.duree_viewers ?? 10 };
  const div = document.createElement('div');
  div.className = 'regles regles-attente';
  div.innerHTML = `<h2 class="regles-titre">En attendant : comment jouer</h2>${pour === 'joueur' ? reglesJoueur(opts) : reglesViewer(opts)}`;
  return div;
}
