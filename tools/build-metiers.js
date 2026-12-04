#!/usr/bin/env node
// Construit la base de l'optimiseur de métiers à partir de DofusDB.
// Usage : node tools/build-metiers.js [--out metiers-data.json.gz]
// Données : DofusDB (https://dofusdb.fr), extraites du jeu Dofus d'Ankama. Usage non commercial, avec crédit.
// Les recettes sont relues à chaque construction : si Ankama les modifie, la base suit toute seule.
'use strict';
const fs = require('fs');
const zlib = require('zlib');

const API = 'https://api.dofusdb.fr';
const args = process.argv.slice(2);
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'metiers-data.json.gz';
const fr = (t) => (t && typeof t === 'object' ? (t.fr || t.en || '') : (t || ''));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sample = (label, x) => console.log('[exemple ' + label + '] ' + JSON.stringify(x).slice(0, 1500));

async function get(path, attempt = 0) {
  try {
    const res = await fetch(API + path, { headers: { 'User-Agent': 'PhantomMetiersBuilder/1.0 (hebdomadaire, non commercial)', Accept: 'application/json' } });
    if (res.status === 429 || res.status >= 500) throw new Error('HTTP ' + res.status);
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path);
    return await res.json();
  } catch (e) {
    if (attempt < 4) { await sleep(1500 * (attempt + 1)); return get(path, attempt + 1); }
    throw e;
  }
}
async function all(path, query = '') {
  const out = [];
  for (let skip = 0; ; skip += 50) {
    const r = await get(path + '?$limit=50&$skip=' + skip + (query ? '&' + query : ''));
    const data = r.data || [];
    out.push(...data);
    if (!data.length || out.length >= (r.total || 0)) break;
    await sleep(110);
  }
  return out;
}
async function byIds(path, ids, select) {
  const out = [];
  for (let i = 0; i < ids.length; i += 40) {
    const q = ids.slice(i, i + 40).map((x) => 'id[$in][]=' + x).join('&');
    const r = await get(path + '?' + q + '&$limit=50' + (select ? '&' + select.map((s) => '$select[]=' + s).join('&') : ''));
    out.push(...(r.data || []));
    await sleep(110);
  }
  return out;
}
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);

