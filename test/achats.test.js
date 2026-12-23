const assert = require('node:assert/strict');
const test = require('node:test');
const { traiterVente } = require('../achats');

test('a concurrent duplicate sale sends only one email', async () => {
  const variables = {
    CHARIOW_API_KEY: 'test',
    CHARIOW_PRODUCT_ID: 'prd_test',
    BREVO_API_KEY: 'test',
    EMAIL_EXPEDITEUR: 'test@example.com',
    SITE_URL: 'https://example.com'
  };
  const anciennes = Object.fromEntries(Object.keys(variables).map(k => [k, process.env[k]]));
  Object.assign(process.env, variables);
  const anciensFetch = global.fetch;
  let emails = 0;
  global.fetch = async url => {
    if (String(url).startsWith('https://api.chariow.com/')) {
      await new Promise(resolve => setTimeout(resolve, 20));
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: {
          status: 'completed',
          product: { id: 'prd_test' },
          customer: { email: 'buyer@example.com', name: 'Buyer' }
        } })
      };
    }
    emails++;
    return { ok: true, status: 201 };
  };

  const utilisateurs = {
    utilisateur: null,
    findOne: async () => utilisateurs.utilisateur,
    find: () => ({ toArray: async () => [] }),
    insertOne: async document => { utilisateurs.utilisateur = { ...document, _id: 'user-id' }; },
    updateOne: async (filtre, update) => {
      if (update.$set) Object.assign(utilisateurs.utilisateur, update.$set);
      if (update.$addToSet) {
        for (const [cle, valeur] of Object.entries(update.$addToSet)) {
          const valeurs = utilisateurs.utilisateur[cle] || [];
          if (!valeurs.includes(valeur)) valeurs.push(valeur);
          utilisateurs.utilisateur[cle] = valeurs;
        }
      }
      return { matchedCount: 1 };
    }
  };
  const traitements = {
    document: null,
    findOneAndUpdate: async (filtre, update) => {
      if (!traitements.document) {
        traitements.document = { _id: filtre._id, ...update.$set };
        return { ...traitements.document };
      }
      if (!traitements.document.terminee && traitements.document.verrouJusqua <= new Date()) {
        Object.assign(traitements.document, update.$set);
        return { ...traitements.document };
      }
      const erreur = new Error('Duplicate key');
      erreur.code = 11000;
      throw erreur;
    },
    findOne: async () => traitements.document,
    updateOne: async (filtre, update) => {
      if (traitements.document.proprietaire !== filtre.proprietaire) return { matchedCount: 0 };
      if (update.$set) Object.assign(traitements.document, update.$set);
      if (update.$unset) {
        for (const cle of Object.keys(update.$unset)) delete traitements.document[cle];
      }
      return { matchedCount: 1 };
    }
  };

  try {
    const resultats = await Promise.all([
      traiterVente(utilisateurs, 'sal_test', traitements),
      traiterVente(utilisateurs, 'sal_test', traitements)
    ]);
    assert.equal(emails, 1);
    assert.equal(resultats.filter(resultat => resultat === 'traitement en cours').length, 1);
    assert.equal(await traiterVente(utilisateurs, 'sal_test', traitements), 'déjà traitée');
    assert.equal(emails, 1);
  } finally {
    global.fetch = anciensFetch;
    for (const [cle, valeur] of Object.entries(anciennes)) {
      if (valeur === undefined) delete process.env[cle];
      else process.env[cle] = valeur;
    }
  }
});
