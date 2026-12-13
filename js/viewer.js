// Écran viewer : 10 s pour répondre à chaque question, score perso, classements.
import { rpc, configOk } from './supa.js';
import { el, remplir, local, synchroniser, propositions, enteteTour, minuteur, maintenant, voyant, formatTemps, couleurEquipe, scoreEquipe, justification, rappelDefinitif, grille, memoActive, listeThemes, signatureThemes } from './jeu.js';
import { blocRegles } from './regles.js';

const $ = (s) => document.querySelector(s);
const CLE = 'quiz_viewer_jeton';

let moi = null;              // { jeton, id, pseudo, score, temps_ms, rang, equipe, equipe_nom, choix }
let etat = null;
const votes = new Map();     // tour_id -> choix
const majApresRevelation = new Set();
let cleAffichee = null;
let attenteFin = null;
let demandeEnCours = false;

// ------------------------------------------------------------ inscription / mise à jour
async function rejoindre(pseudo, jeton) {
  moi = await rpc('quiz_viewer_rejoindre', { p_pseudo: pseudo ?? '', p_jeton: jeton ?? null });
  local.ecrire(CLE, moi.jeton);
  if (moi.choix !== null && moi.choix !== undefined && etat?.tour) votes.set(etat.tour.id, moi.choix);
  $('#ecran-rejoindre').hidden = true;
  $('#ecran-jeu').hidden = false;
  afficherBandeau();
}

// relit score, rang et équipe auprès du serveur, étalé dans le temps pour ne pas tout envoyer d'un coup
function demanderMaj(delaiMax) {
  if (demandeEnCours || !moi) return;
  demandeEnCours = true;
  setTimeout(() => rejoindre('', moi.jeton)
    .then(() => afficher(true))
    .catch(() => {})
    .finally(() => { demandeEnCours = false; }), Math.random() * delaiMax);
}

$('#form-rejoindre').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#erreur-rejoindre');
  err.hidden = true;
  try {
    await rejoindre($('#pseudo').value);
    if (etat) afficher(true);
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  }
});

function afficherBandeau() {
  if (!moi) return;
  $('#moi-pseudo').textContent = moi.pseudo;
  const n = etat?.nb_viewers ?? 0;
  const rang = moi.score > 0 && n ? ` · ${moi.rang}${moi.rang === 1 ? 'er' : 'e'} sur ${n}` : '';
  $('#moi-equipe').textContent = (moi.equipe_nom ? `Équipe ${moi.equipe_nom}` : 'Équipe attribuée au début de la partie') + rang;
  document.body.style.setProperty('--equipe', moi.equipe !== null && moi.equipe !== undefined ? couleurEquipe(etat, moi.equipe) : 'var(--violet)');
  $('#moi-score').textContent = moi.score;
}

// ------------------------------------------------------------ vote
async function voter(tour, i) {
  if (votes.has(tour.id)) return;
  votes.set(tour.id, i);
  afficher(true);
  try {
    await rpc('quiz_viewer_voter', { p_jeton: moi.jeton, p_tour: tour.id, p_choix: i });
  } catch (ex) {
    votes.delete(tour.id);
    afficher(true);
    const m = el('p', { class: 'flash' }, ex.message);
    $('#zone').prepend(m);
    setTimeout(() => m.remove(), 4000);
  }
}

// ------------------------------------------------------------ classements
function classements() {
  const top = etat?.top_viewers ?? [];
  const equipes = [...(etat?.equipes ?? [])].sort((a, b) => b.score - a.score || a.temps_ms - b.temps_ms);
  return el('div', { class: 'classements' },
    equipes.length ? el('section', {},
      el('h3', {}, 'Équipes (moyenne par viewer)'),
      el('ol', { class: 'liste-classement' }, equipes.map(e => el('li', {
        class: e.numero === moi?.equipe ? 'moi' : '', style: `--c:${couleurEquipe(etat, e.numero)}`,
      }, el('span', {}, e.nom, el('span', { class: 'discret' }, ` · ${e.membres}`)), el('b', {}, scoreEquipe(e.score)))))) : null,
    top.length && top[0].score > 0 ? el('section', {},
      el('h3', {}, 'Top viewers'),
      el('ol', { class: 'liste-classement' }, top.filter(v => v.score > 0).map(v => el('li', { class: v.pseudo === moi?.pseudo ? 'moi' : '' },
        el('span', {}, v.pseudo), el('span', { class: 'discret' }, formatTemps(v.temps_ms)), el('b', {}, `${v.score} pts`))))) : null,
  );
}

