const assert = require('node:assert/strict');
const test = require('node:test');
const creerApp = require('../server');

test('oversized planner data returns a useful 413 response', async () => {
  const server = creerApp({}, 's'.repeat(32), {}).listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const body = JSON.stringify({ donnees: { texte: 'x'.repeat(10 * 1024 * 1024) } });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/donnees`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body
    });
    const contenu = await response.json();
    assert.equal(response.status, 413);
    assert.match(contenu.erreur, /Données trop volumineuses/);
  } finally {
    await new Promise((resolve, reject) => server.close(erreur => erreur ? reject(erreur) : resolve()));
  }
});
