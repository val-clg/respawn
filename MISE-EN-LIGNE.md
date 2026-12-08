# Mettre Respawn en ligne

Deux services gratuits : **Supabase** (comptes, base de données, vidéos, temps réel) et **Vercel** (le site en https).
Compte environ 15 minutes.

## 1. Créer le serveur sur Supabase

1. Va sur https://supabase.com, crée un compte, puis **New project**.
   Choisis un nom (`respawn`), un mot de passe de base de données (garde-le pour toi) et la région **Europe (Paris ou Frankfurt)**.
2. Quand le projet est prêt : menu de gauche **SQL Editor** > **New query**.
   Copie tout le contenu du fichier `supabase/schema.sql`, colle-le, clique **Run**. Tu dois voir « Success ».
3. Menu **Authentication** > **Sign In / Providers** > **Email** :
   - pour tester entre potes, tu peux désactiver **Confirm email** (sinon chaque inscrit doit cliquer un lien reçu par mail) ;
   - pour un vrai lancement, laisse-le activé.
4. Menu **Project Settings** > **API**. Copie :
   - **Project URL** (du genre `https://abcd1234.supabase.co`)
   - la clé **anon public** (longue chaîne qui commence par `eyJ…`)

   ⚠️ Ne copie jamais la clé **service_role** : elle donne tous les droits.

5. Ouvre `js/config.js` et colle les deux valeurs :

```js
window.RESPAWN_CONFIG = {
  supabaseUrl: "https://abcd1234.supabase.co",
  supabaseAnonKey: "eyJ...",
};
```

Recharge l'app : l'écran d'accueil demande maintenant un email et un mot de passe. C'est branché.

## 2. Mettre le site en ligne avec Vercel

Dans le Terminal, depuis le dossier du projet :

```bash
npx vercel login
```

```bash
npx vercel --prod
```

Réponds aux questions (garde les réponses par défaut). À la fin, Vercel affiche ton lien, du genre `https://respawn-xxx.vercel.app`.

Ensuite, dans Supabase > **Authentication** > **URL Configuration**, mets ce lien dans **Site URL**
(c'est là que mènent les liens de confirmation par email).

## 3. L'installer sur ton téléphone

Ouvre le lien Vercel sur ton téléphone :
- **iPhone** : Safari > bouton Partager > « Sur l'écran d'accueil »
- **Android** : Chrome > menu ⋮ > « Installer l'application »

## Bon à savoir

- Plan gratuit Supabase : 500 Mo de base, 1 Go de fichiers, 5 Go de bande passante par mois.
  Les vidéos remplissent vite le stockage : vise des clips courts (60 s, 50 Mo maximum par clip).
- Après une modification du code, relance `npx vercel --prod` pour mettre la nouvelle version en ligne.
- Les pochettes de jeux viennent des images promotionnelles Steam. Pour un lancement public, passe par une API
  officielle comme IGDB, et vérifie les conditions d'utilisation.
