# Klutchy en ligne

- **Adresse de l'app :** https://val-clg.github.io
- **Code :** https://github.com/val-clg/val-clg.github.io (chaque modification envoyée sur GitHub met le site à jour en une minute environ)
- **Serveur :** Supabase, projet `zlvogqqhmseedrnoemrg`

## Base de données (Supabase → SQL Editor → New query → Run)

1. `supabase/schema.sql` : comptes, clips, likes, Hype, notifications, messages. **Déjà fait.**
2. `supabase/02-qg-lobbies.sql` : QG (serveurs, salons texte et vocaux) et Lobbies. **À lancer**, sinon ces onglets affichent « Mise à jour du serveur nécessaire ».

Les deux fichiers peuvent être relancés sans risque.

## Réglages Supabase à vérifier

- **Authentication → URL Configuration** : Site URL = `https://val-clg.github.io`, et la même adresse dans Redirect URLs.
- **Authentication → Sign In / Providers → Email → Confirm email** : désactivé pour tester vite, activé pour un vrai lancement.

## Bon à savoir

- **Vidéos :** compressées sur le téléphone avant l'envoi (720p, 7 minutes maximum, limite de 50 Mo par fichier sur l'offre gratuite de Supabase).
- **Vocal :** le son passe directement entre les appareils (WebRTC), 8 personnes maximum par salon vocal. Pour des salons bien plus grands, ou pour les réseaux très fermés (certains réseaux d'entreprise ou d'école), il faudra un service audio dédié comme LiveKit.
- **Démo :** `demo: true` dans `js/config.js` affiche les comptes et clips de démo (extraits de bandes-annonces officielles Steam). Mets `false` pour le vrai lancement.
- **Offre gratuite de Supabase :** 500 Mo de base de données, 1 Go de fichiers, 5 Go de bande passante par mois.
