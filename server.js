require('dotenv').config();
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { MongoClient, ObjectId } = require('mongodb');
const cle = require('./cle');
const { trouver, preparer } = require('./comptes');
const { recevoirPulse } = require('./achats');

function creerApp(users, secret, ventesTraitees) {
  const app = express();
  const prod = process.env.NODE_ENV === 'production';
  if (prod) app.set('trust proxy', 1);
  // Avant express.json : la signature porte sur le corps brut
  app.post('/webhooks/chariow', express.raw({ type: '*/*', limit: '200kb' }), recevoirPulse(users, ventesTraitees));
  app.use(express.json({ limit: '10mb' }), cookieParser());
  app.use(express.static(path.join(__dirname, 'public')));

  const options = { httpOnly: true, sameSite: 'strict', secure: prod };
  const ouvrirSession = (res, u) => res.cookie('session',
    jwt.sign({ id: String(u._id), v: u.version || 0 }, secret, { expiresIn: '7d' }),
    { ...options, maxAge: 7 * 864e5 });

  const route = fn => (req, res, next) => fn(req, res, next).catch(next);

  const connecte = route(async (req, res, next) => {
    let jeton;
    try { jeton = jwt.verify(req.cookies.session, secret); }
    catch { return res.status(401).json({ erreur: 'Connecte-toi.' }); }
    const u = await users.findOne({ _id: new ObjectId(jeton.id) });
    // Un changement de mot de passe invalide les anciennes sessions
    if (!u || (u.version || 0) !== jeton.v) return res.status(401).json({ erreur: 'Session expirée.' });
    req.u = u;
    next();
  });

  const limite = rateLimit({ windowMs: 15 * 60e3, limit: 10, skipSuccessfulRequests: true,
    message: { erreur: 'Trop d’essais. Réessaie dans 15 minutes.' } });

  app.post('/api/connexion', limite, route(async (req, res) => {
    const { nom, motDePasse } = req.body || {};
    if (typeof nom !== 'string' || typeof motDePasse !== 'string')
      return res.status(400).json({ erreur: 'Nom et mot de passe requis.' });
    const refus = () => res.status(401).json({ erreur: 'Nom ou mot de passe incorrect.' });
    const u = await trouver(users, nom);
    if (!u) return refus();
    const provisoire = u.motDePasseProvisoire;
    if (provisoire !== undefined) {
      // Compte saisi à la main : on hache le mot de passe et on efface le texte en clair
      if (typeof provisoire !== 'string' || !provisoire || motDePasse !== provisoire) return refus();
      u.version = (u.version || 0) + 1;
      await users.updateOne({ _id: u._id }, {
        $set: { cle: cle(u.nom), motDePasse: await bcrypt.hash(provisoire, 12), version: u.version },
        $unset: { motDePasseProvisoire: '' }
      });
    } else if (!u.motDePasse || !(await bcrypt.compare(motDePasse, u.motDePasse))) return refus();
    ouvrirSession(res, u);
    res.json({ nom: u.nom, donnees: u.donnees || {} });
  }));

  app.get('/api/moi', connecte, (req, res) => res.json({ nom: req.u.nom, donnees: req.u.donnees || {} }));

  app.put('/api/donnees', connecte, route(async (req, res) => {
    const d = req.body && req.body.donnees;
    // "nom" évite d'écrire les données d'un compte dans un autre (deux onglets)
    if (!d || typeof d !== 'object' || Array.isArray(d)) return res.status(400).json({ erreur: 'Données invalides.' });
    if (req.body.nom !== req.u.nom) return res.status(401).json({ erreur: 'Compte différent.' });
    await users.updateOne({ _id: req.u._id }, { $set: { donnees: d, majLe: new Date() } });
    res.json({ ok: true });
  }));

  app.post('/api/mot-de-passe', connecte, limite, route(async (req, res) => {
    const { ancien, nouveau } = req.body || {};
    if (typeof ancien !== 'string' || !(await bcrypt.compare(ancien, req.u.motDePasse)))
      return res.status(400).json({ erreur: 'Mot de passe actuel incorrect.' });
    if (typeof nouveau !== 'string' || nouveau.length < 8 || Buffer.byteLength(nouveau) > 72)
      return res.status(400).json({ erreur: 'Le nouveau mot de passe doit contenir 8 à 72 caractères.' });
    const version = (req.u.version || 0) + 1;
    await users.updateOne({ _id: req.u._id }, { $set: { motDePasse: await bcrypt.hash(nouveau, 12), version }, $unset: { motDePasseProvisoire: '' } });
    ouvrirSession(res, { _id: req.u._id, version });
    res.json({ ok: true });
  }));

  app.post('/api/deconnexion', (req, res) => res.clearCookie('session', options).json({ ok: true }));

  app.use((err, req, res, next) => {
    console.error(err.message);
    const status = err.status || 500;
    const erreur = status === 413
      ? 'Données trop volumineuses. Supprime une image ou exporte une sauvegarde avant de réessayer.'
      : 'Erreur du serveur.';
    res.status(status).json({ erreur });
  });
  return app;
}

async function demarrer() {
  const { MONGODB_URI, JWT_SECRET, PORT = 3000 } = process.env;
  if (!MONGODB_URI || !JWT_SECRET || JWT_SECRET.length < 32)
    throw new Error('Remplis MONGODB_URI et JWT_SECRET (32 caractères minimum) dans le fichier .env');
  const client = await new MongoClient(MONGODB_URI).connect();
  const db = client.db('chazon');
  const users = db.collection('utilisateurs');
  const ventesTraitees = db.collection('traitementsVentes');
  await preparer(users);
  creerApp(users, JWT_SECRET, ventesTraitees).listen(PORT, () => console.log(`CHÂZÔN : http://localhost:${PORT}`));
}

module.exports = creerApp;
if (require.main === module) demarrer().catch(e => { console.error(e.message); process.exit(1); });
