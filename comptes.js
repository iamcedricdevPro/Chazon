const cle = require('./cle');

// Trouve un compte créé par le script (champ "cle") ou à la main dans Atlas (champ "nom" seul)
async function trouver(users, nom) {
  const k = cle(nom);
  const liste = await users.find({ cle: k }).toArray();
  const manuels = await users.find({ cle: { $exists: false } }).toArray();
  liste.push(...manuels.filter(u => typeof u.nom === 'string' && cle(u.nom) === k));
  if (liste.length > 1) console.warn(`Plusieurs comptes portent le nom « ${nom} » : supprimez le doublon.`);
  return liste.length === 1 ? liste[0] : null;
}

// Index unique qui tolère les documents saisis à la main, sans "cle"
async function preparer(users) {
  try {
    await users.dropIndex('cle_1');
  } catch (e) {
    if (e.code !== 27 && e.codeName !== 'IndexNotFound') throw e;
  }
  await users.createIndex({ cle: 1 }, { unique: true, sparse: true, name: 'cle_unique' });
  await users.createIndex({ email: 1 }, { unique: true, sparse: true });
}

module.exports = { trouver, preparer };
