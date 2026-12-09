# SPEC — promo Klutchy « Une soirée de joueur »

- Format : 1080×1920, 30 i/s, 23 s. Muet (pensé pour défiler sans le son). Tout ce qui se lit tient dans la zone sûre 288–1248 px en hauteur, 120–888 px en largeur.
- Couleurs : fond #0b0a0e, surface #141319, ligne #2a2733, texte #f1eff6, gris #8d8999, accent #9146ff, like #ff4d5e, Hype #ffb020. Police : Geist 500/700/800/900, Geist Mono pour les badges.
- Titres : 84–96 px, 900, interlettrage −0,04 em, 2 lignes max, 5 mots par ligne max. Texte d'interface agrandi ×2 par rapport à l'app (jamais sous 28 px).
- Mouvements : entrées 0,35–0,5 s en `power3.out` ; pop des boutons 0,35 s en `back.out(2.4)` ; jamais de `ease: "none"` sauf les compteurs.
- Interdit : interface inventée (tous les libellés viennent de l'app), titres sur capture assombrie, logo collé dans un coin, cartes de fonctions côte à côte.

| Scène | Temps | Ce qu'on voit |
| --- | --- | --- |
| hook | 0–3,2 s | « Ton meilleur clip / mérite un public. » ; dessous, une carte clip (vidéo de la manette 3D de Klutchy) avec le compteur de j'aime qui monte de 248 à 1,2 k |
| feed | 3,2–7,6 s | la carte remplit l'écran : double-tape → cœurs, 1,2 k → 1,3 k ; le bouton Hype devient jaune, l'étiquette « Hypé ×3 » arrive ; « Like. Commente. Hype. » mot par mot |
| explore | 7,6–11,2 s | « 982 jeux. » (compteur), puces de genres, 6 pochettes en cascade avec inclinaison ; FC 27 se sélectionne |
| lobby | 11,2–15,6 s | « Trouve ton adversaire. » ; carte lobby 1v1 EA FC 27, PlayStation, 1/2 → un joueur rejoint → 2/2, « Complet » ; les identifiants PSN des deux joueurs apparaissent |
| qg | 15,6–19,6 s | « Ton QG. Ton vocal. » ; en-tête du QG, salon « Vocal » 4/8, quatre tuiles d'avatars qui s'allument quand ils parlent |
| end | 19,6–23 s | l'icône Klutchy arrive avec un rebond, le nom s'écrit, « Le réseau des clips de jeux vidéo. », l'adresse val-clg.github.io tenue 2 s |
