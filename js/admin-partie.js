// Onglet "Partie" de l'admin : partie, Phase 1, préparation et pilotage de la Phase 2.
import { rpc } from './supa.js';
import {
  el, remplir, synchroniser, propositions, enteteTour, minuteur, maintenant, voyant, LETTRES,
  couleurJoueur, couleurEquipe, scoreEquipe, nomJoueur, nomCase, formatTemps, classement, grille, memoActive,
} from './jeu.js';
import { reglesViewer, reglesJoueur } from './regles.js';

const $ = (s) => document.querySelector(s);
let code = null;
let questions = [];
let etat = null;
let sync = null;
let suivi = null;
let cleTour = null;
let caseChoisie = null;
let finMemoAdmin = null;
const revelationsAuto = new Set();

function toast(msg, erreur = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('erreur', erreur);
  t.hidden = false;
  clearTimeout(toast.m);
  toast.m = setTimeout(() => { t.hidden = true; }, erreur ? 6000 : 2500);
}

// Appelle une action admin et applique l'état renvoyé
async function action(nom, args = {}, bouton = null) {
  if (bouton) bouton.disabled = true;
  try {
    const e = await rpc(nom, { p_code: code, ...args });
    if (e && typeof e === 'object' && 'version' in e) sync.appliquer(e);
    return e ?? true;
  } catch (ex) {
    toast(ex.message, true);
    return null;
  } finally {
    if (bouton) bouton.disabled = false;
  }
}

const phase = () => etat?.partie?.phase ?? -1;
const tourEnCours = () => etat?.tour && etat.tour.etape !== 'revelee';
const qParId = (id) => questions.find(q => q.id === id);
const estPhase = (q, n) => String(q.phase_jeu ?? '').replace(/\D/g, '') === String(n);
const pastille = (couleur) => el('span', { class: 'pastille-couleur', style: `background:${couleur}` });

// Fiche complète d'une question (admin uniquement)
function ficheQuestion(q, { bonne = true } = {}) {
  if (!q) return el('p', { class: 'erreur' }, 'Question introuvable dans la liste (recharge l\'onglet Questions).');
  return el('div', { class: 'fiche-admin' },
    el('div', { class: 'meta' }, [q.id, q.programme, q.difficulte, estPhase(q, 2) ? q.theme : null].filter(Boolean).join(' · ')),
    el('p', { class: 'apercu-question' }, q.question),
    bonne ? el('p', {}, 'Réponse : ', el('b', { class: 'bonne-txt' }, q.bonne_reponse),
      el('span', { class: 'discret' }, ` · ${[q.mauvaise_1, q.mauvaise_2, q.mauvaise_3].join(' · ')}`)) : null,
    q.source ? el('p', { class: 'discret source' }, `Source : ${q.source}`) : null,
  );
}

