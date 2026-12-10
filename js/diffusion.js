// Écran de diffusion : capturé dans le logiciel de live (1920 x 1080).
// Jamais de programme, jamais de bonne réponse avant la révélation (le serveur ne l'envoie pas).
import { configOk } from './supa.js';
import {
  el, synchroniser, propositions, enteteTour, minuteur, maintenant, LETTRES,
  couleurJoueur, nomJoueur, formatTemps, classement, grille, couleurEquipe, justification, scoreEquipe, memoActive,
} from './jeu.js';

const $ = (s) => document.querySelector(s);
const pts = (n) => `${n} pt${n > 1 ? 's' : ''}`;
let etat = null;
let cleCentre = null;
let attenteFin = null;

// mise à l'échelle de la scène 1920x1080 dans la fenêtre
function ajuster() {
  const k = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  $('#scene').style.transform = `translate(-50%, -50%) scale(${k})`;
}
window.addEventListener('resize', ajuster);
ajuster();

const ecranCourant = () => {
  const e = etat?.partie?.ecran ?? 'accueil';
  if (e === 'question' && !etat.tour) return etat.partie.phase === 2 ? 'grille' : 'accueil';
  if (e === 'grille' && !etat.grille?.length) return 'accueil';
  return e;
};

function afficherJoueurs() {
  const tour = etat?.tour;
  const ecran = ecranCourant();
  const revele = tour?.etape === 'revelee';
  const surQuestion = ecran === 'question' && tour;
  $('#d-joueurs').replaceChildren(...(etat?.joueurs ?? []).map(j => {
    let etiquette = null;
    const sollicite = tour?.sollicites.includes(j.id);
    if (surQuestion && sollicite && !revele) {
      etiquette = tour.ont_repondu.includes(j.id) ? el('span', { class: 'puce ok' }, 'A répondu')
        : tour.bonus?.includes(j.id) ? el('span', { class: 'puce bonus' }, 'Bonus : demande à son équipe')
          : el('span', { class: 'puce' }, 'En réflexion…');
    } else if (surQuestion && sollicite && revele) {
      const r = tour.reponses?.find(x => x.joueur_id === j.id);
      etiquette = !r ? el('span', { class: 'puce' }, 'Pas de réponse')
        : el('span', { class: `puce ${r.correct ? 'ok' : 'ko'}` }, `${LETTRES[r.choix]} ${r.points > 0 ? `+${r.points}` : r.correct ? '✓' : '✗'}`);
    } else if (ecran === 'grille' && etat.joueur_du_tour === j.id && !tour) {
      etiquette = el('span', { class: 'puce ok' }, 'Choisit une case');
    }
    const actif = (surQuestion && sollicite) || (ecran === 'grille' && etat.joueur_du_tour === j.id);
    return el('div', { class: `d-joueur ${surQuestion && !sollicite ? 'eteint' : ''} ${actif ? 'actif' : ''}`, style: `--c:${couleurJoueur(etat, j.id)}` },
      el('div', { class: 'd-joueur-nom' }, j.nom),
      el('div', { class: 'd-joueur-score' }, String(j.score)),
      etiquette);
  }));
  $('#d-viewers').textContent = etat?.nb_viewers ? `${etat.nb_viewers} viewer${etat.nb_viewers > 1 ? 's' : ''}` : '';
}

