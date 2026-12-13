-- ============================================================================
-- Quiz du Multivers : parties, Phase 1, Phase 2 (grille), viewers, équipes
-- Version du cahier des charges du 10/12/2026.
--
-- À coller dans Supabase > SQL Editor APRÈS 01_socle.sql, puis "Run".
-- ATTENTION : ce script SUPPRIME les parties existantes (joueurs, viewers,
-- réponses, scores) pour repartir sur la nouvelle structure.
-- Les questions importées et le code admin ne sont PAS touchés.
--
-- Temps réel : chaque changement d'état est diffusé par la base elle-même
-- (realtime.send) sur deux canaux publics :
--   quiz-plateau : admin, joueurs, écran de diffusion (tous les changements)
--   quiz-public  : viewers (lancement, révélation, changements de phase)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Nettoyage de l'ancienne structure de partie
-- ---------------------------------------------------------------------------
drop table if exists public.quiz_bonus, public.quiz_points_equipes, public.quiz_reponses_viewers,
  public.quiz_reponses_joueurs, public.quiz_cases, public.quiz_themes, public.quiz_tours,
  public.quiz_viewers, public.quiz_equipes, public.quiz_joueurs, public.quiz_parties cascade;

do $$
declare r record;
begin
  for r in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'quiz\_%'
      and p.proname not in ('quiz_verifier_admin', 'quiz_admin_connexion', 'quiz_admin_changer_code',
                            'quiz_admin_questions', 'quiz_admin_importer', 'quiz_admin_modifier_question',
                            'quiz_questions_controler')
  loop
    execute format('drop function if exists public.%I(%s) cascade', r.proname, r.args);
  end loop;
end;
$$;

