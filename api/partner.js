// Partners: two people on the same server who choose to see each other's week. One makes a code
// (it lasts a day and works once), the other enters it, and both are linked; either can unlink at
// any time. While linked, each sees the other's weekly summary (week-core.js) and their foods and
// recipes (household.js). Body weight is shown only if its owner switches it on; photos,
// measurements and what was eaten never are. Kept in db.json: partners, partnerCodes, partnerShare.
import crypto from 'node:crypto';

export const CODE_TTL_MS = 24 * 3600 * 1000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I

export const partnerOf = (db, uid) => (db.partners && db.partners[uid]) || null;

/** Whether this person shares their weight trend with their partner (off unless switched on). */
export const sharesWeight = (db, uid) => !!(db.partnerShare && db.partnerShare[uid] && db.partnerShare[uid].weight);

function sweep(db, now) {
  if (!db.partnerCodes) return;
  for (const [c, v] of Object.entries(db.partnerCodes)) if (!v || v.exp <= now) delete db.partnerCodes[c];
  if (!Object.keys(db.partnerCodes).length) delete db.partnerCodes;
}

/** A new code for `uid` (any earlier code of theirs stops working). */
export function makeCode(db, uid, now = Date.now(), rand = crypto.randomBytes) {
  if (partnerOf(db, uid)) return { error: 'you already have a partner', code: 'linked' };
  sweep(db, now);
  db.partnerCodes = db.partnerCodes || {};
  for (const [c, v] of Object.entries(db.partnerCodes)) if (v.uid === uid) delete db.partnerCodes[c];
  let code;
  do {
    code = [...rand(8)].map(b => ALPHABET[b % ALPHABET.length]).join('');
  } while (db.partnerCodes[code]);
  db.partnerCodes[code] = { uid, exp: now + CODE_TTL_MS };
  return { ok: true, code, expiresAt: now + CODE_TTL_MS };
}

/** Enter someone's code: links both, uses the code up. */
export function useCode(db, uid, raw, exists = () => true, now = Date.now()) {
  sweep(db, now);
  const code = typeof raw === 'string' ? raw.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
  const hit = code && db.partnerCodes && db.partnerCodes[code];
  if (!hit) return { error: 'that code is not valid or has expired', code: 'code' };
  if (hit.uid === uid) return { error: 'that is your own code', code: 'own' };
  if (partnerOf(db, uid)) return { error: 'you already have a partner', code: 'linked' };
  if (partnerOf(db, hit.uid) || !exists(hit.uid)) return { error: 'that code is not valid or has expired', code: 'code' };
  delete db.partnerCodes[code];
  sweep(db, now);
  db.partners = db.partners || {};
  db.partners[uid] = hit.uid;
  db.partners[hit.uid] = uid;
  return { ok: true, partner: hit.uid };
}

/** Unlink (either side); both stop seeing each other at once. */
export function unlink(db, uid) {
  const p = partnerOf(db, uid);
  if (!p) return { error: 'no partner', code: 'none' };
  delete db.partners[uid];
  if (db.partners[p] === uid) delete db.partners[p];
  if (!Object.keys(db.partners).length) delete db.partners;
  return { ok: true, partner: p };
}

export function setShare(db, uid, { weight }) {
  if (typeof weight !== 'boolean') return { error: 'weight must be true or false', code: 'weight' };
  db.partnerShare = db.partnerShare || {};
  if (weight) db.partnerShare[uid] = { weight: true };
  else delete db.partnerShare[uid];
  if (!Object.keys(db.partnerShare).length) delete db.partnerShare;
  return { ok: true, weight };
}

/** A profile being deleted: its link, its codes and its sharing choice go. */
export function dropPartner(db, uid) {
  if (partnerOf(db, uid)) unlink(db, uid);
  if (db.partners) for (const [a, b] of Object.entries(db.partners)) if (b === uid) delete db.partners[a];
  if (db.partners && !Object.keys(db.partners).length) delete db.partners;
  if (db.partnerCodes) for (const [c, v] of Object.entries(db.partnerCodes)) if (v.uid === uid) delete db.partnerCodes[c];
  if (db.partnerCodes && !Object.keys(db.partnerCodes).length) delete db.partnerCodes;
  if (db.partnerShare) { delete db.partnerShare[uid]; if (!Object.keys(db.partnerShare).length) delete db.partnerShare; }
}

/**
 * What a partner sees of someone: the weekly summary, minus the weight unless shared.
 * `summary` is week-core.js weekSummary's answer.
 */
export function partnerCard(name, summary, shareWeight) {
  const { weight, ...rest } = summary;
  return { name, ...rest, weight: shareWeight ? weight : null, weightShared: !!shareWeight };
}
