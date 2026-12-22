// « Marie Eve », « marie eve » et « MARIE  EVE » désignent le même compte
module.exports = nom => nom.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
