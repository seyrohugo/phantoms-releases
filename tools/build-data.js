#!/usr/bin/env node
// Construit la base d'objets du générateur de stuff à partir de DofusDB.
// Usage : node tools/build-data.js [--out stuff-data.json.gz] [--probe]
//   --probe : affiche un exemple de chaque type de donnée (pour vérifier le format de l'API)
// Données : DofusDB (https://dofusdb.fr), extraites du jeu Dofus d'Ankama. Usage non commercial, avec crédit.
'use strict';
const fs = require('fs');
const zlib = require('zlib');

const API = 'https://api.dofusdb.fr';
const args = process.argv.slice(2);
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'stuff-data.json.gz';
const PROBE = args.includes('--probe');
const fr = (t) => (t && typeof t === 'object' ? (t.fr || t.en || '') : (t || ''));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path, attempt = 0) {
  try {
    const res = await fetch(API + path, { headers: { 'User-Agent': 'PhantomStuffBuilder/1.0 (hebdomadaire, non commercial)', Accept: 'application/json' } });
    if (res.status === 429 || res.status >= 500) throw new Error('HTTP ' + res.status);
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path);
    return await res.json();
  } catch (e) {
    if (attempt < 4) { await sleep(1500 * (attempt + 1)); return get(path, attempt + 1); }
    throw e;
  }
}

// Récupère toutes les pages d'une collection (DofusDB : $limit max 50)
async function all(path, query = '') {
  const out = [];
  for (let skip = 0; ; skip += 50) {
    const r = await get(path + '?$limit=50&$skip=' + skip + (query ? '&' + query : ''));
    const data = r.data || [];
    out.push(...data);
    if (!data.length || out.length >= (r.total || 0)) break;
    await sleep(120); // poli avec le serveur
  }
  return out;
}

// ---------- correspondances (vérifiées sur l'API DofusDB le 04/12/2026) ----------
// Type d'objet DofusDB (id) -> emplacement du générateur. Les objets « d'apparat » (246+) sont exclus.
const TYPE_SLOT = {
  16: 'hat', 17: 'cape', 1: 'amulet', 9: 'ring', 10: 'belt', 11: 'boots', 82: 'shield',
  18: 'pet', 121: 'pet', 331: 'pet', 332: 'pet', 333: 'pet',
  23: 'dofus', 151: 'dofus', 217: 'dofus',
  2: 'weapon', 3: 'weapon', 4: 'weapon', 5: 'weapon', 6: 'weapon', 7: 'weapon', 8: 'weapon',
  19: 'weapon', 21: 'weapon', 22: 'weapon', 114: 'weapon', 271: 'weapon'
};
function slotOfType(id) { return TYPE_SLOT[id] || null; }

// effectId DofusDB -> [clé du moteur, signe]. Les malus sont des effets distincts ; leurs valeurs arrivent parfois négatives, parfois positives.
const EFFECT = {};
const pair = (plus, minus, key) => { EFFECT[plus] = [key, 1]; if (minus) EFFECT[minus] = [key, -1]; };
pair(111, 168, 'pa'); pair(128, 169, 'pm'); pair(117, 116, 'po');
pair(125, 153, 'vitalite'); pair(124, 156, 'sagesse'); pair(118, 157, 'force'); pair(126, 155, 'intelligence');
pair(123, 152, 'chance'); pair(119, 154, 'agilite'); pair(138, 186, 'puissance'); pair(112, 145, 'dommages');
pair(115, 171, 'critique'); pair(178, 179, 'soins'); pair(182, null, 'invocations');
pair(174, 175, 'initiative'); pair(176, 177, 'prospection'); pair(752, 754, 'fuite'); pair(753, 755, 'tacle');
pair(422, 423, 'dmgTerre'); pair(424, 425, 'dmgFeu'); pair(426, 427, 'dmgEau'); pair(428, 429, 'dmgAir'); pair(430, 431, 'dmgNeutre');
pair(418, 419, 'dmgCrit'); pair(414, 415, 'dmgPoussee');
pair(210, 215, 'resTerre'); pair(211, 216, 'resEau'); pair(212, 217, 'resAir'); pair(213, 218, 'resFeu'); pair(214, 219, 'resNeutre');
pair(240, 245, 'resFixTerre'); pair(241, 246, 'resFixEau'); pair(242, 247, 'resFixAir'); pair(243, 248, 'resFixFeu'); pair(244, 249, 'resFixNeutre');
pair(420, 421, 'resCrit'); pair(416, 417, 'resPoussee');
pair(410, 411, 'retraitPa'); pair(412, 413, 'retraitPm'); pair(160, 162, 'esquivePa'); pair(161, 163, 'esquivePm');
pair(2800, 2801, 'dmgMelee'); pair(2804, 2805, 'dmgDistance'); pair(2808, 2809, 'dmgArmes'); pair(2812, 2813, 'dmgSorts');
pair(2803, 2802, 'resMelee'); pair(2807, 2806, 'resDistance');

