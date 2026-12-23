const assert = require('node:assert/strict');
const test = require('node:test');
const { preparer } = require('../comptes');

const mongoError = code => Object.assign(new Error('Mongo error'), { code });

test('preparer reuses a hidden unique sparse email index', async () => {
  const indexes = [
    { name: '_id_', key: { _id: 1 }, unique: true },
    { name: 'email_1', key: { email: 1 }, unique: true, sparse: true, hidden: true }
  ];
  const creations = [];
  const users = {
    dropIndex: async () => { throw mongoError(27); },
    listIndexes: () => ({ toArray: async () => indexes }),
    createIndex: async (key, options) => {
      creations.push({ key, options });
      indexes.push({ name: options.name, key, unique: options.unique, sparse: options.sparse });
    }
  };

  await preparer(users);

  assert.deepEqual(creations.map(index => index.options.name), ['cle_unique']);
  assert.equal(indexes.find(index => index.name === 'email_1').hidden, true);
});

test('preparer creates indexes when the users collection is new', async () => {
  const indexes = [];
  const users = {
    dropIndex: async () => { throw mongoError(26); },
    listIndexes: () => ({
      toArray: async () => {
        if (!indexes.length) throw mongoError(26);
        return indexes;
      }
    }),
    createIndex: async (key, options) => {
      indexes.push({ name: options.name, key, unique: options.unique, sparse: options.sparse });
      return options.name;
    }
  };

  await preparer(users);

  assert.deepEqual(indexes.map(index => index.name), ['cle_unique', 'email_1']);
});
