// Outils communs aux écrans de jeu : synchronisation temps réel, horloge, rendu.
import { sb, rpc } from './supa.js';

export const LETTRES = ['A', 'B', 'C', 'D'];
// Couleurs des joueurs (par ordre d'inscription) et des cases neutres
export const COULEURS_JOUEURS = ['#e62429', '#2f7bff', '#2fbf71', '#f0a030', '#b25cff'];
export const COULEUR_NEUTRE = '#8a8fa8';
// Équipes de viewers : une par joueur, de la couleur du joueur
export const couleurEquipe = (etat, numero) =>
  couleurJoueur(etat, etat?.equipes?.find(e => e.numero === numero)?.joueur_id);
export const couleurJoueur = (etat, id) => {
  const j = etat?.joueurs?.find(x => x.id === id);
  return j ? COULEURS_JOUEURS[(j.ordre - 1) % COULEURS_JOUEURS.length] : COULEUR_NEUTRE;
};
export const nomJoueur = (etat, id) => etat?.joueurs?.find(x => x.id === id)?.nom ?? '?';
export const COLONNES = ['A', 'B', 'C', 'D', 'E', 'F'];
export const nomCase = (pos) => `${COLONNES[pos % 6]}${Math.floor(pos / 6) + 1}`;

// Score d'équipe = moyenne des points de ses viewers (ex. « 4,5 pts »)
export function scoreEquipe(n) {
  const v = Number(n) || 0;
  return `${v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} pt${v > 1 ? 's' : ''}`;
}

export function formatTemps(ms) {
  const s = (ms ?? 0) / 1000;
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')}`;
}

// Joueurs triés par classement (points, puis temps cumulé)
export const classement = (joueurs) => [...(joueurs ?? [])].sort((a, b) => b.score - a.score || a.temps_ms - b.temps_ms);

// Mémorisation de la grille en cours (Phase 2) : thèmes visibles par tous jusqu'à memo_fin
export const memoActive = (etat) => !!etat?.partie?.memo_fin && maintenant() < Date.parse(etat.partie.memo_fin);
export const COULEUR_MASQUEE = '#4a4f66';

// Grille 6x6. options : { onCase(position), selection, themesAdmin (grille_admin : l'admin voit tout) }
// Hors mémorisation, une case non jouée est grise et sans thème (le serveur ne l'envoie pas).
export function grille(etat, { onCase = null, selection = null, themesAdmin = null } = {}) {
  const memo = memoActive(etat);
  const cases = (etat?.grille ?? []).map(c => {
    const a = themesAdmin?.find(x => x.position === c.position);
    if (a) return { ...c, masquee: false, neutre: a.neutre, theme: a.theme, proprietaire: a.proprietaire };
    return c.masquee || (!c.jouee && !memo) ? { ...c, masquee: true, theme: null, neutre: false } : c;
  });
  const t = etat?.tour;
  return el('div', { class: 'grille' },
    el('span', {}), COLONNES.map(c => el('span', { class: 'grille-entete' }, c)),
    [0, 1, 2, 3, 4, 5].map(l => [
      el('span', { class: 'grille-entete' }, String(l + 1)),
      cases.slice(l * 6, l * 6 + 6).map(c => {
        const couleur = c.masquee ? COULEUR_MASQUEE : c.neutre ? COULEUR_NEUTRE : couleurJoueur(etat, c.proprietaire);
        const theme = c.theme;
        const enCours = t && t.case_position === c.position && t.etape !== 'revelee';
        const classes = ['case', c.masquee ? 'masquee' : '', c.jouee ? 'jouee' : '', enCours ? 'en-cours' : '', selection === c.position ? 'selection' : ''];
        return el(onCase && !c.jouee ? 'button' : 'div', {
          class: classes.join(' '),
          style: `--c:${couleur}`,
          type: onCase ? 'button' : null,
          onclick: onCase && !c.jouee ? () => onCase(c.position) : null,
          title: theme ?? (c.neutre ? 'Neutre' : ''),
        },
          el('b', {}, nomCase(c.position)),
          theme || c.neutre ? el('span', { class: 'case-theme' }, c.neutre ? 'Neutre' : theme) : null,
          c.jouee && c.marque_par?.length ? el('span', { class: 'case-marque' }, c.marque_par.map(id => nomJoueur(etat, id)).join(', ')) : null,
        );
      }),
    ]));
}