-- Ordre de passage de la Phase 1 (réglable par l'admin, conservé entre les parties)
alter table public.quiz_questions add column if not exists rang_p1 integer;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.quiz_parties (
  id              uuid primary key default gen_random_uuid(),
  code            text not null,
  phase           smallint not null default 0,      -- 0 inscriptions, 1, 2
  terminee        boolean not null default false,
  ecran           text not null default 'accueil'
                  check (ecran in ('accueil', 'question', 'grille', 'classement', 'viewers', 'podium')),
  tour_courant    bigint,
  tour_p2         integer not null default 0,       -- tours de Phase 2 déjà joués
  nb_tours_p2     integer not null default 28,
  afficher_themes boolean not null default true,    -- inutilisé (thèmes visibles seulement pendant la mémorisation)
  duree_memo      integer not null default 30,      -- mémorisation de la grille (s)
  memo_fin        timestamptz,                      -- fin de la mémorisation en cours
  duree_viewers   integer not null default 10,
  pts_p1          integer not null default 1,
  pts_p2          integer not null default 2,
  pts_vol         integer not null default 2,
  pts_droit       integer not null default 1,
  pts_viewer_p1   integer not null default 1,
  pts_viewer_p2   integer not null default 2,
  pts_equipe      integer not null default 2,      -- inutilisé (score d'équipe = moyenne)
  nb_bonus        integer not null default 3,      -- bonus « avis de l'équipe » par joueur, Phases 1 et 2
  mode_test       boolean not null default false,  -- boutons de test (réponses aléatoires, viewers fictifs)
  version         integer not null default 0,
  cree_le         timestamptz not null default now()
);

create table public.quiz_joueurs (
  id         uuid primary key default gen_random_uuid(),
  partie_id  uuid not null references public.quiz_parties on delete cascade,
  nom        text not null,
  ordre      integer not null,               -- ordre d'inscription (couleur)
  rang       integer,                        -- ordre de passage forcé (sinon classement)
  jeton      uuid not null default gen_random_uuid() unique,
  score      integer not null default 0,
  temps_ms   bigint not null default 0,      -- temps cumulé des bonnes réponses
  unique (partie_id, nom)
);

-- Une équipe de viewers par joueur (créées au démarrage de la Phase 1)
create table public.quiz_equipes (
  partie_id uuid not null references public.quiz_parties on delete cascade,
  numero    smallint not null,                -- = ordre du joueur
  joueur_id uuid references public.quiz_joueurs on delete cascade,
  nom       text not null,
  score     integer not null default 0,
  temps_ms  bigint not null default 0,
  primary key (partie_id, numero)
);

create table public.quiz_viewers (
  id         uuid primary key default gen_random_uuid(),
  partie_id  uuid not null references public.quiz_parties on delete cascade,
  pseudo     text not null,
  equipe     smallint,
  jeton      uuid not null default gen_random_uuid() unique,
  score      integer not null default 0,
  temps_ms   bigint not null default 0,
  rejoint_le timestamptz not null default now()
);
create index quiz_viewers_partie_idx on public.quiz_viewers (partie_id, equipe);
create index quiz_viewers_classement_idx on public.quiz_viewers (partie_id, score desc, temps_ms);

create table public.quiz_tours (
  id            bigserial primary key,
  partie_id     uuid not null references public.quiz_parties on delete cascade,
  phase         smallint not null,            -- 1, 2, ou 0 = départage
  numero        integer not null,
  question_id   text references public.quiz_questions on delete set null,
  case_position smallint,
  joueur_actif  uuid,
  proprietaire  uuid,                         -- vol : propriétaire du thème (droit de réponse)
  sollicites    uuid[] not null,              -- joueurs autorisés à répondre
  question      text not null,
  propositions  jsonb not null,               -- 4 textes, ordre mélangé
  bonne_index   integer not null,             -- jamais diffusé avant la révélation
  etape         text not null default 'question' check (etape in ('question', 'fermee', 'revelee')),
  gagnant_id    uuid,                         -- départage : premier juste
  ouverte_le    timestamptz not null default clock_timestamp(),
  fin_viewers   timestamptz not null,
  revelee_le    timestamptz
);
create index quiz_tours_partie_idx on public.quiz_tours (partie_id);

create table public.quiz_themes (
  partie_id uuid not null references public.quiz_parties on delete cascade,
  theme     text not null,
  joueur_id uuid references public.quiz_joueurs on delete set null,
  primary key (partie_id, theme)
);

create table public.quiz_cases (
  partie_id   uuid not null references public.quiz_parties on delete cascade,
  position    smallint not null check (position between 0 and 35),
  theme       text,                           -- null = case neutre
  question_id text not null references public.quiz_questions,
  tour_id     bigint references public.quiz_tours on delete set null,
  primary key (partie_id, position)
);

create table public.quiz_reponses_joueurs (
  tour_id    bigint not null references public.quiz_tours on delete cascade,
  joueur_id  uuid not null references public.quiz_joueurs on delete cascade,
  choix      integer not null check (choix between 0 and 3),
  repondu_le timestamptz not null default clock_timestamp(),
  temps_ms   integer not null,
  correct    boolean,
  points     integer not null default 0,
  primary key (tour_id, joueur_id)
);

create table public.quiz_reponses_viewers (
  tour_id    bigint not null references public.quiz_tours on delete cascade,
  viewer_id  uuid not null references public.quiz_viewers on delete cascade,
  choix      integer not null check (choix between 0 and 3),
  temps_ms   integer not null,
  correct    boolean,
  points     integer not null default 0,
  primary key (tour_id, viewer_id)
);
create index quiz_reponses_viewers_viewer_idx on public.quiz_reponses_viewers (viewer_id);


-- Bonus utilisés : le joueur consulte l'avis de son équipe pour ce tour
create table public.quiz_bonus (
  tour_id   bigint not null references public.quiz_tours on delete cascade,
  joueur_id uuid not null references public.quiz_joueurs on delete cascade,
  le        timestamptz not null default clock_timestamp(),
  primary key (tour_id, joueur_id)
);

do $$
declare t text;
begin
  foreach t in array array['quiz_bonus','quiz_parties','quiz_joueurs','quiz_equipes','quiz_viewers','quiz_tours',
    'quiz_themes','quiz_cases','quiz_reponses_joueurs','quiz_reponses_viewers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Outils internes
-- ---------------------------------------------------------------------------
create function public.quiz_partie_active()
returns uuid language sql stable security definer set search_path = public as $$
  select id from quiz_parties where not terminee order by cree_le desc limit 1;
$$;

create function public.quiz_est_neutre(p_q public.quiz_questions)
returns boolean language sql immutable as $$
  select lower(coalesce(p_q.manche_zone, '')) like '%neutre%'
      or lower(btrim(coalesce(p_q.theme, ''))) = 'neutre'
      or btrim(coalesce(p_q.theme, '')) = '';
$$;

create function public.quiz_est_phase(p_q public.quiz_questions, p_phase integer)
returns boolean language sql immutable as $$
  select regexp_replace(coalesce(p_q.phase_jeu, ''), '\D', '', 'g') = p_phase::text;
$$;

-- Joueurs avec leur rang de passage effectif (forcé, sinon classement points / temps)
create function public.quiz_joueurs_ordonnes(p_partie uuid)
returns table (id uuid, nom text, ordre integer, score integer, temps_ms bigint, rang_effectif bigint)
language sql stable security definer set search_path = public as $$
  select j.id, j.nom, j.ordre, j.score, j.temps_ms,
         row_number() over (order by j.rang nulls last, j.score desc, j.temps_ms, j.ordre)
  from quiz_joueurs j where j.partie_id = p_partie;
$$;

-- Joueur dont c'est le tour en Phase 2
create function public.quiz_joueur_du_tour(p_partie uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select o.id from quiz_joueurs_ordonnes(p_partie) o
  where o.rang_effectif = (select tour_p2 from quiz_parties where id = p_partie)
                          % greatest(1, (select count(*) from quiz_joueurs where partie_id = p_partie)) + 1;
$$;

-- Mélange les 4 propositions d'une question : {propositions, bonne_index}
create function public.quiz_melanger(p_q public.quiz_questions)
returns jsonb language sql volatile as $$
  with props(txt, bonne) as (values (p_q.bonne_reponse, true), (p_q.mauvaise_1, false),
                                    (p_q.mauvaise_2, false), (p_q.mauvaise_3, false)),
       m as (select txt, bonne, row_number() over (order by random()) - 1 as i from props)
  select jsonb_build_object('propositions', jsonb_agg(txt order by i),
                            'bonne_index', min(i) filter (where bonne)) from m;
$$;

-- ---------------------------------------------------------------------------
-- État public (aucune bonne réponse avant révélation, aucun programme)
-- ---------------------------------------------------------------------------
create function public.quiz_etat_json(p_partie uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p quiz_parties;
  t quiz_tours;
  v jsonb;
begin
  select * into p from quiz_parties where id = p_partie;
  if not found then
    return jsonb_build_object('version', 0, 'maintenant', clock_timestamp(), 'partie', null,
                              'joueurs', '[]'::jsonb, 'tour', null);
  end if;

  v := jsonb_build_object(
    'version', p.version,
    'maintenant', clock_timestamp(),
    'partie', jsonb_build_object('id', p.id, 'phase', p.phase, 'ecran', p.ecran,
      'duree_viewers', p.duree_viewers, 'tour_p2', p.tour_p2, 'nb_tours_p2', p.nb_tours_p2,
      'nb_bonus', p.nb_bonus, 'duree_memo', p.duree_memo,
      'memo_fin', case when p.phase = 2 and p.memo_fin > clock_timestamp() then p.memo_fin end),
    'joueurs', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'nom', o.nom, 'ordre', o.ordre, 'score', o.score,
                                          'temps_ms', o.temps_ms, 'rang', o.rang_effectif,
                                          'bonus_restants', greatest(0, p.nb_bonus - (
                                            select count(*) from quiz_bonus b join quiz_tours bt on bt.id = b.tour_id
                                            where b.joueur_id = o.id and bt.partie_id = p.id)))
                         order by o.ordre)
      from quiz_joueurs_ordonnes(p.id) o), '[]'::jsonb),
    'joueur_du_tour', case when p.phase = 2 then quiz_joueur_du_tour(p.id) end,
    'nb_viewers', (select count(*) from quiz_viewers where partie_id = p.id),
    'top_viewers', coalesce((
      select jsonb_agg(jsonb_build_object('pseudo', pseudo, 'score', score, 'temps_ms', temps_ms, 'equipe', equipe))
      from (select pseudo, score, temps_ms, equipe from quiz_viewers where partie_id = p.id
            order by score desc, temps_ms, rejoint_le limit 10) s), '[]'::jsonb),
    'equipes', coalesce((
      -- score d'équipe = moyenne des points de ses viewers (classement pour le fun, dès la Phase 1)
      select jsonb_agg(jsonb_build_object('numero', e.numero, 'joueur_id', e.joueur_id, 'nom', e.nom,
        'score', coalesce((select round(avg(w.score), 1) from quiz_viewers w where w.partie_id = p.id and w.equipe = e.numero), 0),
        'temps_ms', coalesce((select round(avg(w.temps_ms)) from quiz_viewers w where w.partie_id = p.id and w.equipe = e.numero), 0),
        'membres', (select count(*) from quiz_viewers w where w.partie_id = p.id and w.equipe = e.numero))
        order by e.numero)
      from quiz_equipes e where e.partie_id = p.id), '[]'::jsonb),
    'themes', coalesce((
      select jsonb_agg(jsonb_build_object('theme', theme, 'joueur_id', joueur_id) order by theme)
      from quiz_themes where partie_id = p.id), '[]'::jsonb),
    -- Grille publique : le thème d'une case n'est envoyé que pendant la mémorisation
    -- ou une fois la case jouée (sinon tout le monde verrait la grille).
    'grille', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', c.position,
        'masquee', not vis.v,
        'neutre', case when vis.v then c.theme is null end,
        'theme', case when vis.v then c.theme end,
        'proprietaire', case when vis.v then th.joueur_id end,
        'jouee', c.tour_id is not null,
        'marque_par', (select jsonb_agg(r.joueur_id) from quiz_reponses_joueurs r
                       join quiz_tours tt on tt.id = r.tour_id
                       where r.tour_id = c.tour_id and r.points > 0 and tt.etape = 'revelee'))
        order by c.position)
      from quiz_cases c left join quiz_themes th on th.partie_id = c.partie_id and th.theme = c.theme
      cross join lateral (select c.tour_id is not null
                                 or (p.phase = 2 and coalesce(p.memo_fin > clock_timestamp(), false)) as v) vis
      where c.partie_id = p.id), '[]'::jsonb),
    'tour', null);

  select * into t from quiz_tours where id = p.tour_courant;
  if found then
    v := jsonb_set(v, '{tour}', jsonb_build_object(
      'id', t.id, 'phase', t.phase, 'numero', t.numero, 'question', t.question,
      'propositions', t.propositions, 'etape', t.etape, 'case_position', t.case_position,
      'joueur_actif', t.joueur_actif, 'proprietaire', t.proprietaire, 'sollicites', to_jsonb(t.sollicites),
      'ouverte_le', t.ouverte_le, 'fin_viewers', t.fin_viewers,
      'ont_repondu', coalesce((select jsonb_agg(joueur_id) from quiz_reponses_joueurs where tour_id = t.id), '[]'::jsonb),
      'bonus', coalesce((select jsonb_agg(joueur_id) from quiz_bonus where tour_id = t.id), '[]'::jsonb)));
    if t.etape = 'revelee' then
      v := jsonb_set(v, '{tour,bonne_index}', to_jsonb(t.bonne_index));
      v := jsonb_set(v, '{tour,justification}', coalesce(to_jsonb(
        (select nullif(btrim(q.source), '') from quiz_questions q where q.id = t.question_id)), 'null'::jsonb));
      v := jsonb_set(v, '{tour,gagnant_id}', coalesce(to_jsonb(t.gagnant_id), 'null'::jsonb));
      v := jsonb_set(v, '{tour,reponses}', coalesce((
        select jsonb_agg(jsonb_build_object('joueur_id', joueur_id, 'choix', choix, 'correct', correct,
                                            'points', points, 'temps_ms', temps_ms))
        from quiz_reponses_joueurs where tour_id = t.id), '[]'::jsonb));
      v := jsonb_set(v, '{tour,stats_viewers}', (
        select jsonb_build_array(count(*) filter (where choix = 0), count(*) filter (where choix = 1),
                                 count(*) filter (where choix = 2), count(*) filter (where choix = 3))
        from quiz_reponses_viewers where tour_id = t.id));
    end if;
  end if;
  return v;
