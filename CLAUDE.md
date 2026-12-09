# Klutchy : règles pour Claude

Klutchy est le réseau social des clips de jeux vidéo (ancien nom : Respawn). C'est une appli web installable (PWA) façon TikTok : fil « Pour toi », likes, commentaires, Hype, messages, QG (serveurs façon Discord avec salons texte et vocaux), Lobbies.

Deux personnes travaillent sur ce projet, chacune avec son propre Claude. Ce fichier est la référence commune : mettez-le à jour quand une règle change.

## Règles à toujours suivre

- **Tout écrire en français** : réponses, messages de suivi, messages de commit, textes de l'appli.
- **Ne jamais supprimer les vidéos, comptes ou contenus des vrais utilisateurs** dans Supabase. En cas de nettoyage, ne toucher qu'à ce qu'on a créé soi-même, et demander avant.
- **Aucun secret dans le code ni dans le chat** : pas de mot de passe, pas de jeton Supabase, pas de clé « service_role ». Chacun se connecte avec ses propres accès (`gh auth login`, `supabase login`). La clé « publishable » de `js/config.js` est faite pour être publique.
- **Pas d'achat, pas de création de compte à la place de quelqu'un.** Le domaine (klutchy.fr semblait libre) sera acheté par le propriétaire lui-même.
- Le dépôt est **public** (c'est lui qui sert le site) : rien de privé dans les fichiers.

## Publier une modification

1. `git pull` avant de commencer (deux personnes poussent sur `main`).
2. Faire la modification.
3. **Augmenter la version du service worker** dans `sw.js` (`const VERSION = "klutchy-vNN"`, +1). Sans ça, les téléphones qui ont installé l'appli gardent l'ancienne version en cache.
4. Si une icône change : garder les mêmes noms de fichiers mais augmenter le `?v=N` dans `index.html`, `manifest.webmanifest`, `sw.js` et `js/app.js`.
5. Commit en français, puis `git push` sur `main` : GitHub Pages met https://val-clg.github.io à jour en une à deux minutes.
6. Pour un gros changement, travailler sur une branche et ouvrir une pull request.

## Structure

- `index.html` : toute l'interface (une seule page), sprite d'icônes SVG (`#i-home`, `#i-bolt`…).
- `css/app.css` : tout le style. Variables dans `:root` (`--bg`, `--accent` blanc, `--accent-ink` pour le texte posé dessus…).
- `js/config.js` : adresse et clé publique Supabase, `demo: false`.
- `js/app.js` : cœur de l'appli (fil, « Pour toi », lecteur, upload, profil, menu manette du bas). Script classique, partage la portée globale avec `social.js`.
- `js/social.js` : messages, groupes, QG, salons, lobbies, invitations.
- `js/cloud.js` (module) : tout l'accès à Supabase (auth, clips, upload avec progression, vues, temps réel).
- `js/compress.js` (module) : compression vidéo sur le téléphone avant l'envoi (WebCodecs via mediabunny).
- `js/fx3d.js` (module) : effets 3D.
- `sw.js` : service worker (cache hors ligne).
- `assets/icons/klutchy-*.png` : icônes de l'appli. `assets/manette-3d.mp4` : manette 3D de l'écran de connexion et de la page d'installation.
- `supabase/*.sql` : schéma de la base (tables, règles RLS, fonctions). Peuvent être relancés sans risque.
- `hf-*/` : projets vidéo HyperFrames (HTML rendu en vidéo). `hf-icon` = le logo (K en verre irisé, Three.js), `hf-pad` = la manette 3D, `hf-promo` = la vidéo promo. Rendu : `npx --yes hyperframes@0.10.23 render` dans le dossier (Node.js requis).
- `MISE-EN-LIGNE.md` : réglages Supabase et limites de l'offre gratuite.

Fichiers longs (`app.js` ~1300 lignes, `app.css` ~660) : lire la partie utile plutôt que tout le fichier, et faire des modifications ciblées.

## Supabase

- Projet : `zlvogqqhmseedrnoemrg` (https://zlvogqqhmseedrnoemrg.supabase.co).
- Lancer du SQL depuis le terminal (après `supabase login`) :
  - lecture : `supabase db query --remote=zlvogqqhmseedrnoemrg --read-only "select …"`
  - écriture : `supabase db query --remote=zlvogqqhmseedrnoemrg --yes "update …"`
  - un fichier : `supabase db query --remote=zlvogqqhmseedrnoemrg --yes -f supabase/xx.sql`
- Sécurité par RLS : chaque table a ses règles. Les nouvelles colonnes sensibles sont protégées par des triggers (ex. `profiles.verified`, `clips.views`).
- **Badge certifié** : ne se donne qu'en SQL (`update profiles set verified = true where handle = '…'`). Personne ne peut se l'attribuer depuis l'appli.
- **Vues** : comptées par la fonction `add_view(clip)` (après 2 s de visionnage, une fois par session, pas pour ses propres clips).
- Compte officiel : `@klutchy` (certifié). QG officiel : « Klutchy », code d'invitation `klutchy`. Jeu officiel : `c_klutchy`.
- Stockage : seaux `clips` (vidéos) et `images` (avatars, couvertures). Limite de 50 Mo par fichier (offre gratuite).

## Tester en local

- Lancer un serveur : `python3 -m http.server 5179`, puis ouvrir http://localhost:5179/?web=1 (`?web=1` évite la page « Installe Klutchy » sur ordinateur).
- Vider le cache du service worker si l'appli ne change pas : dans la console, désinscrire le service worker et vider `caches`.
- Tester en taille téléphone (375×812) : le menu manette du bas n'apparaît que sur mobile.
- Vérifier : pas d'erreur dans la console, et les écrans touchés (fil, profil, upload, QG…).

## Choix déjà faits (à respecter)

- Identité : nom **Klutchy**, logo = K anguleux en verre irisé. Style de l'appli : **noir mat, minimaliste, sans violet** (fond `#0b0b0d`, accent blanc `#f4f4f5`, pas de dégradés ni de lueurs). Les seules couleurs : rouge des likes, or de la Hype, couleurs des rangs.
- Menu du bas sur mobile = **manette interactive noire mate et discrète** (sans autocollant) : toucher la manette ou la glisser vers le haut la fait remonter, les boutons ressortent et un tiroir de raccourcis (Explorer, Chercher, Messages, Activité) s'ouvre. Elle penche un peu du côté du bouton touché.
- Fil « Pour toi » en **cartes Plein cadre** : la vidéo remplit la carte, le cadre prend la couleur du rang du clip. La Hype fait monter le rang : commun (0), rare (1), épique (5), légendaire (15 Hypes), voir `TIERS` dans `app.js`. Actions dans une pilule en bas à droite (j'aime, bulle avec le nombre de commentaires, Hype, « ⋯ »). Pas de colonne de boutons à droite façon TikTok.
- « Pour toi » : nouveau mélange à chaque lancement et à chaque toucher sur « Pour toi », les vidéos déjà vues passent derrière pendant ~2 jours, et le fil apprend les jeux, catégories et genres aimés.
- Upload en arrière-plan (pastille de progression en haut), couverture au choix (image de la vidéo ou image importée), barre de progression déplaçable, fenêtres qui se ferment en glissant vers le bas.
- Plus aucun faux contenu de démo : `demo: false`.
- Noms internes hérités de Respawn (`RESPAWN_CONFIG`, clés de stockage `rsp.`, base locale `respawn-v2`) : les laisser tels quels, les changer ferait perdre les données des utilisateurs.