// Conditions DofusDB : « CA>299&CI>249 », « CP<12|CM<6 ». Majuscules = caractéristique totale.
// « pk » = bonus de panoplie actifs. Les autres minuscules (base) et codes (quête, alignement…) sont ignorés.
const COND = { CP: 'pa', CM: 'pm', CV: 'vitalite', CS: 'force', CI: 'intelligence', CC: 'chance', CA: 'agilite', CW: 'sagesse' };
function parseOne(part) {
  const m = /^\(?\s*([A-Za-z]{2})\s*([<>=!]{1,2})\s*(-?\d+)\s*\)?$/.exec(part.trim());
  if (!m) return null;
  // « pk » : nombre de bonus de panoplie actifs (trophées de 3e génération : pk<2)
  if (m[1] === 'pk' || m[1] === 'Pk') return { stat: 'setBonus', op: m[2], value: Number(m[3]) };
  if (!COND[m[1]]) return null;
  return { stat: COND[m[1]], op: m[2], value: Number(m[3]) };
}
function parseConds(str) {
  const out = [];
  if (!str || typeof str !== 'string') return out;
  for (const andPart of str.split('&')) {
    const alts = andPart.split('|');
    if (alts.length === 1) { const c = parseOne(andPart); if (c) out.push(c); continue; }
    const parsed = alts.map(parseOne);
    if (parsed.every(Boolean)) out.push({ any: parsed }); // une branche inconnue : on ne bloque pas
  }
  return out;
}

