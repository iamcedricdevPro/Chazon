// Créer un compte      : node creer-compte.js "Marie Eve"
// Réinitialiser le mdp : node creer-compte.js "Marie Eve" --reinitialiser
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { MongoClient } = require('mongodb');
const { emitKeypressEvents } = require('readline');
const cle = require('./cle');
const { trouver, preparer } = require('./comptes');

function demanderMotDePasse() {
  const entree = process.stdin;
  if (!entree.isTTY || typeof entree.setRawMode !== 'function')
    return Promise.reject(new Error('Lance ce script depuis un terminal interactif.'));
  emitKeypressEvents(entree);
  const modeInitial = entree.isRaw;
  entree.setRawMode(true);
  entree.resume();
  process.stdout.write('Mot de passe (8 à 72 octets, saisie masquée) : ');
  return new Promise((resolve, reject) => {
    let valeur = '';
    const terminer = erreur => {
      entree.removeListener('keypress', touche);
      entree.setRawMode(modeInitial);
      if (!modeInitial) entree.pause();
      process.stdout.write('\n');
      if (erreur) reject(erreur);
      else resolve(valeur);
    };
    const touche = (caractere, touche) => {
      if (touche.ctrl && touche.name === 'c') return terminer(new Error('Saisie annulée.'));
      if (touche.name === 'return') return terminer();
      if (touche.name === 'backspace') {
        valeur = Array.from(valeur).slice(0, -1).join('');
        return;
      }
      if (caractere && !touche.ctrl && !touche.meta) valeur += caractere;
    };
    entree.on('keypress', touche);
  });
}

(async () => {
  const [nom, option] = process.argv.slice(2);
  if (!nom || (option && option !== '--reinitialiser')) {
    console.log('Usage : node creer-compte.js "Nom" [--reinitialiser]');
    process.exitCode = 1;
    return;
  }
  let mdp;
  try { mdp = await demanderMotDePasse(); }
  catch (e) {
    console.error(e.message);
    process.exitCode = 1;
    return;
  }
  if (mdp.length < 8 || Buffer.byteLength(mdp) > 72) {
    console.error('Le mot de passe doit contenir au moins 8 caractères et au plus 72 octets.');
    process.exitCode = 1;
    return;
  }
  let client;
  try {
    client = await new MongoClient(process.env.MONGODB_URI).connect();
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
    if (client) await client.close();
  }
})().catch(e => {
  console.error(e.message);
  process.exitCode = 1;
});