end;
$$;

-- Incrémente la version et diffuse l'état. Ne bloque jamais le jeu :
-- si le temps réel échoue, les écrans se resynchronisent par interrogation.
create function public.quiz_diffuser(p_partie uuid, p_viewers boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  update quiz_parties set version = version + 1 where id = p_partie;
  v := quiz_etat_json(p_partie);
  begin
    perform realtime.send(v, 'etat', 'quiz-plateau', false);
    if p_viewers then
      perform realtime.send(v, 'etat', 'quiz-public', false);
    end if;
  exception when others then
    raise notice 'Diffusion temps réel impossible : %', sqlerrm;
  end;
end;
$$;

create function public.quiz_etat()
returns jsonb language sql stable security definer set search_path = public as $$
  select quiz_etat_json(quiz_partie_active());
$$;

-- ---------------------------------------------------------------------------
-- Joueurs
-- ---------------------------------------------------------------------------
create function public.quiz_joueur_rejoindre(p_code text, p_nom text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie quiz_parties;
  v_nom    text := left(btrim(coalesce(p_nom, '')), 20);
  v_j      quiz_joueurs;
begin
  select * into v_partie from quiz_parties
  where id = quiz_partie_active() and upper(code) = upper(btrim(coalesce(p_code, '')));
  if not found then raise exception 'Code de partie inconnu'; end if;
  if v_partie.phase <> 0 then raise exception 'La partie a déjà commencé : demande à l''admin'; end if;
  if v_nom = '' then raise exception 'Choisis un nom'; end if;
  if exists (select 1 from quiz_joueurs where partie_id = v_partie.id and lower(nom) = lower(v_nom)) then
    raise exception 'Ce nom est déjà pris';
  end if;
  if (select count(*) from quiz_joueurs where partie_id = v_partie.id) >= 4 then
    raise exception 'La partie est complète';
  end if;
  insert into quiz_joueurs (partie_id, nom, ordre)
  values (v_partie.id, v_nom, coalesce((select max(ordre) from quiz_joueurs where partie_id = v_partie.id), 0) + 1)
  returning * into v_j;
  perform quiz_diffuser(v_partie.id, false);
  return jsonb_build_object('jeton', v_j.jeton, 'id', v_j.id, 'nom', v_j.nom);
end;
$$;

create function public.quiz_joueur_moi(p_jeton uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_j quiz_joueurs;
  v_p quiz_parties;
  v_r quiz_reponses_joueurs;
begin
  select * into v_j from quiz_joueurs where jeton = p_jeton;
  if not found then raise exception 'Joueur inconnu'; end if;
  select * into v_p from quiz_parties where id = v_j.partie_id;
  if v_p.terminee then raise exception 'Partie terminée'; end if;
  select * into v_r from quiz_reponses_joueurs where joueur_id = v_j.id and tour_id = v_p.tour_courant;
  return jsonb_build_object('id', v_j.id, 'nom', v_j.nom, 'tour_id', v_p.tour_courant, 'choix', v_r.choix);
end;
$$;

create function public.quiz_joueur_repondre(p_jeton uuid, p_tour bigint, p_choix integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_j quiz_joueurs;
  v_t quiz_tours;
begin
  select * into v_j from quiz_joueurs where jeton = p_jeton;
  if not found then raise exception 'Joueur inconnu'; end if;
  select * into v_t from quiz_tours where id = p_tour for update;
  if not found or v_t.id is distinct from (select tour_courant from quiz_parties where id = v_j.partie_id) then
    raise exception 'Cette question n''est plus en cours';
  end if;
  if not (v_j.id = any (v_t.sollicites)) then raise exception 'Ce n''est pas à toi de répondre'; end if;
  if v_t.etape <> 'question' then raise exception 'Les réponses sont closes'; end if;
  if p_choix not between 0 and 3 then raise exception 'Choix invalide'; end if;

  insert into quiz_reponses_joueurs (tour_id, joueur_id, choix, temps_ms)
  values (v_t.id, v_j.id, p_choix, (extract(epoch from clock_timestamp() - v_t.ouverte_le) * 1000)::int)
  on conflict do nothing;
  if not found then raise exception 'Tu as déjà répondu'; end if;

  -- tous les joueurs sollicités ont répondu : fermeture côté joueurs
  if (select count(*) from quiz_reponses_joueurs where tour_id = v_t.id) >= cardinality(v_t.sollicites) then
    update quiz_tours set etape = 'fermee' where id = v_t.id;
  end if;

  perform quiz_diffuser(v_j.partie_id, false);
  return jsonb_build_object('choix', p_choix);
end;
$$;

-- ---------------------------------------------------------------------------
-- Viewers
-- ---------------------------------------------------------------------------
create function public.quiz_equipe_libre(p_partie uuid)
returns smallint language sql volatile security definer set search_path = public as $$
  select e.numero from quiz_equipes e where e.partie_id = p_partie
  order by (select count(*) from quiz_viewers w where w.partie_id = p_partie and w.equipe = e.numero), random()
  limit 1;
$$;

-- Rejoindre, ou se reconnecter / se mettre à jour avec son jeton
create function public.quiz_viewer_rejoindre(p_pseudo text, p_jeton uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_phase  smallint;
  v_w      quiz_viewers;
  v_pseudo text := left(btrim(coalesce(p_pseudo, '')), 24);
  v_choix  integer;
begin
  if v_partie is null then raise exception 'Aucune partie en cours'; end if;
  select phase into v_phase from quiz_parties where id = v_partie;

  if p_jeton is not null then
    select * into v_w from quiz_viewers where jeton = p_jeton and partie_id = v_partie;
  end if;
  if v_w.id is null then
    if v_pseudo = '' then raise exception 'Choisis un pseudo'; end if;
    insert into quiz_viewers (partie_id, pseudo) values (v_partie, v_pseudo) returning * into v_w;
  end if;

  -- équipes (une par joueur, dès la Phase 1) : l'arrivant rejoint l'équipe la moins fournie
  if v_w.equipe is null and v_phase >= 1 then
    perform pg_advisory_xact_lock(hashtext('quiz_equipes'));
    update quiz_viewers set equipe = quiz_equipe_libre(v_partie) where id = v_w.id returning * into v_w;
  end if;

  select r.choix into v_choix from quiz_reponses_viewers r
  where r.viewer_id = v_w.id and r.tour_id = (select tour_courant from quiz_parties where id = v_partie);

  return jsonb_build_object(
    'jeton', v_w.jeton, 'id', v_w.id, 'pseudo', v_w.pseudo, 'score', v_w.score, 'temps_ms', v_w.temps_ms,
    'rang', (select count(*) + 1 from quiz_viewers o where o.partie_id = v_partie
             and (o.score > v_w.score or (o.score = v_w.score and o.temps_ms < v_w.temps_ms))),
    'equipe', v_w.equipe,
    'equipe_nom', (select nom from quiz_equipes where partie_id = v_partie and numero = v_w.equipe),
    'choix', v_choix);
end;
$$;

create function public.quiz_viewer_voter(p_jeton uuid, p_tour bigint, p_choix integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_w quiz_viewers;
  v_t quiz_tours;
begin
  select * into v_w from quiz_viewers where jeton = p_jeton;
  if not found then raise exception 'Viewer inconnu'; end if;
  select * into v_t from quiz_tours where id = p_tour;
  if not found or v_t.partie_id <> v_w.partie_id or v_t.phase = 0 then raise exception 'Question inconnue'; end if;
  -- 1 s de tolérance pour la latence réseau
  if v_t.etape = 'revelee' or clock_timestamp() > v_t.fin_viewers + interval '1 second' then
    raise exception 'Temps écoulé';
  end if;
  if p_choix not between 0 and 3 then raise exception 'Choix invalide'; end if;
  insert into quiz_reponses_viewers (tour_id, viewer_id, choix, temps_ms)
  values (v_t.id, v_w.id, p_choix,
          least((extract(epoch from clock_timestamp() - v_t.ouverte_le) * 1000)::int,
                (extract(epoch from v_t.fin_viewers - v_t.ouverte_le) * 1000)::int))
  on conflict do nothing;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin : état complet (avec bonne réponse, programme, source...)
-- ---------------------------------------------------------------------------
create function public.quiz_admin_etat(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_t      quiz_tours;
  v_q      quiz_questions;
  v        jsonb;
begin
  perform quiz_verifier_admin(p_code);
  v := quiz_etat_json(v_partie);
  if v_partie is null then return v; end if;

  select * into v_t from quiz_tours t where t.id = (select tour_courant from quiz_parties where id = v_partie);
  v := v || jsonb_build_object(
    'code', (select code from quiz_parties where id = v_partie),
    'reglages', (select to_jsonb(p) - 'id' - 'code' - 'version' - 'tour_courant' from quiz_parties p where id = v_partie),
    'questions_jouees', coalesce((select jsonb_agg(distinct question_id) from quiz_tours
                                  where partie_id = v_partie and question_id is not null), '[]'::jsonb),
    'grille_admin', coalesce((select jsonb_agg(jsonb_build_object('position', c.position, 'theme', c.theme,
                                  'neutre', c.theme is null, 'proprietaire', th.joueur_id,
                                  'question_id', c.question_id, 'jouee', c.tour_id is not null) order by c.position)
                              from quiz_cases c left join quiz_themes th on th.partie_id = c.partie_id and th.theme = c.theme
                              where c.partie_id = v_partie), '[]'::jsonb));

  if v_t.id is not null then
    select * into v_q from quiz_questions where id = v_t.question_id;
    v := jsonb_set(v, '{tour}', (v->'tour') || jsonb_build_object(
      'bonne_index', v_t.bonne_index, 'question_id', v_t.question_id,
      'programme', v_q.programme, 'difficulte', v_q.difficulte, 'theme', v_q.theme, 'source', v_q.source,
      'reponses', coalesce((
        select jsonb_agg(jsonb_build_object('joueur_id', joueur_id, 'choix', choix, 'temps_ms', temps_ms,
                                            'correct', coalesce(correct, choix = v_t.bonne_index), 'points', points)
                         order by repondu_le)
        from quiz_reponses_joueurs where tour_id = v_t.id), '[]'::jsonb),
      'stats_viewers', (
        select jsonb_build_array(count(*) filter (where choix = 0), count(*) filter (where choix = 1),
                                 count(*) filter (where choix = 2), count(*) filter (where choix = 3))
        from quiz_reponses_viewers where tour_id = v_t.id)));
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin : partie, joueurs, réglages
-- ---------------------------------------------------------------------------
create function public.quiz_admin_nouvelle_partie(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_id   uuid;
begin
  perform quiz_verifier_admin(p_code);
  update quiz_parties set terminee = true where not terminee;
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ', (random() * 23)::int + 1, 1), '')
    into v_code from generate_series(1, 4);
  insert into quiz_parties (code) values (v_code) returning id into v_id;
  perform quiz_diffuser(v_id, true);
  return quiz_admin_etat(p_code);
end;
$$;

create function public.quiz_admin_retirer_joueur(p_code text, p_joueur uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_partie uuid := quiz_partie_active();
begin
  perform quiz_verifier_admin(p_code);
  if (select phase from quiz_parties where id = v_partie) <> 0 then
    raise exception 'Impossible de retirer un joueur une fois la partie lancée';
  end if;
  delete from quiz_joueurs where id = p_joueur and partie_id = v_partie;
  perform quiz_diffuser(v_partie, false);
  return quiz_admin_etat(p_code);
end;
$$;

-- Réglages : {duree_viewers, duree_memo, nb_tours_p2, pts_*, nb_bonus, mode_test}
create function public.quiz_admin_reglages(p_code text, p_reglages jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_p      quiz_parties;
begin
  perform quiz_verifier_admin(p_code);
  select * into v_p from quiz_parties where id = v_partie;
  if not found then raise exception 'Aucune partie'; end if;
  v_p := jsonb_populate_record(v_p, p_reglages - array['id','code','phase','terminee','ecran','tour_courant','tour_p2','version','cree_le']);
  if v_p.duree_viewers not between 3 and 120 then raise exception 'Minuteur viewers entre 3 et 120 s'; end if;
  if v_p.duree_memo not between 3 and 300 then raise exception 'Mémorisation entre 3 et 300 s'; end if;
  update quiz_parties set duree_viewers = v_p.duree_viewers, duree_memo = v_p.duree_memo,
    nb_tours_p2 = v_p.nb_tours_p2, pts_p1 = v_p.pts_p1, pts_p2 = v_p.pts_p2, pts_vol = v_p.pts_vol,
    pts_droit = v_p.pts_droit, pts_viewer_p1 = v_p.pts_viewer_p1, pts_viewer_p2 = v_p.pts_viewer_p2,
    pts_equipe = v_p.pts_equipe, nb_bonus = greatest(0, v_p.nb_bonus), mode_test = v_p.mode_test
  where id = v_partie;
  perform quiz_diffuser(v_partie, false);
  return quiz_admin_etat(p_code);
end;
$$;

create function public.quiz_admin_ecran(p_code text, p_ecran text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_partie uuid := quiz_partie_active();
begin
  perform quiz_verifier_admin(p_code);
  if p_ecran not in ('accueil', 'question', 'grille', 'classement', 'viewers', 'podium') then
    raise exception 'Écran inconnu';
  end if;
  update quiz_parties set ecran = p_ecran where id = v_partie;
  perform quiz_diffuser(v_partie, false);
  return quiz_admin_etat(p_code);
end;
$$;

-- Ordre de passage de la Phase 1 (liste complète des ID dans l'ordre voulu)
create function public.quiz_admin_ordre_p1(p_code text, p_ids text[])
returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform quiz_verifier_admin(p_code);
  update quiz_questions q set rang_p1 = o.i
  from unnest(p_ids) with ordinality as o(id, i) where q.id = o.id;
  return true;
end;
$$;

-- Ordre de passage des joueurs pour la Phase 2 (null = classement automatique)
create function public.quiz_admin_ordre_joueurs(p_code text, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_partie uuid := quiz_partie_active();
begin
  perform quiz_verifier_admin(p_code);
  if (select phase from quiz_parties where id = v_partie) = 2 then
    raise exception 'La Phase 2 a commencé : ordre figé';
  end if;
  if p_ids is null then
    update quiz_joueurs set rang = null where partie_id = v_partie;
  else
    update quiz_joueurs j set rang = o.i from unnest(p_ids) with ordinality as o(id, i)
    where j.id = o.id and j.partie_id = v_partie;
  end if;
  perform quiz_diffuser(v_partie, false);
  return quiz_admin_etat(p_code);
end;
$$;

create function public.quiz_admin_demarrer_p1(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_w      record;
begin
  perform quiz_verifier_admin(p_code);
  if v_partie is null then raise exception 'Aucune partie : crée-en une'; end if;
  if not exists (select 1 from quiz_joueurs where partie_id = v_partie) then
    raise exception 'Aucun joueur n''a rejoint la partie';
  end if;
  if (select phase from quiz_parties where id = v_partie) = 0 then
    -- une équipe de viewers par joueur, viewers déjà inscrits répartis au hasard (équilibré)
    delete from quiz_equipes where partie_id = v_partie;
    insert into quiz_equipes (partie_id, numero, joueur_id, nom)
    select v_partie, ordre, id, nom from quiz_joueurs where partie_id = v_partie;
    perform pg_advisory_xact_lock(hashtext('quiz_equipes'));
    for v_w in select id from quiz_viewers where partie_id = v_partie order by random() loop
      update quiz_viewers set equipe = quiz_equipe_libre(v_partie) where id = v_w.id;
    end loop;
    update quiz_parties set phase = 1 where id = v_partie;
  end if;
  perform quiz_diffuser(v_partie, true);
  return quiz_admin_etat(p_code);
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin : préparation de la Phase 2
-- ---------------------------------------------------------------------------
-- Tire la grille : 3 questions par thème (sur 4) + 12 neutres (sur 14), placement aléatoire.
-- Conserve l'attribution des thèmes déjà faite. Peut être relancé tant que la Phase 2 n'a pas commencé.
create function public.quiz_admin_tirer_grille(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_theme  text;
  v_nb     integer;
begin
  perform quiz_verifier_admin(p_code);
  if (select phase from quiz_parties where id = v_partie) = 2 then
    raise exception 'La Phase 2 a commencé : grille figée';
  end if;

  drop table if exists pg_temp.tirage;
  create temp table tirage (theme text, question_id text) on commit drop;

  for v_theme in
    select distinct btrim(q.theme) from quiz_questions q
    where q.jouable and not q.retiree and quiz_est_phase(q, 2) and not quiz_est_neutre(q)
  loop
    insert into tirage
    select v_theme, q.id from quiz_questions q
    where q.jouable and not q.retiree and quiz_est_phase(q, 2) and not quiz_est_neutre(q) and btrim(q.theme) = v_theme
    order by random() limit 3;
    get diagnostics v_nb = row_count;
    if v_nb < 3 then raise exception 'Le thème « % » n''a que % question(s) jouable(s)', v_theme, v_nb; end if;
  end loop;

  insert into tirage
  select null, q.id from quiz_questions q
  where q.jouable and not q.retiree and quiz_est_phase(q, 2) and quiz_est_neutre(q)
  order by random() limit greatest(0, 36 - (select count(*) from tirage));

  if (select count(*) from tirage) <> 36 then
    raise exception 'Il faut 36 questions pour la grille, % disponibles', (select count(*) from tirage);
  end if;

  delete from quiz_cases where partie_id = v_partie;
  insert into quiz_cases (partie_id, position, theme, question_id)
  select v_partie, (row_number() over (order by random()) - 1)::smallint, theme, question_id from tirage;

  -- thèmes de la partie (attributions conservées)
  delete from quiz_themes where partie_id = v_partie and theme not in (select theme from tirage where theme is not null);
  insert into quiz_themes (partie_id, theme)
  select distinct v_partie, theme from tirage where theme is not null
  on conflict do nothing;

  perform quiz_diffuser(v_partie, true);
  return quiz_admin_etat(p_code);
end;
$$;

-- Attribue un thème à un joueur (null = aucun). 2 thèmes maximum par joueur.
create function public.quiz_admin_attribuer_theme(p_code text, p_theme text, p_joueur uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_partie uuid := quiz_partie_active();
begin
  perform quiz_verifier_admin(p_code);
  if (select phase from quiz_parties where id = v_partie) = 2 then
    raise exception 'La Phase 2 a commencé : thèmes figés';
  end if;
  if p_joueur is not null and (select count(*) from quiz_themes
      where partie_id = v_partie and joueur_id = p_joueur and theme <> p_theme) >= 2 then
    raise exception 'Ce joueur a déjà 2 thèmes';
  end if;
  update quiz_themes set joueur_id = p_joueur where partie_id = v_partie and theme = p_theme;
  if not found then raise exception 'Thème inconnu : tire d''abord la grille'; end if;
  perform quiz_diffuser(v_partie, true);
  return quiz_admin_etat(p_code);
end;
$$;

-- Démarre la Phase 2 : fige l'ordre des joueurs et les thèmes, forme les équipes de viewers
create function public.quiz_admin_demarrer_p2(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_p      quiz_parties;
  v_w      record;
begin
  perform quiz_verifier_admin(p_code);
  select * into v_p from quiz_parties where id = v_partie;
  if v_p.phase <> 1 then raise exception 'La Phase 1 doit être en cours'; end if;
  if exists (select 1 from quiz_tours where id = v_p.tour_courant and etape <> 'revelee') then
    raise exception 'Révèle ou annule d''abord la question en cours';
  end if;
  if (select count(*) from quiz_cases where partie_id = v_partie) <> 36 then
    raise exception 'Tire d''abord la grille';
  end if;
  -- 2 thèmes par joueur (à 3 joueurs, 2 thèmes restent sans propriétaire)
  if exists (select 1 from quiz_joueurs j where j.partie_id = v_partie
             and (select count(*) from quiz_themes t where t.partie_id = v_partie and t.joueur_id = j.id) <> 2) then
    raise exception 'Chaque joueur doit avoir 2 thèmes';
  end if;
  -- thèmes non choisis : leurs cases deviennent neutres
  update quiz_cases c set theme = null
  where c.partie_id = v_partie
    and c.theme in (select theme from quiz_themes where partie_id = v_partie and joueur_id is null);
  delete from quiz_themes where partie_id = v_partie and joueur_id is null;

  -- ordre de passage figé
  update quiz_joueurs j set rang = o.rang_effectif from quiz_joueurs_ordonnes(v_partie) o where j.id = o.id;

  -- même nombre de tours pour chacun (28 à 4 joueurs, 27 à 3)
  update quiz_parties set phase = 2, tour_p2 = 0, ecran = 'grille', tour_courant = null,
    nb_tours_p2 = greatest(1, nb_tours_p2 - nb_tours_p2 % greatest(1, (select count(*) from quiz_joueurs where partie_id = v_partie)))
  where id = v_partie;
  perform quiz_diffuser(v_partie, true);
  return quiz_admin_etat(p_code);
end;
$$;

-- Mémorisation : la vraie grille est montrée à tous pendant duree_memo secondes (p_arreter : y mettre fin)
create function public.quiz_admin_memoriser(p_code text, p_arreter boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_p      quiz_parties;
begin
  perform quiz_verifier_admin(p_code);
  select * into v_p from quiz_parties where id = v_partie;
  if v_p.phase <> 2 then raise exception 'Démarre d''abord la Phase 2'; end if;
  if p_arreter then
    update quiz_parties set memo_fin = null where id = v_partie;
  else
    if exists (select 1 from quiz_tours where id = v_p.tour_courant and etape <> 'revelee') then
      raise exception 'Révèle ou annule d''abord la question en cours';
    end if;
    update quiz_parties set memo_fin = clock_timestamp() + make_interval(secs => duree_memo),
      ecran = 'grille', tour_courant = null
    where id = v_partie;
  end if;
  perform quiz_diffuser(v_partie, true);
  return quiz_admin_etat(p_code);
end;
$$;

-- Remplace la question d'une case non jouée par une question non utilisée du même thème
create function public.quiz_admin_remplacer_case(p_code text, p_position integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_c      quiz_cases;
  v_q      text;
begin
  perform quiz_verifier_admin(p_code);
  select * into v_c from quiz_cases where partie_id = v_partie and position = p_position;
  if not found then raise exception 'Case inconnue'; end if;
  if v_c.tour_id is not null then raise exception 'Case déjà jouée'; end if;
  select q.id into v_q from quiz_questions q
  where q.jouable and not q.retiree and quiz_est_phase(q, 2)
    and (case when v_c.theme is null then quiz_est_neutre(q) else not quiz_est_neutre(q) and btrim(q.theme) = v_c.theme end)
    and q.id not in (select question_id from quiz_cases where partie_id = v_partie)
    and q.id not in (select question_id from quiz_tours where partie_id = v_partie and question_id is not null)
  order by random() limit 1;
  if v_q is null then raise exception 'Plus aucune question de remplacement pour ce thème'; end if;
  update quiz_cases set question_id = v_q where partie_id = v_partie and position = p_position;
  return quiz_admin_etat(p_code);
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin : lancement des questions
-- ---------------------------------------------------------------------------
create function public.quiz_creer_tour(p_partie uuid, p_phase integer, p_q quiz_questions,
  p_sollicites uuid[], p_case integer default null, p_actif uuid default null, p_proprietaire uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_p   quiz_parties;
  v_m   jsonb := quiz_melanger(p_q);
  v_id  bigint;
begin
  select * into v_p from quiz_parties where id = p_partie;
  insert into quiz_tours (partie_id, phase, numero, question_id, case_position, joueur_actif, proprietaire,
                          sollicites, question, propositions, bonne_index, fin_viewers)
  values (p_partie, p_phase, (select count(*) + 1 from quiz_tours where partie_id = p_partie and phase = p_phase),
          p_q.id, p_case, p_actif, p_proprietaire, p_sollicites, p_q.question, v_m->'propositions',
          (v_m->>'bonne_index')::int,
          clock_timestamp() + make_interval(secs => case when p_phase = 0 then 0 else v_p.duree_viewers end))
  returning id into v_id;
  if p_case is not null then
    update quiz_cases set tour_id = v_id where partie_id = p_partie and position = p_case;
  end if;
  update quiz_parties set tour_courant = v_id, ecran = 'question' where id = p_partie;
  perform quiz_diffuser(p_partie, true);
end;
$$;

create function public.quiz_verifier_lancement(p_partie uuid)
returns quiz_parties language plpgsql security definer set search_path = public as $$
declare v_p quiz_parties;
begin
  select * into v_p from quiz_parties where id = p_partie;
  if v_p.id is null then raise exception 'Aucune partie'; end if;
  if v_p.phase = 0 then raise exception 'Démarre d''abord la Phase 1'; end if;
  if exists (select 1 from quiz_tours where id = v_p.tour_courant and etape <> 'revelee') then
    raise exception 'Révèle ou annule d''abord la question en cours';
  end if;
  return v_p;
end;
$$;

-- Phase 1 : lance une question (tous les joueurs répondent)
create function public.quiz_admin_lancer(p_code text, p_question text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_p      quiz_parties;
  v_q      quiz_questions;
begin
  perform quiz_verifier_admin(p_code);
  v_p := quiz_verifier_lancement(v_partie);
  if v_p.phase <> 1 then raise exception 'La Phase 2 a commencé : clique une case de la grille'; end if;
  select * into v_q from quiz_questions where id = p_question;
  if not found or not v_q.jouable then raise exception 'Question % introuvable ou incomplète', p_question; end if;
  perform quiz_creer_tour(v_partie, 1, v_q, (select array_agg(id) from quiz_joueurs where partie_id = v_partie));
  return quiz_admin_etat(p_code);
end;
$$;

-- Phase 2 : lance la question d'une case pour le joueur dont c'est le tour
create function public.quiz_admin_lancer_case(p_code text, p_position integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_p      quiz_parties;
  v_c      quiz_cases;
  v_q      quiz_questions;
  v_actif  uuid;
  v_proprio uuid;
begin
  perform quiz_verifier_admin(p_code);
  v_p := quiz_verifier_lancement(v_partie);
  if v_p.phase <> 2 then raise exception 'Démarre d''abord la Phase 2'; end if;
  if v_p.memo_fin > clock_timestamp() then raise exception 'Mémorisation en cours : attends la fin ou arrête-la'; end if;
  select * into v_c from quiz_cases where partie_id = v_partie and position = p_position;
  if not found then raise exception 'Case inconnue'; end if;
  if v_c.tour_id is not null then raise exception 'Case déjà jouée'; end if;
  select * into v_q from quiz_questions where id = v_c.question_id;

  v_actif := quiz_joueur_du_tour(v_partie);
  select joueur_id into v_proprio from quiz_themes where partie_id = v_partie and theme = v_c.theme;

  if v_c.theme is not null and v_proprio is not null and v_proprio <> v_actif then
    -- vol : le voleur et le propriétaire répondent en parallèle, à l'aveugle
    perform quiz_creer_tour(v_partie, 2, v_q, array[v_actif, v_proprio], p_position, v_actif, v_proprio);
  else
    perform quiz_creer_tour(v_partie, 2, v_q, array[v_actif], p_position, v_actif, null);
  end if;
  return quiz_admin_etat(p_code);
end;
$$;

-- Départage : question tirée parmi les questions de remplacement non jouées
create function public.quiz_admin_departage(p_code text, p_joueurs uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_q      quiz_questions;
begin
  perform quiz_verifier_admin(p_code);
  perform quiz_verifier_lancement(v_partie);
  if coalesce(cardinality(p_joueurs), 0) < 2 then raise exception 'Choisis au moins 2 joueurs'; end if;
  select q.* into v_q from quiz_questions q
  where q.jouable and not q.retiree and quiz_est_phase(q, 2)
    and q.id not in (select question_id from quiz_cases where partie_id = v_partie)
    and q.id not in (select question_id from quiz_tours where partie_id = v_partie and question_id is not null)
  order by random() limit 1;
  if v_q.id is null then
    select q.* into v_q from quiz_questions q
    where q.jouable and not q.retiree
      and q.id not in (select question_id from quiz_tours where partie_id = v_partie and question_id is not null)
      and q.id not in (select question_id from quiz_cases where partie_id = v_partie)
    order by random() limit 1;
  end if;
  if v_q.id is null then raise exception 'Plus aucune question disponible pour un départage'; end if;
  perform quiz_creer_tour(v_partie, 0, v_q, p_joueurs);
  return quiz_admin_etat(p_code);
end;
$$;

-- Clôt les réponses des joueurs (sans révéler)
create function public.quiz_admin_fermer(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_partie uuid := quiz_partie_active();
begin
  perform quiz_verifier_admin(p_code);
  update quiz_tours set etape = 'fermee'
  where id = (select tour_courant from quiz_parties where id = v_partie) and etape = 'question';
  perform quiz_diffuser(v_partie, false);
  return quiz_admin_etat(p_code);
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin : révélation et barème
-- ---------------------------------------------------------------------------
create function public.quiz_admin_reveler(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie  uuid := quiz_partie_active();
  v_p       quiz_parties;
  v_t       quiz_tours;
  v_juste_actif boolean;
  v_pts_viewer  integer;
begin
  perform quiz_verifier_admin(p_code);
  select * into v_p from quiz_parties where id = v_partie;
  select * into v_t from quiz_tours where id = v_p.tour_courant for update;
  if not found then raise exception 'Aucune question en cours'; end if;
  if v_t.etape = 'revelee' then raise exception 'Déjà révélée'; end if;

  update quiz_reponses_joueurs set correct = (choix = v_t.bonne_index) where tour_id = v_t.id;

  if v_t.phase = 1 then
    update quiz_reponses_joueurs set points = case when correct then v_p.pts_p1 else 0 end where tour_id = v_t.id;

  elsif v_t.phase = 2 then
    select coalesce(bool_or(correct), false) into v_juste_actif from quiz_reponses_joueurs
    where tour_id = v_t.id and joueur_id = v_t.joueur_actif;
    update quiz_reponses_joueurs r set points = case
      when r.joueur_id = v_t.joueur_actif and r.correct then
        case when v_t.proprietaire is null then v_p.pts_p2 else v_p.pts_vol end
      when r.joueur_id = v_t.proprietaire and r.correct and not v_juste_actif then v_p.pts_droit
      else 0 end
    where r.tour_id = v_t.id;

  else -- départage : le premier qui répond juste
    update quiz_tours set gagnant_id = (
      select joueur_id from quiz_reponses_joueurs where tour_id = v_t.id and correct order by repondu_le limit 1)
    where id = v_t.id returning * into v_t;
    -- avant la Phase 2 : le gagnant passe devant les autres joueurs du départage
    if v_p.phase = 1 and v_t.gagnant_id is not null then
      with ord as (select o.id, o.rang_effectif r from quiz_joueurs_ordonnes(v_partie) o),
           places as (select r, row_number() over (order by r) k from ord where id = any (v_t.sollicites)),
           partants as (select id, row_number() over (order by (id = v_t.gagnant_id) desc, r) k
                        from ord where id = any (v_t.sollicites)),
           nouvel as (select o.id, coalesce(pl.r, o.r) nr from ord o
                      left join partants pa on pa.id = o.id left join places pl on pl.k = pa.k)
      update quiz_joueurs j set rang = n.nr from nouvel n where j.id = n.id;
    end if;
  end if;

  -- scores et temps cumulés des joueurs (temps des bonnes réponses, hors départage)
  update quiz_joueurs j set score = j.score + r.points,
    temps_ms = j.temps_ms + case when r.correct and v_t.phase <> 0 then r.temps_ms else 0 end
  from quiz_reponses_joueurs r where r.tour_id = v_t.id and r.joueur_id = j.id;

  -- viewers
  if v_t.phase in (1, 2) then
    v_pts_viewer := case when v_t.phase = 1 then v_p.pts_viewer_p1 else v_p.pts_viewer_p2 end;
    update quiz_reponses_viewers set correct = (choix = v_t.bonne_index),
      points = case when choix = v_t.bonne_index then v_pts_viewer else 0 end
    where tour_id = v_t.id;
    update quiz_viewers w set score = w.score + r.points, temps_ms = w.temps_ms + r.temps_ms
    from quiz_reponses_viewers r where r.tour_id = v_t.id and r.viewer_id = w.id and r.correct;
  end if;

  if v_t.phase = 2 then
    update quiz_parties set tour_p2 = tour_p2 + 1 where id = v_partie;
  end if;

  update quiz_tours set etape = 'revelee', revelee_le = clock_timestamp() where id = v_t.id;
  perform quiz_diffuser(v_partie, true);
  return quiz_admin_etat(p_code);
end;
$$;

-- Annule la question en cours (retire les points et les temps si elle était révélée)
create function public.quiz_admin_annuler(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_t      quiz_tours;
begin
  perform quiz_verifier_admin(p_code);
  select t.* into v_t from quiz_tours t join quiz_parties p on p.tour_courant = t.id where p.id = v_partie;
  if not found then raise exception 'Aucune question à annuler'; end if;

  if v_t.etape = 'revelee' then
    update quiz_joueurs j set score = j.score - r.points,
      temps_ms = j.temps_ms - case when r.correct and v_t.phase <> 0 then r.temps_ms else 0 end
    from quiz_reponses_joueurs r where r.tour_id = v_t.id and r.joueur_id = j.id;
    update quiz_viewers w set score = w.score - r.points, temps_ms = w.temps_ms - r.temps_ms
    from quiz_reponses_viewers r where r.tour_id = v_t.id and r.viewer_id = w.id and r.correct;
    if v_t.phase = 2 then
      update quiz_parties set tour_p2 = greatest(0, tour_p2 - 1) where id = v_partie;
    end if;
  end if;

  update quiz_cases set tour_id = null where tour_id = v_t.id;
  update quiz_parties set tour_courant = null,
    ecran = case when phase = 2 then 'grille' else ecran end where id = v_partie;
  delete from quiz_tours where id = v_t.id;
  perform quiz_diffuser(v_partie, true);
  return quiz_admin_etat(p_code);
end;
$$;

-- ---------------------------------------------------------------------------
-- Bonus : le joueur consulte l'avis de son équipe de viewers
-- ---------------------------------------------------------------------------
create function public.quiz_joueur_bonus(p_jeton uuid, p_tour bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_j quiz_joueurs;
  v_t quiz_tours;
  v_p quiz_parties;
begin
  select * into v_j from quiz_joueurs where jeton = p_jeton;
  if not found then raise exception 'Joueur inconnu'; end if;
  select * into v_p from quiz_parties where id = v_j.partie_id;
  select * into v_t from quiz_tours where id = p_tour for update;
  if not found or v_t.id is distinct from v_p.tour_courant then raise exception 'Cette question n''est plus en cours'; end if;
  if v_t.phase = 0 then
    raise exception 'Pas de bonus sur une question de départage';
  end if;
  if not (v_j.id = any (v_t.sollicites)) then raise exception 'Ce n''est pas à toi de répondre'; end if;
  if v_t.etape <> 'question' then raise exception 'Les réponses sont closes'; end if;
  if exists (select 1 from quiz_reponses_joueurs where tour_id = v_t.id and joueur_id = v_j.id) then
    raise exception 'Tu as déjà répondu';
  end if;
  if not exists (select 1 from quiz_bonus where tour_id = v_t.id and joueur_id = v_j.id) then
    if (select count(*) from quiz_bonus b join quiz_tours t on t.id = b.tour_id
        where b.joueur_id = v_j.id and t.partie_id = v_p.id) >= v_p.nb_bonus then
      raise exception 'Plus de bonus disponible';
    end if;
    insert into quiz_bonus (tour_id, joueur_id) values (v_t.id, v_j.id);
    perform quiz_diffuser(v_p.id, false);
  end if;
  return jsonb_build_object('fin_viewers', v_t.fin_viewers);
end;
$$;

-- Avis de l'équipe, disponible une fois le vote des viewers terminé :
-- répartition des votes, réponse(s) majoritaire(s), réponse du viewer le mieux classé ayant voté
create function public.quiz_joueur_aide(p_jeton uuid, p_tour bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_j      quiz_joueurs;
  v_t      quiz_tours;
  v_equipe smallint;
  v_stats  integer[];
  v_max    integer;
  v_best   record;
begin
  select * into v_j from quiz_joueurs where jeton = p_jeton;
  if not found then raise exception 'Joueur inconnu'; end if;
  select * into v_t from quiz_tours where id = p_tour;
  if not found or not exists (select 1 from quiz_bonus where tour_id = p_tour and joueur_id = v_j.id) then
    raise exception 'Bonus non activé sur cette question';
  end if;
  if clock_timestamp() < v_t.fin_viewers then
    return jsonb_build_object('attendre', true, 'fin_viewers', v_t.fin_viewers);
  end if;
  select numero into v_equipe from quiz_equipes where joueur_id = v_j.id;

  select array[count(*) filter (where r.choix = 0), count(*) filter (where r.choix = 1),
               count(*) filter (where r.choix = 2), count(*) filter (where r.choix = 3)]
    into v_stats
  from quiz_reponses_viewers r join quiz_viewers w on w.id = r.viewer_id
  where r.tour_id = v_t.id and w.equipe = v_equipe;
  select max(x) into v_max from unnest(v_stats) x;

  select w.pseudo, r.choix into v_best
  from quiz_reponses_viewers r join quiz_viewers w on w.id = r.viewer_id
  where r.tour_id = v_t.id and w.equipe = v_equipe
  order by w.score desc, w.temps_ms, w.rejoint_le limit 1;

  return jsonb_build_object(
    'attendre', false,
    'membres', (select count(*) from quiz_viewers where partie_id = v_t.partie_id and equipe = v_equipe),
    'stats', to_jsonb(v_stats),
    'majorite', case when v_max > 0 then (select jsonb_agg(i - 1) from generate_subscripts(v_stats, 1) i where v_stats[i] = v_max) else '[]'::jsonb end,
    'meilleur', case when v_best.pseudo is not null then jsonb_build_object('pseudo', v_best.pseudo, 'choix', v_best.choix) end);
end;
$$;

-- ---------------------------------------------------------------------------
-- Mode test (case « Mode test » des réglages)
-- ---------------------------------------------------------------------------
-- Réponses aléatoires (une chance sur deux de répondre juste, pour des classements variés)
-- p_cible : 'viewers' (viewers qui n'ont pas encore répondu) ou 'joueurs' (joueurs sollicités)
create function public.quiz_admin_test_reponses(p_code text, p_cible text default 'viewers')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_p      quiz_parties;
  v_t      quiz_tours;
  v_ecoule integer;
  v_duree  integer;
begin
  perform quiz_verifier_admin(p_code);
  select * into v_p from quiz_parties where id = v_partie;
  if not coalesce(v_p.mode_test, false) then raise exception 'Active d''abord le mode test dans les réglages'; end if;
  select * into v_t from quiz_tours where id = v_p.tour_courant for update;
  if not found or v_t.etape = 'revelee' then raise exception 'Aucune question en cours'; end if;
  v_ecoule := (extract(epoch from clock_timestamp() - v_t.ouverte_le) * 1000)::int;
  v_duree := greatest(1, (extract(epoch from v_t.fin_viewers - v_t.ouverte_le) * 1000)::int);

  if p_cible = 'joueurs' and v_t.etape = 'question' then
    insert into quiz_reponses_joueurs (tour_id, joueur_id, choix, temps_ms)
    select v_t.id, j, case when random() < 0.5 then v_t.bonne_index else floor(random() * 4)::int end,
           greatest(500, (random() * v_ecoule)::int)
    from unnest(v_t.sollicites) j
    on conflict do nothing;
    update quiz_tours set etape = 'fermee' where id = v_t.id;
  end if;

  if p_cible = 'viewers' and v_t.phase <> 0 then
    insert into quiz_reponses_viewers (tour_id, viewer_id, choix, temps_ms)
    select v_t.id, w.id, case when random() < 0.5 then v_t.bonne_index else floor(random() * 4)::int end,
           500 + (random() * (least(v_ecoule, v_duree) - 500))::int
    from quiz_viewers w where w.partie_id = v_partie
    on conflict do nothing;
  end if;

  perform quiz_diffuser(v_partie, false);
  return quiz_admin_etat(p_code);
end;
$$;

-- Crée des viewers fictifs (répartis dans les équipes si la Phase 1 a démarré)
create function public.quiz_admin_test_viewers(p_code text, p_nb integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_partie uuid := quiz_partie_active();
  v_p      quiz_parties;
  v_debut  integer;
  v_id     uuid;
begin
  perform quiz_verifier_admin(p_code);
  select * into v_p from quiz_parties where id = v_partie;
  if not coalesce(v_p.mode_test, false) then raise exception 'Active d''abord le mode test dans les réglages'; end if;
  if p_nb not between 1 and 500 then raise exception 'Entre 1 et 500 viewers'; end if;
  select count(*) into v_debut from quiz_viewers where partie_id = v_partie and pseudo like 'Fictif-%';
  perform pg_advisory_xact_lock(hashtext('quiz_equipes'));
  for i in 1 .. p_nb loop
    insert into quiz_viewers (partie_id, pseudo) values (v_partie, 'Fictif-' || (v_debut + i)) returning id into v_id;
    if v_p.phase >= 1 then
      update quiz_viewers set equipe = quiz_equipe_libre(v_partie) where id = v_id;
    end if;
  end loop;
  perform quiz_diffuser(v_partie, true);
  return quiz_admin_etat(p_code);
end;
$$;

-- ---------------------------------------------------------------------------
-- Droits : seules ces fonctions sont appelables depuis le web
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'quiz\_%'
  loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', r.proname, r.args);
    if r.proname in ('quiz_etat', 'quiz_joueur_rejoindre', 'quiz_joueur_moi', 'quiz_joueur_repondre',
                     'quiz_joueur_bonus', 'quiz_joueur_aide',
                     'quiz_viewer_rejoindre', 'quiz_viewer_voter')
       or (r.proname like 'quiz\_admin\_%') then
      execute format('grant execute on function public.%I(%s) to anon, authenticated', r.proname, r.args);
    end if;
  end loop;
end;
$$;