// Objet réellement obtenable par un joueur ?
//  - jamais : objets MJ, objets réservés à un personnage (PN) ou à un compte d'administration (PX)
//  - équipement « classique » sans aucune source connue (craft, drop, quête, succès, chasse) : objets d'événements passés, d'entraînement…
//  - Dofus, trophées, Prysmaradites, familiers et montures sont gardés : leurs quêtes / élevages ne sont pas toujours reliés dans DofusDB
const ALWAYS_KEEP = new Set([23, 151, 217, 18, 121, 331, 332, 333]);
// objets classiques du « low cost » gardés même si DofusDB ne relie pas leur source
const KEEP_NAMES = new Set(['Gelano', 'Bouclier du Bûcheron']);
function obtainable(it, typeId) {
  const name = fr(it.name);
  if (/\(MJ\)/.test(name)) return false;
  if (/(^|[&|(])\s*P[NX]\s*[=~!]/.test(it.criterions || '')) return false;
  if (ALWAYS_KEEP.has(typeId) || KEEP_NAMES.has(name)) return true;
  const has = (a) => Array.isArray(a) && a.length > 0;
  return !!(it.hasRecipe || has(it.recipeIds) || has(it.dropMonsterIds) || has(it.dropTemporisMonsterIds) || has(it.questsThatReward) ||
    has(it.achievementsThatReward) || has(it.dropSubAreaIds) || it.legendaryTreasureHuntThatReward);
}

function effectStats(effects) {
  const stats = {};
  for (const e of effects || []) {
    const map = EFFECT[e.effectId];
    if (!map) continue;
    const a = Math.abs(Number(e.from) || 0), b = Math.abs(Number(e.to) || 0);
    const v = Math.max(a, b) * map[1]; // jet maximum ; malus en négatif
    if (!v) continue;
    stats[map[0]] = (stats[map[0]] || 0) + v;
  }
  return stats;
}

async function main() {
  console.log('Types d\'objets…');
  const types = await all('/item-types');
  const typeSlot = {};
  for (const t of types) { const s = slotOfType(t.id); if (s) typeSlot[t.id] = s; }
  const wanted = Object.keys(typeSlot).map(Number);
  console.log(' ', wanted.length, 'types d\'équipement');

  if (PROBE) {
    const it = await get('/items?typeId=' + wanted[0] + '&$limit=1');
    const set = await get('/item-sets?$limit=1');
    const rec = await get('/recipes?$limit=1');
    console.log(JSON.stringify({ type: types[0], item: it.data && it.data[0], set: set.data && set.data[0], recipe: rec.data && rec.data[0] }, null, 1).slice(0, 6000));
    return;
  }

  console.log('Objets…');
  const items = [];
  for (const tid of wanted) {
    const list = await all('/items', 'typeId=' + tid);
    for (const it of list) {
      if (!obtainable(it, tid)) continue;
      items.push({
        id: it.id, name: fr(it.name), level: it.level || 1, type: typeSlot[tid],
        typeName: fr((types.find((t) => t.id === tid) || {}).name),
        set: it.itemSetId && it.itemSetId > 0 ? it.itemSetId : null,
        stats: effectStats(it.effects),
        twoHanded: !!it.twoHanded,
        prysma: tid === 217 || undefined, // Prysmaradite : 1 seule, emplacement Dofus le plus à gauche
        conds: parseConds(it.criterions),
        iconId: it.iconId || null
      });
    }
    process.stdout.write('.');
  }
  console.log('\n ', items.length, 'objets');

  console.log('Panoplies…');
  const setsRaw = await all('/item-sets');
  const sets = {};
  for (const s of setsRaw) {
    const bonuses = {};
    // DofusDB : effects[i] = bonus pour i+1 objets portés (vérifié : Ventouse, 3 objets, index 1 et 2)
    (s.effects || []).forEach((list, i) => { if (Array.isArray(list) && list.length) bonuses[i + 1] = effectStats(list); });
    sets[s.id] = { name: fr(s.name), bonuses };
  }

  console.log('Recettes…');
  const ids = new Set(items.map((i) => i.id));
  const recipes = await all('/recipes');
  const resources = {};
  const byItem = new Map(items.map((i) => [i.id, i]));
  for (const r of recipes) {
    if (!ids.has(r.resultId)) continue;
    const it = byItem.get(r.resultId);
    it.recipe = (r.ingredientIds || []).map((id, k) => ({ id, qty: (r.quantities || [])[k] || 1 }));
    if (r.jobId) it.job = { id: r.jobId, level: r.resultLevel || it.level };
    for (const ing of it.recipe) resources[ing.id] = null;
  }

  console.log('Ressources et métiers…');
  const resIds = Object.keys(resources).map(Number);
  for (let i = 0; i < resIds.length; i += 40) {
    const q = resIds.slice(i, i + 40).map((x) => 'id[$in][]=' + x).join('&');
    const r = await get('/items?' + q + '&$limit=50&$select[]=id&$select[]=name&$select[]=level&$select[]=iconId');
    for (const x of r.data || []) resources[x.id] = { name: fr(x.name), level: x.level, iconId: x.iconId };
    await sleep(120);
  }
  const jobs = {};
  for (const j of await all('/jobs')) jobs[j.id] = fr(j.name);
  for (const it of items) if (it.job) it.job.name = jobs[it.job.id] || ('Métier ' + it.job.id);

  // Monstres qui lâchent ces ressources (pour « où les obtenir »)
  console.log('Monstres…');
  const drops = {};
  const monsters = await all('/monsters', '$select[]=id&$select[]=name&$select[]=drops&$select[]=grades&$select[]=subareas&$select[]=race&$select[]=isBoss&$select[]=isMiniBoss&$select[]=gfxId');
  const mons = {};
  for (const m of monsters) {
    for (const d of m.drops || []) {
      const rid = d.objectId || d.itemId;
      if (!(rid in resources)) continue;
      (drops[rid] = drops[rid] || []).push(m.id);
      mons[m.id] = { name: fr(m.name), level: m.grades && m.grades[0] ? m.grades[0].level : null, subareas: (m.subareas || []).slice(0, 5) };
    }
  }

  // ----- Adversaires pour le test de dégâts : monstres, boss, archis, avis de recherche, Poutchs (pas d'invocations ni de PNJ) -----
  console.log('Familles de monstres…');
  const races = {};
  for (const r of await all('/monster-races', '$select[]=id&$select[]=name')) races[r.id] = fr(r.name);
  const EXCLUDE_RACE = /Invocation|Gardes des cités|Prismes|quête d'alignement|événementiels|Grand Jeu|Lancer de dagues|Gladiatrool|Mémoire de blop|Course de larves|Paf le tofu|Mailloche|Maison Fantôme|Japan Expo/i;
  const EL = ['Neutral', 'Earth', 'Fire', 'Water', 'Air']; // ordre : neutre, terre, feu, eau, air
  const foes = [];
  for (const m of monsters) {
    const race = races[m.race] || '';
    if (EXCLUDE_RACE.test(race)) continue;
    const grades = (m.grades || []).map((g) => [g.level || 1, g.lifePoints || 0, EL.map((e) => g['reduction' + e] || 0), EL.map((e) => g['reduction' + e + 'Flat'] || 0)]);
    if (!grades.length) continue;
    foes.push({ id: m.id, name: fr(m.name), race, boss: m.isBoss ? 1 : m.isMiniBoss ? 2 : 0, gfx: m.gfxId || null, grades });
  }
  console.log(' ', foes.length, 'adversaires');

  // ----- Sorts de chaque classe (dégâts par élément, normal et critique) -----
  console.log('Sorts…');
  const breeds = {};
  for (const b of await all('/breeds', '$select[]=id&$select[]=shortName')) breeds[b.id] = fr(b.shortName);
  const DMG = { 96: [3, 0], 97: [1, 0], 98: [4, 0], 99: [2, 0], 100: [0, 0], 91: [3, 1], 92: [1, 1], 93: [4, 1], 94: [2, 1], 95: [0, 1] }; // effet -> [élément, vol de vie]
  // cibles d'une ligne : on écarte celles qui ne touchent que les invocations (J/j) ou que le lanceur (C/c)
  const onEnemy = (e) => { const m = String(e.targetMask || 'A').split(',').map((x) => x.trim()[0]).filter(Boolean); return !m.length || m.some((x) => !'JjCc'.includes(x)); };
  const line = (e) => [DMG[e.effectId][0], e.diceNum || 0, e.diceSide || e.diceNum || 0, DMG[e.effectId][1]];
  // immédiats : sans retardement ni durée ; les autres (retardement, poison) sont gardés à part
  const dmgOf = (list) => (list || []).filter((e) => DMG[e.effectId] && onEnemy(e) && !(e.delay > 0) && !(e.duration > 0)).map(line);
  const laterOf = (list) => (list || []).filter((e) => DMG[e.effectId] && onEnemy(e) && (e.delay > 0 || e.duration > 0)).map(line);
  const spells = {};
  for (const bid of Object.keys(breeds)) {
    const variants = await all('/spell-variants', 'breedId=' + bid);
    const list = [];
    // un sort et sa variante forment une paire : on ne peut en équiper qu'un des deux
    for (const v of variants) for (const sp of v.spells || []) { sp._pair = v.id; list.push(sp); }
    const levelIds = list.flatMap((sp) => sp.spellLevels || []);
    const levels = {};
    for (let i = 0; i < levelIds.length; i += 40) {
      const r = await get('/spell-levels?' + levelIds.slice(i, i + 40).map((x) => 'id[$in][]=' + x).join('&') + '&$limit=50');
      for (const L of r.data || []) levels[L.id] = L;
      await sleep(120);
    }
    spells[breeds[bid]] = list.map((sp) => ({
      id: sp.id, name: fr(sp.name), icon: sp.iconId || null, pair: sp._pair,
      levels: (sp.spellLevels || []).map((id) => levels[id]).filter(Boolean).map((L) => ({
        min: L.minPlayerLevel || 1, ap: L.apCost, r: [L.minRange, L.range], cc: L.criticalHitProbability || 0, turn: L.maxCastPerTurn || 0,
        dmg: dmgOf(L.effects), crit: dmgOf(L.criticalEffect), later: laterOf(L.effects)
      }))
    })).filter((sp) => sp.levels.some((l) => l.dmg.length));
    process.stdout.write('.');
  }
  console.log('');

  const out = {
    meta: { version: 2, generatedAt: new Date().toISOString(), source: 'DofusDB (dofusdb.fr) — données du jeu Dofus © Ankama' },
    items, sets, resources, drops, monsters: mons, foes, spells
  };
  const json = JSON.stringify(out);
  fs.writeFileSync(OUT, zlib.gzipSync(json, { level: 9 }));
  console.log('Écrit', OUT, Math.round(fs.statSync(OUT).size / 1024), 'Ko (', items.length, 'objets,', Object.keys(sets).length, 'panoplies,', resIds.length, 'ressources )');
}

if (require.main === module) main().catch((e) => { console.error('ÉCHEC :', e.message); process.exit(1); });
module.exports = { slotOfType, parseConds, effectStats, obtainable, EFFECT, TYPE_SLOT };
