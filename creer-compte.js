// Créer un compte      : node creer-compte.js "Marie Eve" "MotProvisoire2027"
// Réinitialiser le mdp : node creer-compte.js "Marie Eve" "NouveauProvisoire" --reinitialiser
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { MongoClient } = require('mongodb');
const cle = require('./cle');
const { trouver, preparer } = require('./comptes');

(async () => {
  const [nom, mdp, option] = process.argv.slice(2);
  if (!nom || !mdp || mdp.length < 8 || Buffer.byteLength(mdp) > 72) {
    console.log('Usage : node creer-compte.js "Nom" "motdepasse (8 à 72 caractères)" [--reinitialiser]');
    process.exit(1);
  }
  const client = await new MongoClient(process.env.MONGODB_URI).connect();
  try {
    const users = client.db('chazon').collection('utilisateurs');
    await preparer(users);
    const motDePasse = await bcrypt.hash(mdp, 12);
    if (option === '--reinitialiser') {
      const u = await trouver(users, nom);
      if (u) await users.updateOne({ _id: u._id }, { $set: { motDePasse, cle: cle(u.nom) }, $unset: { motDePasseProvisoire: '' }, $inc: { version: 1 } });
      console.log(u ? 'Mot de passe réinitialisé.' : 'Aucun compte à ce nom.');
    } else if (await trouver(users, nom)) {
      console.log('Ce nom existe déjà.');
    } else {
      await users.insertOne({ nom: nom.trim(), cle: cle(nom), motDePasse, version: 0, donnees: {}, creeLe: new Date() });
      console.log(`Compte créé pour ${nom.trim()}.`);
    }
  } catch (e) {
    console.log(e.code === 11000 ? 'Ce nom existe déjà.' : e.message);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
})();