export function el(tag, attrs = {}, ...enfants) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of enfants.flat(Infinity)) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

// Remplace le contenu d'un élément en ignorant les valeurs vides
export function remplir(parent, ...enfants) {
  parent.replaceChildren(...enfants.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
}

export const local = {
  lire(cle) { try { return localStorage.getItem(cle); } catch { return null; } },
  ecrire(cle, v) { try { localStorage.setItem(cle, v); } catch { /* ignoré */ } },
  effacer(cle) { try { localStorage.removeItem(cle); } catch { /* ignoré */ } },
};

// --------------------------------------------------------------- horloge
let decalage = 0; // heure serveur - heure locale (ms)
export const maintenant = () => Date.now() + decalage;
export function secondesRestantes(finIso) {
  return Math.max(0, (Date.parse(finIso) - maintenant()) / 1000);
}

// --------------------------------------------------------------- synchro
// canal : 'quiz-plateau' (admin, joueurs, diffusion) ou 'quiz-public' (viewers)
// secours : intervalle d'interrogation quand le temps réel est coupé (ms)
// garde : interrogation de sécurité même connecté (ms, 0 = jamais)
// rechargerSurMessage : au lieu d'utiliser le message reçu, relire l'état via charger() (admin)
export function synchroniser({ canal, onEtat, onConnexion = () => {}, secours = 5000, garde = 0, charger = () => rpc('quiz_etat'), rechargerSurMessage = false }) {
  let etat = null;
  let connecte = false;
  let dernier = 0;
  let enCours = null;

  function appliquer(nouvel) {
    if (!nouvel) return;
    const memePartie = etat?.partie?.id && etat.partie.id === nouvel.partie?.id;
    if (memePartie && nouvel.version < etat.version) return; // message en retard
    if (nouvel.maintenant) decalage = Date.parse(nouvel.maintenant) - Date.now();
    dernier = Date.now();
    etat = nouvel;
    onEtat(etat);
  }

  async function rafraichir() {
    if (enCours) return enCours;
    enCours = charger().then(appliquer).catch(e => console.warn('Rafraîchissement impossible', e.message))
      .finally(() => { enCours = null; });
    return enCours;
  }

  sb.channel(canal, { config: { private: false } })
    .on('broadcast', { event: 'etat' }, (m) => (rechargerSurMessage ? rafraichir() : appliquer(m.payload)))
    .subscribe((statut) => {
      const avant = connecte;
      connecte = statut === 'SUBSCRIBED';
      onConnexion(connecte);
      if (connecte && !avant) rafraichir(); // rattrape ce qui a été manqué
    });

  // interrogation de secours (avec un peu d'aléa pour étaler la charge)
  const pas = Math.min(secours, garde || secours);
  setInterval(() => {
    const age = Date.now() - dernier;
    if ((!connecte && age > secours) || (garde && age > garde)) rafraichir();
  }, pas / 2 + Math.random() * 1000);

  document.addEventListener('visibilitychange', () => { if (!document.hidden) rafraichir(); });
  rafraichir();

  return { rafraichir, appliquer, get etat() { return etat; } };
}

// --------------------------------------------------------------- rendu QCM
// options : { choix, bonne, actif, onChoisir, stats, compactes }
export function propositions(tour, { choix = null, bonne = null, actif = false, onChoisir = null, stats = null } = {}) {
  const total = stats ? stats.reduce((a, b) => a + b, 0) : 0;
  return el('div', { class: 'qcm' }, tour.propositions.map((txt, i) => {
    const classes = ['choix'];
    if (choix === i) classes.push('choisi');
    if (bonne !== null && bonne !== undefined) classes.push(i === bonne ? 'juste' : 'faux');
    const pct = total ? Math.round((stats[i] / total) * 100) : null;
    return el('button', {
      class: classes.join(' '),
      type: 'button',
      disabled: !actif,
      onclick: () => actif && onChoisir && onChoisir(i),
    },
      pct !== null ? el('span', { class: 'jauge', style: `width:${pct}%` }) : null,
      el('b', {}, LETTRES[i]),
      el('span', { class: 'txt' }, txt),
      pct !== null ? el('span', { class: 'pct' }, `${pct} %`) : null,
    );
  }));
}

// Justification affichée à la révélation (si la colonne est remplie)
export function justification(tour) {
  if (tour.etape !== 'revelee' || !tour.justification) return null;
  return el('p', { class: 'justification' }, el('b', {}, 'Le saviez-vous ? '), tour.justification);
}

export const signatureThemes = (etat) => (etat?.themes ?? []).map(t => `${t.theme}:${t.joueur_id ?? ''}`).join('|');

// Liste des thèmes de la Phase 2 (préparation) : thème et joueur attribué, sans leur place sur la grille
export function listeThemes(etat, titre = 'Thèmes de la Phase 2') {
  const themes = etat?.themes ?? [];
  if (!themes.length) return null;
  return el('section', { class: 'liste-themes' }, el('h3', {}, titre),
    el('ul', {}, themes.map(t => el('li', { style: `--c:${t.joueur_id ? couleurJoueur(etat, t.joueur_id) : COULEUR_MASQUEE}` },
      el('span', {}, t.theme), t.joueur_id ? el('b', {}, nomJoueur(etat, t.joueur_id)) : null))));
}

// Rappel : un clic sur une proposition est définitif
export const rappelDefinitif = () => el('p', { class: 'rappel' }, 'Attention : ta première réponse est définitive.');

export function enteteTour(tour, etat = null) {
  if (tour.phase === 0) return 'Question de départage';
  if (tour.phase === 1) return `Phase 1 · Question ${tour.numero}`;
  const parts = [`Phase 2 · Tour ${tour.numero}`];
  if (tour.case_position !== null && tour.case_position !== undefined) parts.push(`Case ${nomCase(tour.case_position)}`);
  if (etat && tour.joueur_actif) {
    parts.push(tour.proprietaire
      ? `${nomJoueur(etat, tour.joueur_actif)} vole ${nomJoueur(etat, tour.proprietaire)}`
      : nomJoueur(etat, tour.joueur_actif));
  }
  return parts.join(' · ');
}

// Barre de minuteur animée jusqu'à finIso ; renvoie l'élément.
export function minuteur(debutIso, finIso) {
  const barre = el('div', { class: 'minuteur' }, el('span', { class: 'reste' }), el('b', {}));
  const total = Math.max(1, Date.parse(finIso) - Date.parse(debutIso));
  const maj = () => {
    if (!barre.isConnected) return;
    const reste = Math.max(0, Date.parse(finIso) - maintenant());
    barre.firstChild.style.width = `${(reste / total) * 100}%`;
    barre.lastChild.textContent = reste > 0 ? `${Math.ceil(reste / 1000)} s` : 'Temps écoulé';
    barre.classList.toggle('urgent', reste > 0 && reste < 5000);
    if (reste > 0) requestAnimationFrame(maj);
  };
  requestAnimationFrame(maj);
  return barre;
}

export function voyant(connecte) {
  const v = document.getElementById('voyant');
  if (!v) return;
  v.classList.toggle('ok', connecte);
  v.title = connecte ? 'Temps réel connecté' : 'Temps réel coupé : mise à jour toutes les quelques secondes';
}
