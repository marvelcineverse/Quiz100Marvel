// Écran joueur : rejoindre avec le code, répondre quand on est sollicité.
import { rpc, configOk } from './supa.js';
import {
  el, remplir, local, synchroniser, propositions, enteteTour, voyant, minuteur, maintenant, LETTRES, justification, rappelDefinitif, couleurEquipe,
  couleurJoueur, nomJoueur, formatTemps, grille, classement, scoreEquipe, memoActive, listeThemes, signatureThemes,
} from './jeu.js';
import { blocRegles } from './regles.js';

const $ = (s) => document.querySelector(s);
const CLE = 'quiz_joueur_jeton';

let moi = null;             // { id, nom, jeton }
let etat = null;
const reponses = new Map(); // tour_id -> choix
let envoiEnCours = false;
let cleAffichee = null;
let finMemo = null;         // réaffichage à la fin de la mémorisation de la grille
const aides = new Map();    // tour_id -> { pret, data } : avis de l'équipe (bonus)

async function chargerMoi(jeton) {
  const m = await rpc('quiz_joueur_moi', { p_jeton: jeton });
  moi = { ...m, jeton };
  if (m.tour_id && m.choix !== null && m.choix !== undefined) reponses.set(m.tour_id, m.choix);
  local.ecrire(CLE, jeton);
  $('#ecran-rejoindre').hidden = true;
  $('#ecran-jeu').hidden = false;
}

$('#form-rejoindre').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#erreur-rejoindre');
  err.hidden = true;
  try {
    const r = await rpc('quiz_joueur_rejoindre', { p_code: $('#code').value, p_nom: $('#nom').value });
    await chargerMoi(r.jeton);
    afficher(true);
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  }
});

function flash(txt) {
  const m = el('p', { class: 'flash' }, txt);
  $('#zone').prepend(m);
  setTimeout(() => m.remove(), 4000);
}

async function repondre(tour, i) {
  if (envoiEnCours || reponses.has(tour.id)) return;
  envoiEnCours = true;
  reponses.set(tour.id, i);
  afficher(true);
  try {
    await rpc('quiz_joueur_repondre', { p_jeton: moi.jeton, p_tour: tour.id, p_choix: i });
  } catch (ex) {
    if (!/déjà répondu/.test(ex.message)) reponses.delete(tour.id);
    afficher(true);
    flash(ex.message);
  } finally {
    envoiEnCours = false;
  }
}

const rangTexte = (r, n) => `${r}${r === 1 ? 'er' : 'e'} sur ${n}`;

// Message d'en-tête selon le rôle du joueur dans la question
function roleMessage(tour) {
  const sollicite = tour.sollicites.includes(moi.id);
  if (tour.phase === 0) return sollicite ? 'Question de départage : le premier qui répond juste gagne !' : 'Question de départage entre d\'autres joueurs';
  if (tour.phase === 1) return null;
  if (!sollicite) {
    return tour.proprietaire
      ? `${nomJoueur(etat, tour.joueur_actif)} tente de voler ${nomJoueur(etat, tour.proprietaire)}`
      : `Au tour de ${nomJoueur(etat, tour.joueur_actif)}`;
  }
  if (tour.proprietaire === moi.id) return `${nomJoueur(etat, tour.joueur_actif)} vole ton thème ! Droit de réponse : réponds à l'aveugle`;
  if (tour.proprietaire) return `Vol sur le thème de ${nomJoueur(etat, tour.proprietaire)} : réponds à l'aveugle`;
  return 'À toi de jouer !';
}

// ------------------------------------------------------------ bonus
async function activerBonus(tour, restants) {
  if (!confirm(`Utiliser un bonus pour voir l'avis de ton équipe ? (${restants} restant${restants > 1 ? 's' : ''})`)) return;
  try {
    await rpc('quiz_joueur_bonus', { p_jeton: moi.jeton, p_tour: tour.id });
    aides.set(tour.id, { pret: false });
    afficher(true);
    chargerAide(tour);
  } catch (ex) { flash(ex.message); }
}

