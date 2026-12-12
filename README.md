# 🛒 TECH NDJAMENA — Application de gestion (HTML / CSS / JS)

Application 100% front-end (aucun serveur) pour gérer une boutique électronique à Moursal, N'Djamena.

## 📦 Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Page unique (login + app) |
| `styles.css` | Styles modernes, cartes, KPI, barres de progression |
| `firebase-config.js` | Configuration Firebase (Auth + Firestore) |
| `app.js` | Toute la logique : auth, ventes, stock, analyses, prédictions |
| `README.md` | Ce fichier |

## 🚀 Installation

### 1. Créer le projet Firebase
1. [console.firebase.google.com](https://console.firebase.google.com/) → **Ajouter un projet**
2. Utiliser le projet `tech-ndjamena` déjà lié dans `firebase-config.js`.

### 2. Activer Authentication
- Menu **Authentication → Sign-in method** → activer **E-mail/Mot de passe**
- Dans **Authentication → Utilisateurs**, créer `alazia@gmail.com` et `moussa@gmail.com` avec les mots de passe choisis par le propriétaire.
- L'interface admin est réservée à `alazia@gmail.com`; `moussa@gmail.com` ouvre l'interface vendeur. Les mots de passe ne sont pas stockés dans le code.

### 3. Activer Firestore
- Menu **Firestore Database → Créer une base**
- Dans l'onglet **Règles**, publier le contenu de `firestore.rules`.
- Les règles contrôlent l'accès avec les emails admin/vendeur définis dans ce fichier. Ne laissez pas Firestore en mode test.

### 4. Récupérer la config Web
- La configuration du projet fourni est déjà renseignée dans `firebase-config.js`.

### 5. Autoriser GitHub Pages dans Firebase
- Firebase Console → **Authentication → Settings → Authorized domains**
- Ajouter `github.io` ou le domaine exact de votre dépôt, par exemple `nom-utilisateur.github.io`
- Ne jamais placer les mots de passe dans le dépôt GitHub.

### 6. Héberger sur GitHub Pages
1. Pousser tous les fichiers à la racine du dépôt GitHub.
2. GitHub → **Settings → Pages**.
3. Source : **Deploy from a branch**.
4. Branch : `main`, dossier `/ (root)`.
5. Attendre l'URL `https://nom-utilisateur.github.io/nom-depot/`.

### 7. Lancer l'application
L'application fonctionne aussi sur téléphone, tablette et ordinateur. L'accès peut être ouvert depuis l'URL GitHub Pages ou un serveur local.

> ⚠️ Certains navigateurs bloquent les modules Firebase en `file://`. Si problème, lancer un petit serveur local :
```bash
# Python
python -m http.server 8000
# ou Node
npx serve
```

> Important : le masquage des pages dans l'interface ne protège pas les données Firebase. Le mode test est réservé au développement; configurez des règles Firestore adaptées avant toute mise en production.