// Vente Chariow -> vérification -> compte MongoDB -> e-mail Brevo
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const cle = require('./cle');
const { trouver } = require('./comptes');

const VARIABLES = ['CHARIOW_API_KEY', 'CHARIOW_PRODUCT_ID', 'BREVO_API_KEY', 'EMAIL_EXPEDITEUR', 'SITE_URL'];

function signatureValide(corps, recue, secret) {
  const attendue = Buffer.from('sha256=' + crypto.createHmac('sha256', secret).update(corps).digest('hex'));
  const a = Buffer.from(String(recue || ''));
  return a.length === attendue.length && crypto.timingSafeEqual(a, attendue);
}

// 8 caractères au hasard, sans les caractères qui se confondent (0/o, 1/l/i)
function motDePasseProvisoire() {
  const c = 'abcdefghjkmnpqrstuvwxyz23456789';
  const s = Array.from({ length: 8 }, () => c[crypto.randomInt(c.length)]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

async function lireVente(id) {
  const r = await fetch(`https://api.chariow.com/v1/sales/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${process.env.CHARIOW_API_KEY}` }, signal: AbortSignal.timeout(10000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Chariow a répondu ${r.status} : ${await r.text()}`);
  return (await r.json()).data;
}

const echapper = t => t.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function envoyerEmail(email, nom, mdp) {
  const site = process.env.SITE_URL;
  const lignes = mdp
    ? [`Bonjour ${nom},`, 'Merci pour ton achat ! Voici tes accès au planner CHÂZÔN.',
       `Nom : ${nom}`, `Mot de passe provisoire : ${mdp}`, `Lien : ${site}`,
       'Tu peux modifier ce mot de passe dans ton tableau de bord : « Sommaire », puis « Mon compte ».']
    : [`Bonjour ${nom},`, 'Merci pour ton achat ! Tu as déjà un compte CHÂZÔN.',
       `Nom : ${nom}`, `Lien : ${site}`, 'Ton mot de passe ne change pas. Si tu l’as oublié, réponds à cet e-mail.'];
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { name: 'CHÂZÔN', email: process.env.EMAIL_EXPEDITEUR },
      to: [{ email }],
      subject: mdp ? 'Tes accès à CHÂZÔN' : 'Ton achat CHÂZÔN',
      textContent: lignes.join('\n\n'),
      htmlContent: lignes.map(l => `<p>${echapper(l)}</p>`).join('')
    }),
    signal: AbortSignal.timeout(10000)
  });
  if (!r.ok) throw new Error(`Brevo a répondu ${r.status} : ${await r.text()}`);
}

async function creerCompte(users, nomAchat, email, vente) {
  const mdp = motDePasseProvisoire();
  const motDePasse = await bcrypt.hash(mdp, 12);
  for (let n = 1; n <= 50; n++) {
    const nom = n === 1 ? nomAchat : `${nomAchat} ${n}`;
    if (await trouver(users, nom)) continue;
    await users.insertOne({ nom, cle: cle(nom), email, motDePasse, version: 0, donnees: {},
      ventes: [vente], emailEnvoye: false, creeLe: new Date() });
    return { nom, mdp };
  }
  throw new Error(`Impossible de trouver un nom libre pour ${nomAchat}`);
}

async function executerVente(users, id) {
  // On ne se fie pas à la notification : la vente est relue chez Chariow
  const vente = await lireVente(id);
  if (!vente) return { resultat: 'vente introuvable', terminee: false };
  if (!['completed', 'settled'].includes(vente.status))
    return { resultat: `vente non payée (${vente.status})`, terminee: false };
  if (vente.product?.id !== process.env.CHARIOW_PRODUCT_ID)
    return { resultat: `autre produit (${vente.product?.id})`, terminee: false };

  const email = String(vente.customer?.email || '').trim().toLowerCase();
  if (!email) throw new Error('E-mail absent : donne à la clé API le droit customers.pii.read');
  const acheteur = vente.buyer?.first_name ? vente.buyer : vente.customer;
  const nomAchat = (`${acheteur.first_name || ''} ${acheteur.last_name || ''}`.trim() || vente.customer.name || email)
    .replace(/\s+/g, ' ').slice(0, 80);

  const u = await users.findOne({ email });
  if (!u) {
    const { nom, mdp } = await creerCompte(users, nomAchat, email, id);
    await envoyerEmail(email, nom, mdp);
    await users.updateOne({ email }, { $set: { emailEnvoye: true } });
    return { resultat: `compte créé pour ${nom}`, terminee: true };
  }
  if (u.emailEnvoye === false) {
    // L'envoi précédent a échoué : nouveau mot de passe et nouvel envoi
    const mdp = motDePasseProvisoire();
    await users.updateOne({ email }, { $set: { motDePasse: await bcrypt.hash(mdp, 12) } });
    await envoyerEmail(email, u.nom, mdp);
    await users.updateOne({ email }, { $set: { emailEnvoye: true }, $addToSet: { ventes: id } });
    return { resultat: 'e-mail renvoyé', terminee: true };
  }
  if ((u.ventes || []).includes(id)) return { resultat: 'déjà traitée', terminee: true };
  await envoyerEmail(email, u.nom);
  await users.updateOne({ email }, { $addToSet: { ventes: id } });
  return { resultat: 'compte existant, rappel envoyé', terminee: true };
}

async function reserverVente(ventesTraitees, id) {
  const proprietaire = crypto.randomUUID();
  const maintenant = new Date();
  try {
    const reservation = await ventesTraitees.findOneAndUpdate(
      { _id: id, terminee: { $ne: true },
        $or: [{ verrouJusqua: { $exists: false } }, { verrouJusqua: { $lte: maintenant } }] },
      { $set: { proprietaire, verrouJusqua: new Date(maintenant.getTime() + 5 * 60e3) } },
      { upsert: true, returnDocument: 'after' }
    );
    if (reservation && reservation.proprietaire === proprietaire) return { proprietaire };
  } catch (e) {
    if (e.code !== 11000) throw e;
  }
  const existante = await ventesTraitees.findOne({ _id: id });
  return { resultat: existante?.terminee ? 'déjà traitée' : 'traitement en cours' };
}

async function traiterVente(users, id, ventesTraitees) {
  if (typeof id !== 'string' || !id.trim()) throw new Error('Identifiant de vente invalide.');
  if (!ventesTraitees) throw new Error('Collection de suivi des ventes non configurée.');
  const manquantes = VARIABLES.filter(v => !process.env[v]);
  if (manquantes.length) throw new Error(`Variables manquantes : ${manquantes.join(', ')}`);
  const reservation = await reserverVente(ventesTraitees, id);
  if (reservation.resultat) return reservation.resultat;

  let terminee = false;
  try {
    const resultat = await executerVente(users, id);
    terminee = resultat.terminee;
    return resultat.resultat;
  } finally {
    const filtre = { _id: id, proprietaire: reservation.proprietaire };
    if (terminee) {
      const maj = await ventesTraitees.updateOne(filtre, {
        $set: { terminee: true }, $unset: { proprietaire: '', verrouJusqua: '' }
      });
      if (maj.matchedCount !== 1) throw new Error(`Verrou perdu pour la vente ${id}`);
    } else {
      await ventesTraitees.updateOne(filtre, {
        $set: { verrouJusqua: new Date() }, $unset: { proprietaire: '' }
      });
    }
  }
}

// Route appelée par le Pulse Chariow
const recevoirPulse = (users, ventesTraitees) => async (req, res) => {
  const secret = process.env.CHARIOW_PULSE_SECRET;
  if (!secret) return res.status(503).send('Pulse non configuré');
  if (!Buffer.isBuffer(req.body) || !signatureValide(req.body, req.get('x-chariow-signature'), secret))
    return res.status(401).send('Signature invalide');
  let id;
  try {
    const p = JSON.parse(req.body.toString('utf8'));
    if (p.event !== 'successful.sale') return res.send('ignoré');
    id = p.sale?.id;
  } catch { return res.status(400).send('Corps invalide'); }
  if (typeof id !== 'string' || !id.trim()) return res.status(400).send('Vente absente');
  try {
    const resultat = await traiterVente(users, id, ventesTraitees);
    if (resultat === 'traitement en cours') return res.status(409).send(resultat);
    console.log(`Vente ${id} : ${resultat}`);
    res.send('ok');
  } catch (e) {
    console.error(`Vente ${id} : ${e.message}`);
    res.status(500).send('Échec'); // Chariow pourra réessayer
  }
};

module.exports = { recevoirPulse, traiterVente };