// ------------------------------------------------------------ partie et joueurs
function afficherPartie() {
  const p = etat?.partie;
  const libelle = !p ? 'Aucune partie' : ['Inscriptions ouvertes', 'Phase 1', 'Phase 2'][p.phase];
  const lienJoueurs = p ? `${location.origin}${location.pathname.replace(/admin\.html$/, '')}joueur.html?code=${etat.code}` : '';
  remplir($('#p-infos'),
    p ? el('div', {}, el('div', { class: 'discret' }, 'Code joueurs'), el('div', { class: 'code-partie' }, etat.code ?? '')) : null,
    p?.phase === 0 ? el('p', { class: 'lien-joueurs' },
      el('span', { class: 'discret' }, 'Lien à envoyer aux 4 joueurs (pas affiché sur l\'accueil) : '),
      el('code', {}, lienJoueurs),
      el('button', {
        class: 'btn btn-discret btn-petit', type: 'button',
        onclick: () => navigator.clipboard?.writeText(lienJoueurs).then(() => toast('Lien copié'), () => toast('Copie impossible', true)),
      }, 'Copier')) : null,
    el('p', {}, el('b', {}, libelle), p ? ` · ${etat.nb_viewers} viewer${etat.nb_viewers > 1 ? 's' : ''}` : ''),
  );
  $('#btn-demarrer-p1').hidden = p?.phase !== 0;

  const joueurs = p?.phase === 0 ? etat.joueurs : classement(etat?.joueurs);
  remplir($('#p-joueurs'), (joueurs ?? []).map(j => el('li', { style: `--c:${couleurJoueur(etat, j.id)}` },
    el('span', {}, j.nom),
    p?.phase > 0 ? el('span', { class: 'discret', title: 'Temps cumulé des bonnes réponses' }, formatTemps(j.temps_ms)) : null,
    p?.phase > 0 ? el('span', { class: 'discret', title: 'Bonus restants' }, `🎁${j.bonus_restants}`) : null,
    el('b', {}, `${j.score} pt${j.score > 1 ? 's' : ''}`),
    p?.phase === 0 ? el('button', {
      class: 'btn btn-discret btn-petit', title: 'Retirer',
      onclick: (e) => confirm(`Retirer ${j.nom} ?`) && action('quiz_admin_retirer_joueur', { p_joueur: j.id }, e.target),
    }, '✕') : null,
  )));
  $('#p-joueurs-aide').textContent = !p ? 'Crée une partie pour obtenir un code.'
    : p.phase === 0 ? '4 joueurs maximum. Ils rejoignent avec le lien ci-dessus.'
      : 'Classement : points, puis plus petit temps cumulé.';

  document.querySelectorAll('#p-ecrans [data-ecran]').forEach(b => b.classList.toggle('btn-secondaire', b.dataset.ecran === p?.ecran));

  // réglages (sans écraser une saisie en cours)
  const f = $('#form-reglages');
  if (etat?.reglages && !f.contains(document.activeElement)) {
    for (const champ of f.elements) {
      if (!champ.name || !(champ.name in etat.reglages)) continue;
      if (champ.type === 'checkbox') champ.checked = !!etat.reglages[champ.name];
      else champ.value = etat.reglages[champ.name];
    }
  }
}

$('#btn-nouvelle').addEventListener('click', (e) => {
  if (etat?.partie && !confirm('Terminer la partie actuelle et en créer une nouvelle ? Joueurs et viewers devront rejoindre à nouveau.')) return;
  action('quiz_admin_nouvelle_partie', {}, e.target);
});
$('#btn-demarrer-p1').addEventListener('click', (e) => {
  if (!confirm(`Démarrer la Phase 1 avec ${etat?.joueurs?.length ?? 0} joueur(s) ? Plus personne ne pourra rejoindre comme joueur, et les viewers seront répartis dans une équipe par joueur.`)) return;
  action('quiz_admin_demarrer_p1', {}, e.target);
});
document.querySelectorAll('#p-ecrans [data-ecran]').forEach(b => b.addEventListener('click', () => action('quiz_admin_ecran', { p_ecran: b.dataset.ecran }, b)));
$('#form-reglages').addEventListener('submit', (e) => {
  e.preventDefault();
  const r = {};
  for (const champ of e.target.elements) {
    if (!champ.name) continue;
    r[champ.name] = champ.type === 'checkbox' ? champ.checked : Number(champ.value);
  }
  action('quiz_admin_reglages', { p_reglages: r }).then(x => x && toast('Réglages enregistrés'));
});

// ------------------------------------------------------------ viewers
function afficherViewers() {
  const top = (etat?.top_viewers ?? []).filter(v => v.score > 0);
  const equipes = [...(etat?.equipes ?? [])].sort((a, b) => b.score - a.score || a.temps_ms - b.temps_ms);
  const nomEquipe = (n) => etat.equipes?.find(e => e.numero === n)?.nom;
  remplir($('#v-classements'),
    el('p', {}, el('b', {}, `${etat?.nb_viewers ?? 0} viewer${etat?.nb_viewers > 1 ? 's' : ''}`)),
    equipes.length ? el('div', {}, el('h3', {}, 'Équipes (moyenne par viewer)'),
      el('ol', { class: 'liste-joueurs' }, equipes.map(e => el('li', { style: `--c:${couleurEquipe(etat, e.numero)}` },
        el('span', {}, e.nom, el('span', { class: 'discret' }, ` · ${e.membres}`)),
        el('span', { class: 'discret' }, formatTemps(e.temps_ms)),
        el('b', {}, scoreEquipe(e.score))))))
      : el('p', { class: 'discret' }, 'Les équipes (une par joueur) sont créées au démarrage de la Phase 1.'),
    el('h3', {}, 'Top 10'),
    top.length ? el('ol', { class: 'liste-joueurs' }, top.map(v => el('li', { style: v.equipe !== null ? `--c:${couleurEquipe(etat, v.equipe)}` : '' },
      el('span', {}, v.pseudo, v.equipe !== null ? el('span', { class: 'discret' }, ` · ${nomEquipe(v.equipe) ?? ''}`) : null),
      el('span', { class: 'discret' }, formatTemps(v.temps_ms)),
      el('b', {}, `${v.score} pt${v.score > 1 ? 's' : ''}`))))
      : el('p', { class: 'discret' }, 'Pas encore de points.'),
  );
  const test = !!etat?.reglages?.mode_test;
  document.querySelectorAll('.mode-test').forEach(x => { x.hidden = !test; });
  $('#btn-test-reponses').disabled = !tourEnCours();
  $('#btn-test-joueurs').disabled = !tourEnCours();
}