async function chargerAide(tour) {
  try {
    const r = await rpc('quiz_joueur_aide', { p_jeton: moi.jeton, p_tour: tour.id });
    if (r.attendre) {
      setTimeout(() => chargerAide(tour), Math.max(300, Date.parse(r.fin_viewers) - maintenant() + 300));
      return;
    }
    aides.set(tour.id, { pret: true, data: r });
    afficher(true);
  } catch (ex) {
    setTimeout(() => chargerAide(tour), 2000);
  }
}

function blocBonus(tour, moiEtat, ouvert) {
  if (tour.phase === 0 || tour.etape === 'revelee' || !tour.sollicites.includes(moi.id)) return null;
  const aide = aides.get(tour.id);
  if (!aide && tour.bonus?.includes(moi.id)) { // rechargement de page
    aides.set(tour.id, { pret: false });
    chargerAide(tour);
    return blocBonus(tour, moiEtat, ouvert);
  }
  if (!aide) {
    if (!ouvert) return null;
    const n = moiEtat.bonus_restants ?? 0;
    return n > 0
      ? el('button', { class: 'btn btn-secondaire bonus', type: 'button', onclick: () => activerBonus(tour, n) },
        `🎁 Bonus : avis de mon équipe (${n} restant${n > 1 ? 's' : ''})`)
      : el('p', { class: 'discret', style: 'text-align:center' }, 'Plus de bonus disponible');
  }
  if (!aide.pret) {
    return el('div', { class: 'aide' },
      el('b', {}, '🎁 Bonus activé'),
      el('p', { class: 'discret' }, 'L\'avis de ton équipe s\'affiche à la fin du vote des viewers.'),
      maintenant() < Date.parse(tour.fin_viewers) ? minuteur(tour.ouverte_le, tour.fin_viewers) : null);
  }
  const d = aide.data;
  const total = d.stats.reduce((a, b) => a + b, 0);
  const libelle = (i) => `${LETTRES[i]} · ${tour.propositions[i]}`;
  return el('div', { class: 'aide' },
    el('b', {}, `🎁 Avis de ton équipe (${total} vote${total > 1 ? 's' : ''} sur ${d.membres} viewer${d.membres > 1 ? 's' : ''})`),
    total === 0 ? el('p', {}, 'Personne de ton équipe n\'a voté sur cette question.')
      : el('p', {}, d.majorite.length > 1 ? 'Égalité : ' : 'Réponse majoritaire : ',
        el('b', {}, d.majorite.map(libelle).join(' / ')),
        ` (${Math.round((d.stats[d.majorite[0]] / total) * 100)} %)`),
    d.meilleur ? el('p', {}, `Meilleur viewer de ton équipe (${d.meilleur.pseudo}) : `, el('b', {}, libelle(d.meilleur.choix))) : null);
}

