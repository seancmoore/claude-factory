'use strict';
// The three factory buildings on the block, as the owner has set them up: a name and the Foreman who runs it (staff.js
// checks him). An object per building on purpose: a "saved factory" (a crew profile, a folder) can join it later.
// Stored in data/config.json under "factories": [{ name, foreman: { name, morph, hat } } x 3]. An empty name means the
// default, "Factory N".
// (The crew profiles the Hiring hall also calls factories are something else: crew.json "profiles", see crew.js.)

const BUILDINGS = 3; // public/block.js
const NAME_MAX = 24;
const defaultName = (i) => `Factory ${i + 1}`;
// Out: control characters, line separators, invisible spaces and marks that turn the text direction, half characters.
const JUNK = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const HALF = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

function cleanName(v, i) {
  if (typeof v !== 'string') return '';
  const plain = v.slice(0, 2000).replace(/[\t\r\n\u2028\u2029]/g, ' ').replace(JUNK, '').replace(HALF, '').replace(/\s+/g, ' ').trim();
  const name = [...plain].slice(0, NAME_MAX).join('').replace(/\u200d+$/, '').trim();
  return name.toLowerCase() === defaultName(i).toLowerCase() ? '' : name;
}

// Lenient: whatever is on disk (or nothing) becomes one record per building. Fields this version does not know are
// kept, so going back a version and forward again loses nothing.
function normalizeFactories(raw) {
  return Array.from({ length: BUILDINGS }, (_, i) => {
    const r = Array.isArray(raw) && raw[i] && typeof raw[i] === 'object' && !Array.isArray(raw[i]) ? raw[i] : {};
    return { ...r, name: cleanName(r.name, i) };
  });
}
// What a page may see: the fields this version knows.
const publicFactories = (list) => list.map(({ name, foreman }) => (foreman ? { name, foreman } : { name }));

module.exports = { BUILDINGS, NAME_MAX, defaultName, cleanName, normalizeFactories, publicFactories };
