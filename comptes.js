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
    if (e.code !== 26 && e.code !== 27 && e.codeName !== 'IndexNotFound' && e.codeName !== 'NamespaceNotFound') throw e;
  }
  await creerIndexUniqueSparse(users, 'cle', 'cle_unique');
  await creerIndexUniqueSparse(users, 'email', 'email_1');
}

async function creerIndexUniqueSparse(users, champ, nom) {
  let indexes;
  try {
    indexes = await users.listIndexes().toArray();
  } catch (e) {
    if (e.code !== 26 && e.codeName !== 'NamespaceNotFound') throw e;
    indexes = [];
  }
  const existant = indexes.find(index =>
    Object.keys(index.key || {}).length === 1 && index.key[champ] === 1);
  if (existant) {
    if (existant.unique === true && existant.sparse === true) return;
    throw new Error(`L’index « ${existant.name} » sur « ${champ} » doit être unique et sparse.`);
  }
  await users.createIndex({ [champ]: 1 }, { unique: true, sparse: true, name: nom });
}

module.exports = { trouver, preparer };