function afficher(force = false) {
  if (!moi || !etat) return;
  const zone = $('#zone');
  const p = etat.partie;
  const joueurs = etat.joueurs ?? [];
  const moiEtat = joueurs.find(j => j.id === moi.id);

  // bandeau
  $('#moi-nom').textContent = moi.nom;
  $('#moi-score').textContent = moiEtat?.score ?? 0;
  const place = classement(joueurs).findIndex(j => j.id === moi.id) + 1; // classement (pas l'ordre de passage)
  $('#moi-rang').textContent = moiEtat && p?.phase > 0 ? `${rangTexte(place, joueurs.length)} · ${formatTemps(moiEtat.temps_ms)}` : '';
  document.body.style.setProperty('--equipe', moiEtat ? couleurJoueur(etat, moi.id) : 'var(--violet)');

  if (!moiEtat) {
    remplir(zone, el('div', { class: 'attente' }, el('h2', {}, 'Tu ne fais plus partie de la partie'),
      el('button', { class: 'btn btn-secondaire', onclick: () => { local.effacer(CLE); location.reload(); } }, 'Rejoindre à nouveau')));
    return;
  }

  const tour = etat.tour;
  const cle = tour
    ? `${tour.id}-${tour.etape}-${reponses.get(tour.id)}-${tour.ont_repondu.length}-${p?.ecran}-${moiEtat.bonus_restants}-${aides.get(tour.id)?.pret}-${signatureThemes(etat)}`
    : `attente-${p?.phase}-${p?.ecran}-${p?.tour_p2}-${etat.version}-${memoActive(etat)}`;
  clearTimeout(finMemo);
  if (memoActive(etat)) finMemo = setTimeout(() => afficher(), Date.parse(p.memo_fin) - maintenant() + 50);
  if (!force && cle === cleAffichee) return;
  cleAffichee = cle;

  if (!tour || p?.ecran === 'podium') {
    remplir(zone, attente());
    return;
  }

  const sollicite = tour.sollicites.includes(moi.id);
  const revele = tour.etape === 'revelee';
  const repServeur = revele ? tour.reponses?.find(x => x.joueur_id === moi.id)?.choix : undefined;
  const monChoix = reponses.has(tour.id) ? reponses.get(tour.id) : (repServeur ?? null);
  const dejaRepondu = monChoix !== null || tour.ont_repondu.includes(moi.id);
  const ouvert = sollicite && tour.etape === 'question' && !dejaRepondu;

  let statut;
  if (revele) {
    const r = tour.reponses?.find(x => x.joueur_id === moi.id);
    if (!sollicite) statut = null;
    else if (!r) statut = el('p', { class: 'statut' }, 'Pas de réponse.');
    else if (r.points > 0) statut = el('p', { class: 'statut ok' }, `Bonne réponse ! +${r.points} pt${r.points > 1 ? 's' : ''}`);
    else if (r.correct) statut = el('p', { class: 'statut' }, tour.phase === 0 ? 'Juste, mais quelqu\'un a été plus rapide !' : 'Juste, mais le voleur a trouvé avant toi.');
    else statut = el('p', { class: 'statut ko' }, 'Raté !');
  } else if (!sollicite) {
    statut = el('p', { class: 'statut' }, 'Tu ne réponds pas à cette question.');
  } else if (dejaRepondu) {
    const attendus = tour.sollicites.length - tour.ont_repondu.length;
    statut = el('p', { class: 'statut' }, attendus > 0 ? `Réponse envoyée ✓ · en attente de ${attendus} joueur${attendus > 1 ? 's' : ''}` : 'Réponse envoyée ✓');
  } else if (tour.etape === 'fermee') {
    statut = el('p', { class: 'statut ko' }, 'Réponses fermées');
  } else {
    statut = null;
  }

  const role = roleMessage(tour);
  remplir(zone,
    el('div', { class: 'meta' }, enteteTour(tour, etat)),
    role ? el('p', { class: `role ${sollicite ? 'actif' : ''}` }, role) : null,
    el('h2', { class: 'question' }, tour.question),
    propositions(tour, { choix: monChoix, bonne: revele ? tour.bonne_index : null, actif: ouvert, onChoisir: (i) => repondre(tour, i) }),
    ouvert ? rappelDefinitif() : null,
    statut,
    justification(tour),
    revele ? classements() : null,
    revele && p.phase === 1 ? listeThemes(etat) : null, // préparation de la Phase 2
    blocBonus(tour, moiEtat, ouvert),
    // Phase 2 : après la révélation, la grille et le prochain joueur
    revele && tour.phase === 2 ? attente() : null,
  );
}

// Classement des joueurs (et des équipes en Phase 2), affiché après chaque révélation
function classements() {
  const joueurs = classement(etat.joueurs);
  const equipes = etat.partie.phase === 2 ? [...(etat.equipes ?? [])].sort((a, b) => b.score - a.score || a.temps_ms - b.temps_ms) : [];
  return el('div', { class: 'classements' },
    el('section', {}, el('h3', {}, 'Classement'),
      el('ol', { class: 'liste-classement' }, joueurs.map(j => el('li', { class: j.id === moi.id ? 'moi' : '', style: `--c:${couleurJoueur(etat, j.id)}` },
        el('span', {}, j.nom), el('span', { class: 'discret' }, formatTemps(j.temps_ms)), el('b', {}, `${j.score} pt${j.score > 1 ? 's' : ''}`))))),
    equipes.length ? el('section', {}, el('h3', {}, 'Équipes de viewers'),
      el('ol', { class: 'liste-classement' }, equipes.map(e => el('li', { class: e.joueur_id === moi.id ? 'moi' : '', style: `--c:${couleurEquipe(etat, e.numero)}` },
        el('span', {}, `Équipe ${e.nom}`, el('span', { class: 'discret' }, ` · ${e.membres}`)), el('b', {}, scoreEquipe(e.score)))))) : null);
}

