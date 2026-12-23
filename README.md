# CHÂZÔN avec comptes MongoDB

## Installation
1. Installer Node.js 20 ou plus récent.
2. Créer une base sur MongoDB Atlas, puis copier l'adresse de connexion.
3. Copier `.env.example` en `.env` et remplir `MONGODB_URI` et `JWT_SECRET`.
   Pour générer un secret : `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
4. `npm install`
5. `npm start`, puis ouvrir http://localhost:3000 (ne plus ouvrir le HTML par double-clic).

## Créer un compte
    node creer-compte.js "Marie Eve"
Remettre le nom et le mot de passe à la personne. Elle peut le changer depuis le Sommaire.

## Mot de passe oublié
    node creer-compte.js "Marie Eve" --reinitialiser
Le script demande le mot de passe sans l'afficher dans le terminal.

## Créer un compte à la main dans Atlas
Base `chazon`, collection `utilisateurs`, puis « Insert Document » :

    { "nom": "Marie Eve", "motDePasseProvisoire": "MotProvisoire2027" }

À la première connexion, le serveur hache ce mot de passe et efface le texte en clair.
Jusque-là il reste lisible dans Atlas. Pour réinitialiser un compte, ajoutez-lui
le champ `motDePasseProvisoire`.

Chaque nom doit être unique (deux « Marie » : ajouter le nom de famille).

## Mise en ligne
Héberger le dossier sur un service Node.js (Render, Railway, VPS...), en HTTPS,
avec `NODE_ENV=production`, `MONGODB_URI` et `JWT_SECRET` dans les variables d'environnement.

## Vente automatique (Chariow + Brevo)
1. Chariow, Réglages > API Keys : créer une clé avec `sales.read` et `customers.pii.read`.
2. Chariow, Automatisation > Pulses : URL `https://votre-service.onrender.com/webhooks/chariow`,
   événement « Vente réussie », appliqué au produit CHÂZÔN. Copier son secret `whsec_...`.
3. Chariow : relever l'identifiant du produit (`prd_...`).
4. Brevo : valider l'adresse d'expéditeur et créer une clé API (v3).
5. Render, Environment : ajouter CHARIOW_API_KEY, CHARIOW_PULSE_SECRET, CHARIOW_PRODUCT_ID,
   BREVO_API_KEY, EMAIL_EXPEDITEUR et SITE_URL.

Test : le « Pulse de test » de Chariow doit afficher « vente introuvable » dans les Logs Render
(sa vente est fictive). Faire ensuite un vrai achat.

E-mail non parti : corriger la cause puis `node traiter-vente.js sal_xxxxx`.
Les remboursements ne sont pas gérés : supprimer le compte dans Atlas.