$('#form-test-viewers').addEventListener('submit', (e) => {
  e.preventDefault();
  action('quiz_admin_test_viewers', { p_nb: Number(e.target.nb.value) }, e.submitter).then(x => x && toast('Viewers fictifs créés'));
});
$('#btn-test-reponses').addEventListener('click', (e) => action('quiz_admin_test_reponses', { p_cible: 'viewers' }, e.target));
$('#btn-test-joueurs').addEventListener('click', (e) => action('quiz_admin_test_reponses', { p_cible: 'joueurs' }, e.target));

// ------------------------------------------------------------ question en cours
function afficherTour() {
  const t = etat?.tour;
  const corps = $('#t-corps');
  $('#btn-cloturer').hidden = !t || t.etape === 'revelee';
  $('#btn-annuler').hidden = !t;

  if (!t) {
    $('#t-titre').textContent = 'Question en cours';
    remplir(corps, el('p', { class: 'discret' }, phase() < 1 ? 'Crée une partie, attends les joueurs, puis démarre la Phase 1.'
      : phase() === 1 ? 'Lance la prochaine question de la Phase 1 ci-dessous.' : 'Clique une case de la grille ci-dessous.'));
    return;
  }

  $('#t-titre').textContent = enteteTour(t, etat);
  const totalViewers = (t.stats_viewers ?? []).reduce((a, b) => a + b, 0);
  const viewersOuverts = t.phase !== 0 && t.etape !== 'revelee' && maintenant() < Date.parse(t.fin_viewers);
  const cle = `${t.id}-${t.etape}-${viewersOuverts}`;
  const reconstruire = cle !== cleTour;
  cleTour = cle;

  const lignes = t.sollicites.map(id => {
    const r = t.reponses?.find(x => x.joueur_id === id);
    const role = t.phase === 2 && t.proprietaire ? (id === t.proprietaire ? ' (droit de réponse)' : ' (voleur)') : '';
    return el('tr', {},
      el('td', { style: `border-left:4px solid ${couleurJoueur(etat, id)}` }, nomJoueur(etat, id) + role + (t.bonus?.includes(id) ? ' 🎁' : '')),
      el('td', {}, r ? `${LETTRES[r.choix]} · ${t.propositions[r.choix]}` : el('span', { class: 'discret' }, 'en réflexion…')),
      el('td', { class: r ? (r.correct ? 'ok' : 'ko') : '' }, r ? (r.correct ? '✓' : '✗') : ''),
      el('td', { class: 'discret' }, r ? formatTemps(r.temps_ms) : ''),
      el('td', {}, t.etape === 'revelee' && r ? `${r.points > 0 ? '+' : ''}${r.points}${t.gagnant_id === id ? ' 🏆' : ''}` : ''),
    );
  });

  const blocViewers = t.phase === 0 ? null
    : viewersOuverts ? (reconstruire ? minuteur(t.ouverte_le, t.fin_viewers) : corps.querySelector('.minuteur'))
      : el('p', { class: 'discret' }, `Viewers : ${totalViewers} réponse${totalViewers > 1 ? 's' : ''} · vote terminé`);

  remplir(corps,
    el('div', { class: 'meta' }, [t.question_id, t.programme, t.difficulte, t.phase === 2 ? t.theme : null].filter(Boolean).join(' · ')),
    el('p', { class: 'apercu-question' }, t.question),
    propositions(t, { bonne: t.bonne_index, stats: totalViewers ? t.stats_viewers : null }),
    t.source ? el('p', { class: 'discret source' }, `Source : ${t.source}`) : null,
    blocViewers,
    el('table', { class: 'reponses-joueurs' }, el('tbody', {}, lignes)),
  );
}