function attente() {
  const p = etat.partie;
  if (!p) return el('div', { class: 'attente' }, el('h2', {}, 'Partie terminée'));
  if (p.ecran === 'podium') {
    const rang = classement(etat.joueurs).findIndex(j => j.id === moi.id) + 1;
    return el('div', { class: 'attente' },
      el('h2', {}, rang === 1 ? 'Tu as gagné le Quiz du Multivers ! 🏆' : `Tu termines ${rang}e`),
      el('p', { class: 'discret' }, 'Merci d\'avoir joué !'));
  }
  if (p.phase === 0) {
    return el('div', { class: 'attente' }, el('h2', {}, 'Tu es bien inscrit !'),
      el('p', { class: 'discret' }, `Joueurs : ${etat.joueurs.map(j => j.nom).join(', ')}`),
      blocRegles('joueur', etat));
  }
  if (p.phase === 1) {
    return el('div', { class: 'attente' }, el('h2', {}, 'Prochaine question dans un instant…'),
      el('p', { class: 'discret' }, 'Garde cette page ouverte.'),
      listeThemes(etat));
  }
  // Phase 2 : grille et joueur du tour
  const mesThemes = (etat.themes ?? []).filter(t => t.joueur_id === moi.id).map(t => t.theme);
  if (memoActive(etat)) {
    return el('div', { class: 'attente attente-grille memo' },
      el('h2', {}, 'Mémorise la grille !'),
      el('p', { class: 'discret' }, 'Ensuite, les cases redeviennent grises : retiens où sont tes thèmes et ceux des autres.'),
      minuteur(new Date(Date.parse(p.memo_fin) - p.duree_memo * 1000).toISOString(), p.memo_fin),
      mesThemes.length ? el('p', { class: 'discret' }, `Tes thèmes : ${mesThemes.join(' · ')}`) : null,
      grille(etat),
      listeThemes(etat, 'Thèmes des joueurs'));
  }
  const aMoi = etat.joueur_du_tour === moi.id;
  const fini = p.tour_p2 >= p.nb_tours_p2;
  return el('div', { class: 'attente attente-grille' },
    el('h2', {}, fini ? 'Fin de la Phase 2' : aMoi ? 'À toi de choisir une case !' : `Au tour de ${nomJoueur(etat, etat.joueur_du_tour)}`),
    !fini ? el('p', { class: 'discret' }, `Tour ${p.tour_p2 + 1} / ${p.nb_tours_p2}${aMoi ? ' · annonce ta case à voix haute' : ''}`) : null,
    mesThemes.length ? el('p', { class: 'discret' }, `Tes thèmes : ${mesThemes.join(' · ')}`) : null,
    grille(etat),
    listeThemes(etat, 'Thèmes des joueurs'),
  );
}

function surEtat(nouvel) {
  if (etat?.partie?.id && nouvel.partie?.id !== etat.partie.id) {
    local.effacer(CLE);
    location.reload();
    return;
  }
  etat = nouvel;
  afficher();
}

async function demarrer() {
  if (!configOk) { document.body.textContent = 'Supabase non configuré.'; return; }
  const jeton = local.lire(CLE);
  if (jeton) {
    try { await chargerMoi(jeton); } catch { local.effacer(CLE); moi = null; }
  }
  if (!moi) $('#ecran-rejoindre').hidden = false;
  const code = new URLSearchParams(location.search).get('code');
  if (code) $('#code').value = code;
  synchroniser({ canal: 'quiz-plateau', onEtat: surEtat, onConnexion: voyant, secours: 3000, garde: 20000 });
}
demarrer();
