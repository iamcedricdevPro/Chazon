// Relancer une vente dont l'e-mail n'est pas parti : node traiter-vente.js sal_xxxxx
require('dotenv').config();
const { MongoClient } = require('mongodb');
const { preparer } = require('./comptes');
const { traiterVente } = require('./achats');

(async () => {
  const id = process.argv[2];
  if (!id) return console.log('Usage : node traiter-vente.js sal_xxxxx');
  const client = await new MongoClient(process.env.MONGODB_URI).connect();
  try {
    const db = client.db('chazon');
    const users = db.collection('utilisateurs');
    const ventesTraitees = db.collection('traitementsVentes');
    await preparer(users);
    console.log(await traiterVente(users, id, ventesTraitees));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
})();