async function cloturer(bouton, auto = false) {
  const t = etat?.tour;
  if (!t || t.etape === 'revelee') return;
  if (!auto) {
    const reste = t.phase === 0 ? 0 : Math.ceil((Date.parse(t.fin_viewers) - maintenant()) / 1000);
    const manquants = t.sollicites.length - (t.ont_repondu?.length ?? 0);
    const alertes = [];
    if (reste > 0 && etat.nb_viewers > 0) alertes.push(`les viewers ont encore ${reste} s`);
    if (manquants > 0) alertes.push(`${manquants} joueur(s) n'ont pas répondu`);
    if (alertes.length && !confirm(`Clôturer maintenant ? Attention : ${alertes.join(' et ')}.`)) return;
  }
  await action('quiz_admin_reveler', {}, bouton);
}
$('#btn-cloturer').addEventListener('click', (e) => cloturer(e.target));
$('#btn-annuler').addEventListener('click', (e) => {
  if (!confirm(etat?.tour?.etape === 'revelee'
    ? 'Annuler cette question ? Les points et temps donnés seront retirés (joueurs, viewers, équipes).'
    : 'Annuler cette question ? Les réponses déjà données seront effacées.')) return;
  action('quiz_admin_annuler', {}, e.target);
});

// Révélation automatique : tous les sollicités ont répondu et le minuteur viewers est écoulé
function verifierAuto() {
  const t = etat?.tour;
  if (!t || t.etape === 'revelee' || !$('#auto-reveler').checked || revelationsAuto.has(t.id)) return;
  const tousRepondu = (t.ont_repondu?.length ?? 0) >= t.sollicites.length;
  const viewersFini = t.phase === 0 || !etat.nb_viewers || maintenant() >= Date.parse(t.fin_viewers) + 1200;
  if (tousRepondu && viewersFini) {
    revelationsAuto.add(t.id);
    cloturer(null, true);
  }
}

// ------------------------------------------------------------ Phase 1
function ordreP1() {
  return questions.filter(q => estPhase(q, 1) && q.jouable && !q.retiree)
    .sort((a, b) => (a.rang_p1 ?? 1e9) - (b.rang_p1 ?? 1e9) || a.id.localeCompare(b.id, 'fr', { numeric: true }));
}

async function enregistrerOrdreP1(ids) {
  const ok = await action('quiz_admin_ordre_p1', { p_ids: ids });
  if (ok) {
    ids.forEach((id, i) => { const q = qParId(id); if (q) q.rang_p1 = i + 1; });
    afficherP1();
  }
}

function afficherP1() {
  const bloc = $('#bloc-p1');
  bloc.hidden = phase() > 1;
  if (bloc.hidden) return;
  const liste = ordreP1();
  const jouees = new Set(etat?.questions_jouees ?? []);
  const prochaine = liste.find(q => !jouees.has(q.id));
  const peutLancer = phase() === 1 && !tourEnCours();
  $('#p1-compteur').textContent = `· ${liste.filter(q => jouees.has(q.id)).length} / ${liste.length} jouées`;

  const lancer = (q, bouton) => action('quiz_admin_lancer', { p_question: q.id }, bouton);
  remplir($('#p1-prochaine'),
    prochaine
      ? el('div', { class: 'prochaine' },
        el('div', { class: 'discret' }, 'Prochaine question (visible par toi seul) :'),
        ficheQuestion(prochaine),
        el('button', {
          class: 'btn btn-principal btn-grand', disabled: !peutLancer,
          title: peutLancer ? '' : (phase() < 1 ? 'Démarre d\'abord la Phase 1' : 'Révèle ou annule d\'abord la question en cours'),
          onclick: (e) => lancer(prochaine, e.target),
        }, `Lancer ${prochaine.id}`))
      : el('p', { class: 'statut ok' }, liste.length ? 'Toutes les questions de la Phase 1 ont été jouées.' : 'Aucune question de Phase 1 : importe le tableau.'),
  );

  const ids = liste.map(q => q.id);
  const deplacer = (i, d) => {
    const n = [...ids];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    enregistrerOrdreP1(n);
  };
  remplir($('#p1-liste'), liste.map((q, i) => el('div', { class: `a-jouer ${jouees.has(q.id) ? 'jouee' : ''}`, title: q.question },
    el('span', { class: 'discret' }, String(i + 1).padStart(2, '0')),
    el('span', { class: 'mono' }, q.id),
    el('span', { class: 'q' }, q.question),
    el('button', { class: 'btn btn-discret btn-petit', disabled: i === 0, onclick: () => deplacer(i, -1) }, '▲'),
    el('button', { class: 'btn btn-discret btn-petit', disabled: i === liste.length - 1, onclick: () => deplacer(i, 1) }, '▼'),
    el('button', {
      class: 'btn btn-discret btn-petit', disabled: !peutLancer,
      onclick: (e) => (!jouees.has(q.id) || confirm(`${q.id} a déjà été jouée. La rejouer ?`)) && lancer(q, e.target),
    }, 'Lancer'),
  )));
}