(async () => {
  console.log('Métiers…');
  const jobsRaw = await all('/jobs');
  sample('job', jobsRaw[0]);
  const jobs = {};
  for (const j of jobsRaw) jobs[j.id] = { name: fr(j.name), icon: j.iconId || null };

  console.log('Types d\'objets…');
  const typesRaw = await all('/item-types');
  sample('item-type', typesRaw[0]);
  const types = {};
  for (const t of typesRaw) types[t.id] = { name: fr(t.name), xp: num(t.craftXpRatio, -1) };

  console.log('Recettes…');
  const recipesRaw = await all('/recipes');
  sample('recette', recipesRaw[0]);
  console.log(' ', recipesRaw.length, 'recettes');

  // objets résultats et ingrédients
  const ids = new Set();
  for (const r of recipesRaw) { ids.add(r.resultId); for (const i of r.ingredientIds || []) ids.add(i); }
  console.log('Objets (' + ids.size + ')…');
  const itemsRaw = await byIds('/items', [...ids], ['id', 'name', 'level', 'iconId', 'typeId', 'craftXpRatio', 'isSaleable', 'exchangeable', 'dropMonsterIds', 'recipeIds']);
  sample('objet', itemsRaw[0]);
  const items = new Map(itemsRaw.map((x) => [x.id, x]));

  console.log('Compétences de récolte…');
  const skillsRaw = await all('/skills');
  sample('compétence', skillsRaw.find((s) => s.gatheredRessourceItem > 0) || skillsRaw[0]);
  const harvest = {}; // ressource -> { job, lvl }
  for (const s of skillsRaw) {
    const rid = s.gatheredRessourceItem;
    if (!(rid > 0)) continue;
    const lvl = num(s.levelMin, 1);
    if (!harvest[rid] || lvl < harvest[rid].lvl) harvest[rid] = { job: s.parentJobId, lvl };
  }
  console.log(' ', Object.keys(harvest).length, 'ressources récoltables');

  console.log('Monstres…');
  const races = {};
  for (const r of await all('/monster-races', '$select[]=id&$select[]=name')) races[r.id] = fr(r.name);
  const monstersRaw = await all('/monsters', '$select[]=id&$select[]=name&$select[]=drops&$select[]=grades&$select[]=race&$select[]=isBoss&$select[]=isMiniBoss&$select[]=gfxId');
  sample('monstre (drops)', (monstersRaw.find((m) => (m.drops || []).length) || {}).drops);
  const mons = {};
  const drops = {}; // ressource -> [[monstre, taux %]]
  const want = new Set();
  for (const r of recipesRaw) for (const i of r.ingredientIds || []) want.add(i);
  for (const m of monstersRaw) {
    const race = races[m.race] || '';
    const kind = m.isBoss ? 1 : /archi-monstre/i.test(race) ? 3 : m.isMiniBoss ? 2 : 0;
    let used = false;
    for (const d of m.drops || []) {
      const rid = d.objectId || d.itemId;
      if (!want.has(rid)) continue;
      const rate = num(d.percentDropForGrade1, num(d.percentDropForGrade5, 0));
      (drops[rid] = drops[rid] || []).push([m.id, Math.round(rate * 1000) / 1000]);
      used = true;
    }
    if (used) mons[m.id] = { name: fr(m.name), lvl: m.grades && m.grades[0] ? num(m.grades[0].level, 1) : 1, kind, gfx: m.gfxId || null };
  }

  // ----- sortie compacte -----
  const recByResult = new Set(recipesRaw.map((r) => r.resultId));
  const recipes = [];
  for (const r of recipesRaw) {
    const it = items.get(r.resultId);
    if (!it || !jobs[r.jobId]) continue;
    const ratio = num(it.craftXpRatio, -1) >= 0 ? it.craftXpRatio : (types[it.typeId] ? types[it.typeId].xp : -1);
    recipes.push({
      id: r.resultId, name: fr(it.name), lvl: num(r.resultLevel, num(it.level, 1)), job: r.jobId, type: it.typeId, icon: it.iconId || null,
      xp: ratio >= 0 ? ratio : 100,
      ing: (r.ingredientIds || []).map((id, k) => [id, (r.quantities || [])[k] || 1])
    });
  }
  const res = {};
  for (const id of want) {
    const it = items.get(id);
    if (!it) continue;
    const d = (drops[id] || []).sort((a, b) => b[1] - a[1]).slice(0, 8);
    res[id] = {
      name: fr(it.name), lvl: num(it.level, 1), icon: it.iconId || null, type: it.typeId,
      h: harvest[id] || null, c: recByResult.has(id) ? 1 : 0, d,
      x: it.exchangeable === false ? 1 : 0
    };
  }
  const out = {
    meta: { version: 1, generatedAt: new Date().toISOString(), source: 'DofusDB (dofusdb.fr) — données du jeu Dofus © Ankama' },
    jobs, types: Object.fromEntries(Object.entries(types).map(([k, v]) => [k, v.name])), recipes, res, mons
  };
  console.log('Total :', recipes.length, 'recettes,', Object.keys(res).length, 'ingrédients,', Object.keys(mons).length, 'monstres');
  const xpCount = {};
  for (const r of recipes) xpCount[r.xp] = (xpCount[r.xp] || 0) + 1;
  console.log('Coefficients d\'XP :', JSON.stringify(xpCount));
  const perJob = {};
  for (const r of recipes) perJob[jobs[r.job].name] = (perJob[jobs[r.job].name] || 0) + 1;
  console.log('Recettes par métier :', JSON.stringify(perJob));
  fs.writeFileSync(OUT, zlib.gzipSync(JSON.stringify(out)));
  console.log('Écrit', OUT, fs.statSync(OUT).size, 'octets');
})().catch((e) => { console.error(e); process.exit(1); });