function ecranAccueil() {
  const url = `${location.origin}${location.pathname.replace(/diffusion\.html$/, '')}viewer.html`;
  return el('div', { class: 'd-accueil' },
    el('div', { class: 'logo geant' }, 'Quiz du ', el('span', {}, 'Multivers')),
    el('p', { class: 'd-sous-titre' }, '100% Marvel'),
    el('p', { class: 'd-invite' }, 'Jouez avec nous : ', el('b', {}, url.replace(/^https?:\/\//, ''))));
}

function ecranClassement() {
  const joueurs = classement(etat.joueurs);
  const max = Math.max(1, ...joueurs.map(j => j.score));
  return el('div', { class: 'd-classement' },
    el('h2', {}, 'Classement'),
    joueurs.map((j, rang) => el('div', { class: 'd-ligne', style: `--c:${couleurJoueur(etat, j.id)}` },
      el('span', { class: 'd-rang' }, String(rang + 1)),
      el('span', { class: 'd-nom' }, j.nom),
      el('span', { class: 'd-barre' }, el('span', { style: `width:${(j.score / max) * 100}%` })),
      el('span', { class: 'd-pts' }, `${pts(j.score)}`),
      el('span', { class: 'd-equipe' }, formatTemps(j.temps_ms)))));
}

function ecranViewers() {
  const top = (etat.top_viewers ?? []).filter(v => v.score > 0);
  const equipes = [...(etat.equipes ?? [])].sort((a, b) => b.score - a.score || a.temps_ms - b.temps_ms);
  return el('div', { class: 'd-viewers-ecran' },
    el('section', {},
      el('h2', {}, 'Top viewers'),
      top.length ? el('ol', { class: 'd-top' }, top.map((v, i) => el('li', {},
        el('span', { class: 'd-rang-petit' }, String(i + 1)),
        el('span', { class: 'd-nom' }, v.pseudo),
        v.equipe !== null ? el('span', { class: 'pastille-couleur', style: `background:${couleurEquipe(etat, v.equipe)}` }) : null,
        el('b', {}, `${pts(v.score)}`))))
        : el('p', { class: 'd-legende' }, 'Pas encore de points')),
    equipes.length ? el('section', {},
      el('h2', {}, 'Équipes'), el('p', { class: 'd-legende', style: 'margin:-6px 0 14px;text-align:left' }, 'Moyenne des points par viewer'),
      el('div', { class: 'd-equipes' }, equipes.map((e, i) => el('div', { class: 'd-equipe-carte', style: `--c:${couleurEquipe(etat, e.numero)}` },
        el('span', { class: 'd-rang-petit' }, String(i + 1)),
        el('span', { class: 'd-nom' }, e.nom),
        el('span', { class: 'd-membres' }, `${e.membres} membre${e.membres > 1 ? 's' : ''}`),
        el('b', {}, scoreEquipe(e.score)))))) : null);
}

function ecranPodium() {
  const joueurs = classement(etat.joueurs);
  const [premier] = joueurs;
  const marche = (j, place) => j ? el('div', { class: `d-marche place-${place}`, style: `--c:${couleurJoueur(etat, j.id)}` },
    el('div', { class: 'd-marche-nom' }, j.nom),
    el("div", { class: "d-marche-pts" }, `${j.score} pt${j.score > 1 ? "s" : ""}`),
    el('div', { class: 'd-marche-bloc' }, String(place))) : el('div');
  const equipe = [...(etat.equipes ?? [])].sort((a, b) => b.score - a.score || a.temps_ms - b.temps_ms)[0];
  const viewer = (etat.top_viewers ?? [])[0];
  return el('div', { class: 'd-podium' },
    premier ? el('div', { class: 'd-vainqueur' },
      el('div', { class: 'd-vainqueur-titre' }, 'Vainqueur du Quiz du Multivers'),
      el('div', { class: 'd-vainqueur-nom', style: `--c:${couleurJoueur(etat, premier.id)}` }, premier.nom)) : null,
    el('div', { class: 'd-marches' }, marche(joueurs[1], 2), marche(joueurs[0], 1), marche(joueurs[2], 3)),
    el('div', { class: 'd-podium-bas' },
      joueurs[3] ? el('span', {}, `4e : ${joueurs[3].nom} · ${pts(joueurs[3].score)}`) : null,
      viewer?.score > 0 ? el('span', {}, `Meilleur viewer : ${viewer.pseudo} · ${pts(viewer.score)}`) : null,
      equipe?.score > 0 ? el('span', { style: `color:${couleurEquipe(etat, equipe.numero)}` }, `Équipe gagnante : ${equipe.nom}`) : null));
}

function ecranGrille() {
  const p = etat.partie;
  const fini = p.tour_p2 >= p.nb_tours_p2;
  const t = etat.tour;
  const memo = memoActive(etat);
  const prep = p.phase < 2; // préparation : grille grise, thèmes listés sans leur place
  const titre = prep ? 'La grille' : memo ? 'Mémorisez la grille !' : fini ? 'Fin de la grille' : 'Au tour de';
  return el('div', { class: 'd-grille' },
    el('div', { class: 'd-grille-info' },
      el('h2', {}, titre),
      memo ? minuteur(new Date(Date.parse(p.memo_fin) - p.duree_memo * 1000).toISOString(), p.memo_fin) : null,
      !fini && !prep && !memo ? el('div', { class: 'd-actif', style: `--c:${couleurJoueur(etat, etat.joueur_du_tour)}` }, nomJoueur(etat, etat.joueur_du_tour)) : null,
      !fini && !prep && !memo ? el('p', { class: 'd-legende' }, `Tour ${p.tour_p2 + (t && t.etape === 'revelee' ? 0 : 1)} / ${p.nb_tours_p2}`) : null,
      el('div', { class: 'd-legende-themes' },
        etat.joueurs.map(j => el('div', { style: `--c:${couleurJoueur(etat, j.id)}` },
          el('b', {}, j.nom), ' ', (etat.themes ?? []).filter(x => x.joueur_id === j.id).map(x => x.theme).join(' · '))),
        prep ? (etat.themes ?? []).filter(x => !x.joueur_id).map(x => el('div', { style: 'opacity:.8;--c:#4a4f66' }, x.theme)) : null,
        el('div', { style: 'opacity:.8;--c:#8a8fa8' }, el('b', {}, 'Neutre')))),
    grille(etat));
}

function ecranQuestion(tour) {
  const revele = tour.etape === 'revelee';
  const ouvertViewers = tour.phase !== 0 && !revele && maintenant() < Date.parse(tour.fin_viewers);
  const viewersVotent = tour.phase !== 0 && etat.nb_viewers > 0;
  return el('div', { class: 'd-question' },
    el('div', { class: 'd-texte' },
      el('h1', {}, tour.question),
      propositions(tour, { bonne: revele ? tour.bonne_index : null, stats: revele && viewersVotent ? tour.stats_viewers : null }),
      revele && viewersVotent ? el('p', { class: 'd-legende' }, 'Pourcentages : réponses des viewers') : null,
      justification(tour),
      ouvertViewers && viewersVotent ? minuteur(tour.ouverte_le, tour.fin_viewers) : null,
      !revele && !ouvertViewers && tour.etape === 'fermee' ? el('p', { class: 'd-legende' }, 'Réponses fermées') : null));
}

function afficher() {
  const tour = etat?.tour;
  const ecran = ecranCourant();
  $('#d-meta').textContent = tour && ecran === 'question' ? enteteTour(tour, etat)
    : ecran === 'grille' ? 'Phase 2 · La grille' : ecran === 'podium' ? 'Résultats' : etat?.partie?.phase === 1 ? 'Phase 1' : '';
  afficherJoueurs();

  // on ne reconstruit le centre que s'il change (évite de relancer le minuteur)
  const ouvertViewers = tour && tour.etape !== 'revelee' && maintenant() < Date.parse(tour.fin_viewers);
  const cle = !etat?.partie ? 'vide'
    : ecran === 'question' ? `q-${tour.id}-${tour.etape}-${ouvertViewers}`
      : ecran === 'accueil' ? 'accueil' : `${ecran}-${etat.version}-${memoActive(etat)}`;
  if (cle === cleCentre) return;
  cleCentre = cle;

  const vues = { accueil: ecranAccueil, classement: ecranClassement, viewers: ecranViewers, grille: ecranGrille, podium: ecranPodium };
  $('#d-centre').replaceChildren(!etat?.partie ? ecranAccueil()
    : ecran === 'question' ? ecranQuestion(tour) : (vues[ecran] ?? ecranAccueil)());

  clearTimeout(attenteFin);
  if (ecran === 'question' && ouvertViewers) attenteFin = setTimeout(afficher, Date.parse(tour.fin_viewers) - maintenant() + 50);
  else if (memoActive(etat)) attenteFin = setTimeout(afficher, Date.parse(etat.partie.memo_fin) - maintenant() + 50);
}

if (configOk) {
  synchroniser({
    canal: 'quiz-plateau',
    onEtat: (e) => { etat = e; afficher(); },
    secours: 2000,
    garde: 15000,
  });
} else {
  $('#d-centre').textContent = 'Supabase non configuré.';
}