$('#btn-melanger').addEventListener('click', () => {
  if (!confirm('Mélanger au hasard l\'ordre des questions de la Phase 1 ?')) return;
  const ids = ordreP1().map(q => q.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  enregistrerOrdreP1(ids).then(() => toast('Ordre mélangé'));
});

// ------------------------------------------------------------ préparation Phase 2
function afficherPrep() {
  const bloc = $('#bloc-prep');
  bloc.hidden = phase() !== 1;
  if (bloc.hidden) return;

  const ordonnes = [...(etat.joueurs ?? [])].sort((a, b) => a.rang - b.rang);
  const ids = ordonnes.map(j => j.id);
  const deplacer = (i, d) => {
    const n = [...ids];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    action('quiz_admin_ordre_joueurs', { p_ids: n });
  };
  const egalite = (j) => ordonnes.some(o => o.id !== j.id && o.score === j.score);
  remplir($('#prep-ordre'), el('ol', { class: 'liste-joueurs' }, ordonnes.map((j, i) => el('li', { style: `--c:${couleurJoueur(etat, j.id)}` },
    el('span', {}, j.nom, egalite(j) ? el('span', { class: 'alerte-txt', title: 'Même nombre de points qu\'un autre joueur' }, ' (égalité de points)') : null),
    el('span', { class: 'discret' }, `${j.score} pts · ${formatTemps(j.temps_ms)}`),
    el('button', { class: 'btn btn-discret btn-petit', disabled: i === 0, onclick: () => deplacer(i, -1) }, '▲'),
    el('button', { class: 'btn btn-discret btn-petit', disabled: i === ordonnes.length - 1, onclick: () => deplacer(i, 1) }, '▼'),
  ))));

  // thèmes
  const themes = etat.themes ?? [];
  const compte = (id) => themes.filter(t => t.joueur_id === id).length;
  remplir($('#prep-themes'), themes.length
    ? el('div', { class: 'themes' }, themes.map(t => el('label', { class: 'theme-ligne' },
      pastille(t.joueur_id ? couleurJoueur(etat, t.joueur_id) : 'transparent'),
      el('span', {}, t.theme),
      el('select', {
        onchange: (e) => action('quiz_admin_attribuer_theme', { p_theme: t.theme, p_joueur: e.target.value || null }),
      },
        el('option', { value: '' }, '—'),
        ordonnes.map(j => el('option', {
          value: j.id,
          selected: t.joueur_id === j.id,
          disabled: t.joueur_id !== j.id && compte(j.id) >= 2,
        }, `${j.rang}. ${j.nom} (${compte(j.id)}/2)`))))))
    : el('p', { class: 'discret' }, 'Tire d\'abord la grille.'));

  remplir($('#prep-grille'), etat.grille?.length ? grille(etat, { themesAdmin: etat.grille_admin }) : null);
  // 2 thèmes par joueur ; les thèmes non choisis (à 3 joueurs) deviendront neutres au démarrage
  const pret = etat.grille?.length === 36 && themes.length && etat.joueurs.every(j => compte(j.id) === 2);
  $('#btn-demarrer-p2').disabled = !pret || tourEnCours();
  $('#btn-demarrer-p2').title = pret ? '' : 'Tire la grille et attribue 2 thèmes à chaque joueur';
}

$('#btn-ordre-auto').addEventListener('click', () => action('quiz_admin_ordre_joueurs', { p_ids: null }));
$('#btn-tirer').addEventListener('click', (e) => {
  if (etat?.grille?.length && !confirm('Retirer une nouvelle grille ? Le placement et les questions changent (les attributions de thèmes sont conservées).')) return;
  action('quiz_admin_tirer_grille', {}, e.target);
});
$('#btn-demarrer-p2').addEventListener('click', (e) => {
  const ordre = [...etat.joueurs].sort((a, b) => a.rang - b.rang).map(j => j.nom).join(', ');
  const libres = (etat.themes ?? []).filter(t => !t.joueur_id).map(t => t.theme);
  const n = etat.joueurs.length;
  const tours = etat.partie.nb_tours_p2 - (etat.partie.nb_tours_p2 % n);
  if (!confirm(`Démarrer la Phase 2 ? Ordre de passage : ${ordre}. Les thèmes et l'ordre seront figés.`
    + `\n${tours} tours (${tours / n} par joueur).`
    + (libres.length ? `\nThèmes non choisis, leurs cases deviennent neutres : ${libres.join(', ')}.` : ''))) return;
  action('quiz_admin_demarrer_p2', {}, e.target);
});

// ------------------------------------------------------------ Phase 2
function afficherP2() {
  const bloc = $('#bloc-p2');
  bloc.hidden = phase() !== 2;
  if (bloc.hidden) return;
  const p = etat.partie;
  const fini = p.tour_p2 >= p.nb_tours_p2;
  $('#p2-titre').textContent = fini
    ? `Phase 2 · ${p.tour_p2} tours joués (fin prévue)`
    : `Phase 2 · Tour ${p.tour_p2 + 1} / ${p.nb_tours_p2} · Au tour de ${nomJoueur(etat, etat.joueur_du_tour)}`;

  // Mémorisation : la vraie grille est montrée aux joueurs, viewers et à la diffusion, puis redevient grise
  const memo = memoActive(etat);
  const aucunTour = p.tour_p2 === 0 && !etat.tour;
  remplir($('#p2-memo'), memo
    ? el('div', { class: 'boutons' },
      el('b', {}, '🧠 Mémorisation en cours'),
      minuteur(new Date(Date.parse(p.memo_fin) - p.duree_memo * 1000).toISOString(), p.memo_fin),
      el('button', { class: 'btn btn-discret btn-petit', onclick: (e) => action('quiz_admin_memoriser', { p_arreter: true }, e.target) }, 'Arrêter'))
    : el('div', { class: 'boutons' },
      el('button', {
        class: `btn ${aucunTour ? 'btn-principal' : 'btn-discret btn-petit'}`, disabled: tourEnCours(),
        onclick: (e) => (aucunTour || confirm('Remontrer la grille à tout le monde ?'))
          && action('quiz_admin_memoriser', { p_arreter: false }, e.target),
      }, `🧠 ${aucunTour ? 'Lancer la mémorisation' : 'Remontrer la grille'} (${p.duree_memo} s)`),
      aucunTour ? el('span', { class: 'discret' }, 'Les joueurs voient la vraie grille pendant ce temps, puis elle redevient grise.') : null));
  clearTimeout(finMemoAdmin);
  if (memo) finMemoAdmin = setTimeout(afficherP2, Date.parse(p.memo_fin) - maintenant() + 50);

  if (caseChoisie !== null && etat.grille.find(c => c.position === caseChoisie)?.jouee) caseChoisie = null;
  remplir($('#p2-grille'), grille(etat, {
    themesAdmin: etat.grille_admin,
    selection: caseChoisie,
    onCase: (pos) => { caseChoisie = pos; afficherP2(); },
  }));

  const zone = $('#p2-apercu');
  if (caseChoisie === null) {
    remplir(zone, el('p', { class: 'discret' }, `Le joueur annonce une case à l'oral, clique-la pour voir la question.`),
      el('p', {}, el('b', {}, nomJoueur(etat, etat.joueur_du_tour)), ' joue ce tour.'));
    return;
  }
  const ca = etat.grille_admin.find(c => c.position === caseChoisie);
  const cp = ca; // l'admin voit les thèmes même hors mémorisation
  const actif = etat.joueur_du_tour;
  const vol = !cp.neutre && cp.proprietaire && cp.proprietaire !== actif;
  const info = cp.neutre ? 'Case neutre'
    : vol ? `Vol ! Thème de ${nomJoueur(etat, cp.proprietaire)}, qui a un droit de réponse`
      : `Thème de ${nomJoueur(etat, actif)}`;
  remplir(zone,
    el('h3', {}, `Case ${nomCase(caseChoisie)} · ${ca.theme ?? 'Neutre'}`),
    el('p', { class: vol ? 'alerte-txt' : '' }, info),
    ficheQuestion(qParId(ca.question_id)),
    el('div', { class: 'boutons' },
      el('button', {
        class: 'btn btn-principal btn-grand', disabled: tourEnCours() || memo,
        onclick: (e) => action('quiz_admin_lancer_case', { p_position: caseChoisie }, e.target).then(r => { if (r) caseChoisie = null; }),
      }, 'Lancer'),
      el('button', {
        class: 'btn btn-discret',
        onclick: (e) => confirm('Remplacer la question de cette case par une question de remplacement du même thème ?')
          && action('quiz_admin_remplacer_case', { p_position: caseChoisie }, e.target),
      }, 'Remplacer la question'),
      el('button', { class: 'btn btn-discret', onclick: () => { caseChoisie = null; afficherP2(); } }, 'Annuler'),
    ));
}

// ------------------------------------------------------------ départage
function ouvrirDepartage() {
  const joueurs = classement(etat?.joueurs);
  const egalites = new Set(joueurs.filter(j => joueurs.some(o => o.id !== j.id && o.score === j.score)).map(j => j.id));
  remplir($('#departage-joueurs'), joueurs.map(j => el('label', { class: 'case' },
    el('input', { type: 'checkbox', value: j.id, checked: egalites.has(j.id) }),
    `${j.nom} · ${j.score} pts · ${formatTemps(j.temps_ms)}`)));
  $('#dlg-departage').showModal();
}
$('#btn-departage').addEventListener('click', ouvrirDepartage);
$('#btn-departage-2').addEventListener('click', ouvrirDepartage);
$('#dlg-departage').addEventListener('close', () => {
  if ($('#dlg-departage').returnValue !== 'ok') return;
  const ids = [...document.querySelectorAll('#departage-joueurs input:checked')].map(i => i.value);
  action('quiz_admin_departage', { p_joueurs: ids });
});

// ------------------------------------------------------------ règles
let reglesPour = 'viewer';
let cleRegles = null;
let phaseRegles = null;
function afficherRegles() {
  const r = etat?.reglages ?? {};
  const opts = { nbBonus: r.nb_bonus ?? 3, duree: r.duree_viewers ?? 10, ptsVol: r.pts_vol ?? 2, ptsDroit: r.pts_droit ?? 1 };
  const optsPour = reglesPour === 'joueur'
    ? { ...opts, ptsP1: r.pts_p1 ?? 1, ptsP2: r.pts_p2 ?? 2 }
    : { ...opts, ptsP1: r.pts_viewer_p1 ?? 1, ptsP2: r.pts_viewer_p2 ?? 2 };
  const phase = etat?.partie?.phase ?? 0;
  if (phase !== phaseRegles) { phaseRegles = phase; $('#bloc-regles').open = phase === 0; } // ouvertes avant le début
  const cle = `${reglesPour}-${JSON.stringify(optsPour)}`;
  if (cle === cleRegles) return;
  cleRegles = cle;
  $('#regles-admin').innerHTML = reglesPour === 'joueur' ? reglesJoueur(optsPour) : reglesViewer(optsPour);
  document.querySelectorAll('#bloc-regles [data-pour]').forEach(a => a.classList.toggle('actif', a.dataset.pour === reglesPour));
}
document.querySelectorAll('#bloc-regles [data-pour]').forEach(a => a.addEventListener('click', (e) => {
  e.preventDefault();
  reglesPour = a.dataset.pour;
  afficherRegles();
}));

// ------------------------------------------------------------ synchro
function afficherTout() {
  afficherRegles();
  afficherPartie();
  afficherViewers();
  afficherTour();
  afficherP1();
  afficherPrep();
  afficherP2();
}

function surEtat(e) {
  etat = e;
  afficherTout();
  verifierAuto();
  // pendant une question : suivi rapproché des réponses et votes (1 seul client, l'admin)
  clearInterval(suivi);
  if (tourEnCours()) suivi = setInterval(() => sync.rafraichir(), 1500);
}

window.addEventListener('quiz:questions', (e) => { questions = e.detail.questions; if (etat) afficherTout(); });
window.addEventListener('quiz:connecte', (e) => {
  code = e.detail.code;
  if (sync) { sync.rafraichir(); return; }
  sync = synchroniser({
    canal: 'quiz-plateau',
    charger: () => rpc('quiz_admin_etat', { p_code: code }),
    onEtat: surEtat,
    onConnexion: voyant,
    rechargerSurMessage: true,
    secours: 2000,
    garde: 10000,
  });
});