// ------------------------------------------------------------ affichage
function afficher(force = false) {
  if (!moi) return;
  const zone = $('#zone');
  const tour = etat?.tour;
  const partie = etat?.partie;

  if (!partie) {
    remplir(zone, el('div', { class: 'attente' }, el('h2', {}, 'Aucune partie en cours'),
      el('p', { class: 'discret' }, 'Reste sur cette page, elle se mettra à jour toute seule.')));
    cleAffichee = null;
    return;
  }

  const ouvert = tour && tour.phase !== 0 && tour.etape !== 'revelee' && maintenant() < Date.parse(tour.fin_viewers);
  const memo = memoActive(etat);
  const cle = tour ? `${tour.id}-${tour.etape}-${ouvert}-${votes.get(tour.id)}-${moi.score}-${partie.ecran}-${signatureThemes(etat)}` : `attente-${partie.phase}-${etat.version}-${memo}`;
  clearTimeout(attenteFin);
  if (memo) attenteFin = setTimeout(() => afficher(), Date.parse(partie.memo_fin) - maintenant() + 50);
  if (!force && cle === cleAffichee) return;
  cleAffichee = cle;

  // Phase 2 : mémorisation de la grille, montrée à tous pendant quelques secondes
  if (!tour && memo) {
    remplir(zone, el('div', { class: 'attente attente-grille memo' },
      el('h2', {}, 'Mémorisez la grille !'),
      el('p', { class: 'discret' }, 'Les joueurs ont quelques secondes pour retenir où sont les thèmes.'),
      minuteur(new Date(Date.parse(partie.memo_fin) - partie.duree_memo * 1000).toISOString(), partie.memo_fin),
      grille(etat),
      listeThemes(etat, 'Thèmes des joueurs')));
    return;
  }

  if (!tour || partie.ecran === 'podium') {
    remplir(zone,
      el('div', { class: 'attente' },
        el('h2', {}, partie.ecran === 'podium' ? 'Merci d\'avoir joué !' : partie.phase === 0 ? 'La partie va bientôt commencer' : 'Prochaine question dans un instant…'),
        el('p', { class: 'discret' }, `${etat.nb_viewers} viewer${etat.nb_viewers > 1 ? 's' : ''} connecté${etat.nb_viewers > 1 ? 's' : ''}`)),
      partie.phase === 1 && partie.ecran !== 'podium' ? listeThemes(etat) : null,
      partie.phase === 0 ? blocRegles('viewer', etat) : classements());
    return;
  }

  const monChoix = votes.has(tour.id) ? votes.get(tour.id) : null;
  const revele = tour.etape === 'revelee';
  let statut;
  if (tour.phase === 0) {
    statut = el('p', { class: 'statut' }, revele ? 'Question de départage entre joueurs' : 'Question de départage : seuls les joueurs répondent');
  } else if (revele) {
    const juste = monChoix === tour.bonne_index;
    statut = el('p', { class: `statut ${monChoix === null ? '' : juste ? 'ok' : 'ko'}` },
      monChoix === null ? 'Pas de réponse cette fois.' : juste ? 'Bonne réponse !' : 'Raté !');
  } else if (ouvert) {
    statut = monChoix === null ? minuteur(tour.ouverte_le, tour.fin_viewers) : el('p', { class: 'statut' }, 'Réponse enregistrée ✓');
  } else {
    statut = el('p', { class: 'statut' }, monChoix === null ? 'Temps écoulé' : 'Réponse enregistrée ✓ · réponse bientôt révélée');
  }

  remplir(zone,
    el('div', { class: 'meta' }, enteteTour(tour, etat)),
    el('h2', { class: 'question' }, tour.question),
    propositions(tour, {
      choix: monChoix,
      bonne: revele ? tour.bonne_index : null,
      actif: ouvert && monChoix === null,
      onChoisir: (i) => voter(tour, i),
    }),
    ouvert && monChoix === null ? rappelDefinitif() : null,
    statut,
    justification(tour),
    revele ? classements() : null,
    revele && partie.phase === 1 ? listeThemes(etat) : null, // préparation de la Phase 2
  );

  // fin du minuteur : réafficher sans attendre de message
  if (ouvert) attenteFin = setTimeout(() => afficher(), Date.parse(tour.fin_viewers) - maintenant() + 50);
}

function surEtat(nouvel) {
  const ancien = etat;
  etat = nouvel;
  if (!moi) return;

  // partie relancée : on repart de zéro
  if (ancien?.partie?.id && nouvel.partie?.id !== ancien.partie.id) {
    local.effacer(CLE);
    location.reload();
    return;
  }
  // équipe attribuée au début de la Phase 2
  if ((moi.equipe === null || moi.equipe === undefined) && nouvel.partie?.phase >= 1) demanderMaj(4000);
  // score et rang mis à jour après chaque révélation où j'ai voté
  const t = nouvel.tour;
  if (t?.etape === 'revelee' && t.phase !== 0 && !majApresRevelation.has(t.id)) {
    majApresRevelation.add(t.id);
    if (votes.has(t.id)) demanderMaj(5000);
  }
  afficherBandeau();
  afficher();
}

// ------------------------------------------------------------ démarrage
async function demarrer() {
  if (!configOk) { document.body.textContent = 'Supabase non configuré.'; return; }
  const sync = synchroniser({ canal: 'quiz-public', onEtat: surEtat, onConnexion: voyant, secours: 8000 });
  const jeton = local.lire(CLE);
  if (jeton) {
    try {
      await sync.rafraichir();
      await rejoindre('', jeton);
      if (etat?.tour?.etape === 'revelee') majApresRevelation.add(etat.tour.id);
      afficher(true);
      return;
    } catch {
      local.effacer(CLE);
    }
  }
  $('#ecran-rejoindre').hidden = false;
}
demarrer();
