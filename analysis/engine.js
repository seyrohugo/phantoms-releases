// Générateur de stuff — moteur d'optimisation (sans dépendances, utilisable dans Node et le navigateur)
(function (root) {
  'use strict';
  // calcul des dégâts des sorts (même formule que l'onglet Dégâts)
  // chargé à la demande : dans l'appli, damage.js peut être lu après ce fichier
  const dm = () => (typeof module !== 'undefined' && module.exports ? require('./damage.js') : root.StuffDamage);

  // Emplacements d'équipement : clé -> type d'objet accepté
  const SLOTS = [
    ['hat', 'hat'], ['cape', 'cape'], ['amulet', 'amulet'], ['ring1', 'ring'], ['ring2', 'ring'],
    ['belt', 'belt'], ['boots', 'boots'], ['weapon', 'weapon'], ['shield', 'shield'], ['pet', 'pet'],
    ['dofus1', 'dofus'], ['dofus2', 'dofus'], ['dofus3', 'dofus'], ['dofus4', 'dofus'], ['dofus5', 'dofus'], ['dofus6', 'dofus']
  ];

  const ELEMENTS = {
    feu: { carac: 'intelligence', dmg: 'dmgFeu', res: 'resFeu' },
    eau: { carac: 'chance', dmg: 'dmgEau', res: 'resEau' },
    terre: { carac: 'force', dmg: 'dmgTerre', res: 'resTerre' },
    air: { carac: 'agilite', dmg: 'dmgAir', res: 'resAir' },
    // « Puissance » : multi-élément, la puissance et les dommages fixes comptent pour tous les éléments
    puissance: { carac: 'puissance', dmg: 'dommages', res: null, noPoints: true }
  };
  const RES = ['resFeu', 'resEau', 'resTerre', 'resAir', 'resNeutre'];

  // Un objet peut-il aller dans l'emplacement n° i ? Prysmaradite : seulement l'emplacement Dofus le plus à gauche (dofus1).
  function fits(it, i) {
    if (!it) return true;
    if (it.type !== SLOTS[i][1]) return false;
    return !it.prysma || SLOTS[i][0] === 'dofus1';
  }

  // Priorités de stats choisies en plus des éléments : poids ajouté par point de la stat
  const FOCUS = {
    dmgPoussee: 6, retraitPa: 9, retraitPm: 9, esquivePa: 5, esquivePm: 5, tacle: 7, fuite: 7, soins: 6, invocations: 90,
    dmgCrit: 6, critique: 10, dmgSorts: 22, dmgArmes: 14, dmgMelee: 14, dmgDistance: 14, prospection: 2, initiative: 0.08, sagesse: 2, po: 60
  };

  const DMG_PRESETS = new Set(['degats', 'degres', 'pp', 'pou', 'polyvalent', 'tank']);
  const FOCUS_MULT = [0, 0.4, 0.7, 1, 1.6, 2.5];
  // anciens modes -> contextes
  const CONTEXT_ALIAS = { pvp: 'koli1', koli: 'koli3' };
  // Poids par présélection. Les éléments choisis ajoutent leurs caractéristiques, les priorités leurs stats.
  function weightsFor(preset, elements, focus, mode, dps) {
    const els = (elements && elements.length ? elements : ['feu']).filter((e) => ELEMENTS[e]);
    const w = { pa: 0, pm: 0, po: 0, vitalite: 0, sagesse: 0, puissance: 0, dommages: 0, critique: 0, dmgCrit: 0, soins: 0, tacle: 0, fuite: 0, initiative: 0, prospection: 0 };
    for (const r of RES) w[r] = 0;
    const share = 1 / els.length;
    const off = (k) => { for (const e of els) { w[ELEMENTS[e].carac] = (w[ELEMENTS[e].carac] || 0) + k * share; w[ELEMENTS[e].dmg] = (w[ELEMENTS[e].dmg] || 0) + 4 * k * share; } w.puissance += k; w.dommages += 4 * k; w.critique += 1.2 * k; w.dmgCrit += 2 * k; w.dmgSorts = (w.dmgSorts || 0) + 12 * k; w.dmgArmes = (w.dmgArmes || 0) + 3 * k; w.dmgMelee = (w.dmgMelee || 0) + 6 * k; w.dmgDistance = (w.dmgDistance || 0) + 6 * k; };
    const def = (k) => { w.vitalite += 0.25 * k; for (const r of RES) { w[r] += 4 * k; w[r.replace('res', 'resFix')] = (w[r.replace('res', 'resFix')] || 0) + 1.2 * k; } w.resMelee = (w.resMelee || 0) + 8 * k; w.resDistance = (w.resDistance || 0) + 8 * k; w.resCrit = (w.resCrit || 0) + 1 * k; };
    switch (preset) {
      // avec les sorts de la classe, les dégâts sont mesurés directement (dégâts par tour) : les poids d'attaque ne servent plus qu'à départager
      case 'degats': off(dps ? 0.15 : 1); def(0.25); break;
      case 'resistances': off(0.25); def(1.2); break;
      case 'panoplie': off(0.7); def(0.6); break;
      case 'trophees': off(0.8); def(0.6); break;
      case 'degres': off(dps ? 0.15 : 1); def(0.6); break;          // dégâts avec un minimum de résistances
      case 'pp': off(dps ? 0.15 : 1); def(0.25); w.prospection += 1.2; break; // dégâts + prospection (farm, drop)
      case 'pou': off(dps ? 0.15 : 0.8); def(0.3); w.dmgPoussee = (w.dmgPoussee || 0) + 8; w.tacle += 1; break; // dommages de poussée
      case 'tank': off(dps ? 0.1 : 0.6); def(1.0); w.vitalite += 0.2; w.tacle += 2; break; // tank qui tape encore
      default: off(0.75); def(0.75); // polyvalent
    }
    w.pa += 100; w.pm += 70; w.po += 20; w.sagesse += 0.1; w.initiative += 0.01; w.tacle += 0.5; w.fuite += 0.5;
    // contexte de combat : chaque contexte règle ses propres poids
    const add = (k, v) => { w[k] = (w[k] || 0) + v; };
    const ctxMode = CONTEXT_ALIAS[mode] || mode;
    if (ctxMode === 'farm') { add('prospection', 3); add('sagesse', 1.5); }
    if (ctxMode === 'koli1') { def(0.7); add('tacle', 3); add('fuite', 4); add('retraitPa', 3); add('retraitPm', 3); add('esquivePa', 2); add('esquivePm', 3); add('initiative', 0.05); add('dmgPoussee', 1); }
    if (ctxMode === 'koli3') { def(0.6); add('tacle', 2); add('fuite', 2); add('retraitPa', 4); add('retraitPm', 4); add('esquivePa', 3); add('esquivePm', 3); add('initiative', 0.03); }
    if (ctxMode === 'perco') { def(0.9); add('tacle', 3); add('fuite', 1); add('retraitPa', 2); add('retraitPm', 2); add('esquivePa', 2); add('esquivePm', 2); }
    // priorités : liste (importance normale) ou { stat: importance 1 à 5 }
    const fl = Array.isArray(focus) ? Object.fromEntries(focus.map((k) => [k, 3])) : (focus || {});
    for (const k in fl) if (FOCUS[k] && fl[k] > 0) w[k] = (w[k] || 0) + FOCUS[k] * (FOCUS_MULT[fl[k]] || 1);
    return w;
  }

  function addStats(into, stats, k = 1) {
    for (const key in stats) into[key] = (into[key] || 0) + k * stats[key];
    return into;
  }

  // Bonus de panoplie actifs pour une liste d'objets
  function setBonuses(items, sets) {
    const count = {};
    for (const it of items) if (it && it.set != null) count[it.set] = (count[it.set] || 0) + 1;
    const stats = {};
    let active = 0, bonus = 0;
    for (const id in count) {
      if (count[id] < 2) continue;
      // règle du jeu : 2 objets d'une panoplie = 1 bonus, 3 objets = 2 bonus, etc.
      bonus += count[id] - 1;
      const s = sets[id];
      if (!s) continue;
      const b = s.bonuses && (s.bonuses[count[id]] || s.bonuses[String(count[id])]);
      if (b) { addStats(stats, b); active++; }
    }
    return { stats, active, bonus, count };
  }

  // Effets spéciaux de Dofus que la base ne chiffre pas : estimation en % de dégâts par tour
  //  Abyssal : 1 PM ou 1 PA chaque tour selon le contact · Ocre : 2e PA si aucun dégât subi · Turquoise : +1 % de dommages finaux par critique (×10)
  //  Vulbis : +10 % de dommages si aucun dégât subi
  const SPECIAL = { 'Dofus Abyssal': 0.07, 'Dofus Ocre': 0.05, 'Dofus Turquoise': 0.07, 'Dofus Vulbis': 0.05 };
  function totalStats(build, ctx) {
    const items = build.filter(Boolean);
    const t = addStats({}, ctx.base || {});
    t._dmgMult = 0;
    for (const it of items) { addStats(t, it.stats || {}); if (SPECIAL[it.name]) t._dmgMult += SPECIAL[it.name]; }
    const sb = setBonuses(items, ctx.sets);
    addStats(t, sb.stats);
    t._setBonusCount = sb.active;
    t._setBonus = sb.bonus;
    return t;
  }

  // Conditions d'équipement simples : [{ stat: 'pa', op: '<', value: 12 }]
  function condOk(c, t) {
    if (c.any) return c.any.some((x) => condOk(x, t)); // conditions « ou »
    const v = c.stat === 'setBonus' ? (t._setBonus || 0) : (t[c.stat] || 0);
    switch (c.op) {
      case '<': return v < c.value;
      case '>': return v > c.value;
      case '<=': return v <= c.value;
      case '>=': return v >= c.value;
      case '=': return v === c.value;
      case '!=': return v !== c.value;
      default: return true;
    }
  }

  function violations(build, ctx, t) {
    let n = 0;
    const seen = new Set();
    for (const it of build) {
      if (!it) continue;
      // un même objet ne se porte qu'une fois (anneaux, dofus)
      if (seen.has(it.id)) n++;
      seen.add(it.id);
      if (ctx.opts.respectConditions !== false) for (const c of it.conds || []) if (!condOk(c, t)) n++;
    }
    // une seule Prysmaradite, dans l'emplacement le plus à gauche
    build.forEach((it, i) => { if (it && !fits(it, i)) n++; });
    // une arme à deux mains interdit le bouclier
    if (build.some((it) => it && it.twoHanded) && build.some((it) => it && it.type === 'shield')) n++;
    // « Opti trophées » : pas plus d'1 bonus de panoplie, pour pouvoir porter les trophées puissants (condition pk < 2)
    if (ctx.opts.preset === 'trophees' && (t._setBonus || 0) > 1) n += (t._setBonus - 1);
    return n;
  }

  // Dégâts moyens d'un tour sur un Poutch : on lance les sorts les plus rentables par PA, dans la limite des lancers par tour
  const POUTCH = [200, 1e6, [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
  function turnDamage(stats, spellLevels, paCap, target) {
    const DMG = dm();
    if (!DMG || !spellLevels || !spellLevels.length) return 0;
    const list = spellLevels.map((lv) => ({ lv, x: DMG.spellOn(lv, stats, target || POUTCH) })).sort((a, b) => b.x.perAp - a.x.perAp);
    let pa = Math.min(stats.pa || 0, paCap || 99), total = 0;
    const pairs = new Set(); // un sort et sa variante ne s'équipent pas ensemble
    for (const it of list) { if (it.lv.pair != null) { if (pairs.has(it.lv.pair)) continue; pairs.add(it.lv.pair); } let n = 0; const max = it.lv.turn || 9; while (pa >= it.lv.ap && n < max) { pa -= it.lv.ap; n++; total += it.x.expected; } }
    return total;
  }

  // Plusieurs sorts choisis : chacun compte autant (un petit sort pèse autant qu'un gros), sinon le meilleur tour
  function dpsValue(t, dps, paCap) {
    if (dps.combo) { // combo choisi : dégâts totaux de l'enchaînement (chaque sort × son nombre de lancers)
      const DMG = dm(); let v = 0;
      for (const c of dps.combo) v += DMG.spellOn(c.lv, t, dps.target || POUTCH).expected * c.n;
      return v * (1 + (t._dmgMult || 0));
    }
    if (!dps.multi) return turnDamage(t, dps.levels, paCap, dps.target) * (1 + (t._dmgMult || 0));
    let v = 0;
    for (const m of dps.multi) v += turnDamage(t, [m.lv], paCap, dps.target) * m.k;
    return v / dps.multi.length * (1 + (t._dmgMult || 0));
  }
  function score(build, ctx) {
    const t = totalStats(build, ctx);
    let s = 0;
    if (ctx.dps) s += ctx.dps.w * dpsValue(t, ctx.dps, (ctx.opts.targets && ctx.opts.targets.pa) || 12);
    // PA / PM / PO au-delà du plafond (jeu ou objectif) ne valent presque plus rien
    const tg = ctx.opts.targets || {};
    const caps = { pa: tg.pa || 12, pm: tg.pm || 6, po: 6 };
    for (const k in ctx.weights) {
      let v = t[k] || 0;
      // au-delà du palier, un PA / PM / PO ne sert à rien : on le compte en négatif pour préférer des dégâts à la place
      if (caps[k] != null && v > caps[k]) v = caps[k] - (v - caps[k]) * 0.6;
      s += v * ctx.weights[k];
    }
    // paliers PA / PM visés : gros bonus si atteints, pénalité sinon
    if (ctx.opts.targets) {
      if (tg.pa) s += (t.pa >= tg.pa ? 400 : -350 * (tg.pa - (t.pa || 0)));
      if (tg.pm) s += (t.pm >= tg.pm ? 300 : -300 * (tg.pm - (t.pm || 0)));
    }
    // seuils minimum (ex. vitalité ≥ 4000, résistance moyenne ≥ 30 %) : forte pénalité tant qu'ils ne sont pas atteints
    for (const k in ctx.opts.mins || {}) {
      const m = Number(ctx.opts.mins[k]) || 0;
      if (m <= 0) continue;
      const v = statValue(t, k);
      if (v < m) s -= ctx.opts.minsHard && ctx.opts.minsHard[k] ? 60000 + 40000 * (m - v) / m : 400 + 1500 * (m - v) / m;
    }
    // panoplie entière : récompense le nombre d'objets d'une même panoplie
    if (ctx.opts.preset === 'panoplie') {
      const sb = setBonuses(build.filter(Boolean), ctx.sets);
      let best = 0;
      for (const id in sb.count) best = Math.max(best, sb.count[id]);
      s += best * 60;
    }
    // garder les objets de la tranche précédente
    if (ctx.keep) for (const it of build) if (it && ctx.keep.has(it.id)) s += ctx.keepBonus;
    // diversité : proposition B s'éloigne de A
    if (ctx.avoid) for (const it of build) if (it && ctx.avoid.has(it.id)) s -= ctx.avoidPenalty;
    s -= violations(build, ctx, t) * 1e6;
    return { score: s, stats: t };
  }

  // Valeur d'une stat, y compris les stats calculées (résistance moyenne)
  function statValue(t, k) {
    if (k === 'resMoy') return RES.reduce((n, r) => n + (t[r] || 0), 0) / RES.length;
    return t[k] || 0;
  }
  function minsMissing(t, mins) {
    return Object.keys(mins || {}).filter((k) => (Number(mins[k]) || 0) > 0 && statValue(t, k) < Number(mins[k]));
  }

  function itemValue(it, w) {
    let v = 0;
    for (const k in it.stats || {}) v += (it.stats[k] || 0) * (w[k] || 0);
    return v;
  }

  // Candidats par type d'emplacement : meilleurs objets seuls + objets de panoplie
  function candidates(items, level, w, perSlot, banned) {
    const byType = {};
    for (const it of items) {
      if (it.level > level || (banned && banned.has(it.id))) continue;
      (byType[it.type] = byType[it.type] || []).push(it);
    }
    const out = {};
    for (const type in byType) {
      const list = byType[type].map((it) => ({ it, v: itemValue(it, w) })).sort((a, b) => b.v - a.v);
      const top = list.slice(0, perSlot).map((x) => x.it);
      // garde aussi quelques objets de panoplie pour permettre les bonus
      const setItems = list.filter((x) => x.it.set != null).slice(0, Math.ceil(perSlot / 2)).map((x) => x.it);
      out[type] = [...new Set([...top, ...setItems])];
    }
    return out;
  }

  // Petit générateur pseudo-aléatoire déterministe
  function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  function localSearch(start, cands, ctx, rand) {
    const build = start.slice();
    let cur = score(build, ctx).score;
    let improved = true, rounds = 0;
    while (improved && rounds++ < 40) {
      improved = false;
      const order = SLOTS.map((_, i) => i).sort(() => rand() - 0.5);
      for (const i of order) {
        if (ctx.locked && ctx.locked[i]) continue;
        const list = (cands[SLOTS[i][1]] || []).filter((it) => fits(it, i));
        let bestIt = build[i], bestS = cur;
        for (const it of [null, ...list]) {
          if (it === build[i]) continue;
          build[i] = it;
          const s = score(build, ctx).score;
          if (s > bestS + 1e-9) { bestS = s; bestIt = it; }
        }
        build[i] = bestIt;
        if (bestS > cur + 1e-9) { cur = bestS; improved = true; }
      }
      // échanges par paires de panoplie : tente d'ajouter 2 objets d'une même panoplie d'un coup
      for (let i = 0; i < SLOTS.length && !improved; i++) {
        if (ctx.locked && ctx.locked[i]) continue;
        for (let j = i + 1; j < SLOTS.length; j++) {
          if (ctx.locked && ctx.locked[j]) continue;
          const li = (cands[SLOTS[i][1]] || []).filter((x) => x.set != null && fits(x, i));
          const lj = (cands[SLOTS[j][1]] || []).filter((x) => x.set != null && fits(x, j));
          for (const a of li) for (const b of lj) {
            if (a.set !== b.set || a === b) continue;
            const oi = build[i], oj = build[j];
            build[i] = a; build[j] = b;
            const s = score(build, ctx).score;
            if (s > cur + 1e-9) { cur = s; improved = true; } else { build[i] = oi; build[j] = oj; }
          }
        }
      }
    }
    return { build, score: cur };
  }

  // Combos de panoplie : place 2 ou 3 objets d'une même panoplie d'un coup (le bonus n'apparaît qu'à plusieurs),
  // puis reprend la recherche objet par objet autour. Les panoplies sont classées par valeur pour garder le calcul rapide.
  function setIndex(ctx) {
    const w = ctx.candWeights || ctx.weights, by = {};
    for (const it of ctx.items) {
      if (it.set == null || it.level > ctx.level || (ctx.banned && ctx.banned.has(it.id))) continue;
      (by[it.set] = by[it.set] || []).push(it);
    }
    const ranked = [];
    for (const id in by) {
      const list = by[id].sort((a, b) => itemValue(b, w) - itemValue(a, w)).slice(0, 6);
      if (list.length < 2) continue;
      const set = ctx.sets[id] || {}, bon = set.bonuses || {};
      const bv = (n) => itemValue({ stats: bon[n] || bon[String(n)] || {} }, w);
      const v = list.slice(0, 3).reduce((a, it) => a + itemValue(it, w), 0) + Math.max(bv(2), bv(3));
      ranked.push({ id, list, v });
    }
    return ranked.sort((a, b) => b.v - a.v).slice(0, 36);
  }
  function placeCombo(build, combo, ctx) {
    const out = build.slice(); const used = new Set();
    for (const it of combo) {
      let k = -1;
      for (let i = 0; i < SLOTS.length; i++) {
        if (SLOTS[i][1] !== it.type || used.has(i) || (ctx.locked && ctx.locked[i]) || !fits(it, i)) continue;
        k = i; if (!out[i] || out[i].set !== it.set) break;
      }
      if (k < 0) return null;
      used.add(k); out[k] = it;
    }
    return out;
  }
  function comboSearch(res, cands, ctx, rand, sets) {
    let best = res;
    for (let pass = 0; pass < 3; pass++) {
      let found = null;
      for (const s of sets) {
        const L = s.list, combos = [];
        for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
          combos.push([L[a], L[b]]);
          for (let c = b + 1; c < L.length; c++) {
            combos.push([L[a], L[b], L[c]]);
            for (let d = c + 1; d < L.length; d++) combos.push([L[a], L[b], L[c], L[d]]);
          }
        }
        for (const cb of combos) {
          const nb = placeCombo(best.build, cb, ctx); if (!nb) continue;
          const sc = score(nb, ctx).score;
          if (sc > (found ? found.score : best.score) - 1e-9 && sc > best.score - Math.abs(best.score) * 0.03) {
            if (!found || sc > found.score) found = { build: nb, score: sc };
          }
        }
      }
      if (!found) break;
      // on laisse la recherche objet par objet compléter autour du combo
      const again = localSearch(found.build, cands, ctx, rand);
      if (again.score > best.score + 1e-9) best = again; else break;
    }
    return best;
  }
  // Mix de panoplies : essaie d'assembler 2 combos de panoplies différentes en même temps
  // (ex. 2 objets d'une panoplie + 3 d'une autre) pour cumuler leurs bonus (PA, PM, stats).
  function mixSearch(res, cands, ctx, rand, sets) {
    const bestPer = [];
    for (const s of sets.slice(0, 16)) {
      const L = s.list; let top = null;
      for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) for (const extra of [[], ...L.slice(b + 1).map((x) => [x]), ...L.slice(b + 1).flatMap((x, k, arr) => arr.slice(k + 1).map((y) => [x, y]))]) {
        const cb = [L[a], L[b], ...extra];
        const nb = placeCombo(res.build, cb, ctx); if (!nb) continue;
        const sc = score(nb, ctx).score;
        if (!top || sc > top.sc) top = { cb, sc };
      }
      if (top) bestPer.push(top);
    }
    bestPer.sort((x, y) => y.sc - x.sc);
    const pool = bestPer.slice(0, 10);
    let best = res; const tries = [];
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
      const one = placeCombo(res.build, pool[i].cb, ctx); if (!one) continue;
      const both = placeCombo(one, pool[j].cb, ctx); if (!both) continue;
      // le 2e combo ne doit pas écraser le premier
      if (!pool[i].cb.every((it) => both.includes(it))) continue;
      tries.push({ build: both, sc: score(both, ctx).score });
    }
    tries.sort((x, y) => y.sc - x.sc);
    for (const t of tries.slice(0, 6)) {
      const r = localSearch(t.build, cands, ctx, rand);
      if (r.score > best.score + 1e-9) best = r;
    }
    return best;
  }
  function optimize(ctx, opts) {
    const rand = rng(opts.seed || 42);
    const cands = candidates(ctx.items, ctx.level, ctx.candWeights || ctx.weights, opts.perSlot || 24, ctx.banned);
    const sets = setIndex(ctx);
    let best = null;
    const starts = opts.restarts || 8;
    for (let r = 0; r < starts; r++) {
      // départ : glouton (r = 0) ou aléatoire
      const start = SLOTS.map(([, type], i) => {
        const l = (cands[type] || []).filter((it) => fits(it, i));
        if (!l.length) return null;
        if (r === 0) return l[type === 'ring' || type === 'dofus' ? Math.min(i % 6, l.length - 1) : 0];
        return l[Math.floor(rand() * l.length)];
      });
      if (ctx.keepBuild) ctx.keepBuild.forEach((it, i) => { if (it && it.level <= ctx.level && r === 0 && !(ctx.banned && ctx.banned.has(it.id))) start[i] = it; });
      if (ctx.locked) for (const i in ctx.locked) start[i] = ctx.locked[i];
      let res = localSearch(start, cands, ctx, rand);
      res = comboSearch(res, cands, ctx, rand, sets);
      if (r < 3) res = mixSearch(res, cands, ctx, rand, sets);
      if (!best || res.score > best.score) best = res;
    }
    return best;
  }

  /**
   * Génère 2 propositions par tranche.
   * data : { items: [{id,name,level,type,set,stats,conds,...}], sets: {id: {name, bonuses:{2:{},3:{}}}} }
   * req  : { levels:[69,200], preset:'polyvalent', elements:['feu'], targets:{pa:11,pm:6},
   *          respectConditions:true, keepBetween:true, base:{pa:6,pm:3,...} }
   */
  // Caractéristiques de base du personnage : 5 points par niveau répartis sur les éléments choisis
  // (coût 1 pt jusqu'à 100, 2 jusqu'à 200, 3 jusqu'à 300, puis 4) + 100 de parchemins par carac élémentaire.
  function basePoints(level, elements) {
    let els = (elements && elements.length ? elements : ['feu']).filter((e) => ELEMENTS[e] && !ELEMENTS[e].noPoints);
    if (!els.length) els = ['terre', 'feu', 'eau', 'air']; // tout en Puissance : points répartis sur les 4 éléments
    const per = Math.floor(5 * (level - 1) / els.length);
    const toStat = (pts) => { let v = 0, cost = 1; while (pts >= cost) { pts -= cost; v++; if (v % 100 === 0) cost = Math.min(4, cost + 1); } return v; };
    // 100 de parchemins dans chaque caractéristique (vitalité et sagesse comprises), comme sur un personnage niveau 200 classique
    const out = { vitalite: 100, sagesse: 100, force: 100, intelligence: 100, chance: 100, agilite: 100 };
    for (const e of els) out[ELEMENTS[e].carac] += toStat(per);
    return out;
  }

  // Exos de forgemagie : +1 PA / PM / PO / Invocation ajouté sur un objet qui n'a pas déjà cette stat
  const EXO_STATS = ['pa', 'pm', 'po', 'invocations'];
  const EXO_SLOTS = ['hat', 'cape', 'amulet', 'ring1', 'ring2', 'belt', 'boots', 'weapon'];
  const EXO_RUNE = { pa: 'Rune Ga Pa', pm: 'Rune Ga Pme', po: 'Rune Po', invocations: 'Rune Invo' };
  function exoList(exos) { return EXO_STATS.filter((k) => exos && exos[k]); }

  // Caractéristiques de départ d'un personnage (sans équipement), exos compris
  // manual : { force: { base, parcho }, … } saisi par le joueur (sinon : répartition automatique + 100 de parchemins)
  // Points de caractéristique : 5 par niveau. Vitalité 1 pt = 1, Sagesse 3 pts = 1,
  // Force / Intelligence / Chance / Agilité : 1 pt jusqu'à 100, 2 jusqu'à 200, 3 jusqu'à 300, 4 au-delà (parchemins non comptés)
  // Objet légendaire (Songes infinis, niv. 200) : fabriqué avec la ressource 32079, hors Prysmaradites
  // Ressources qu'on ne trouve que sur des boss de donjon : { ressource: [boss…] }
  function bossResources(data) {
    if (data._bossRes) return data._bossRes;
    const boss = new Set((data.foes || []).filter((f) => f.boss === 1).map((f) => f.id));
    const out = {};
    for (const rid in data.drops || {}) { const m = data.drops[rid]; if (m.length && m.every((id) => boss.has(id))) out[rid] = m; }
    Object.defineProperty(data, '_bossRes', { value: out, enumerable: false });
    return out;
  }
  // Boss dont un objet a besoin (une liste par ressource : un seul boss de la liste suffit)
  function bossNeeds(data, it) { const br = bossResources(data); return (it.recipe || []).map((r) => br[r.id]).filter(Boolean); }
  // Accessibilité : niveaux de métier et donjons déjà faits
  function accessFilter(data, req) {
    const jobs = req.jobsOn && req.jobs ? req.jobs : null;
    const done = req.bossOnly ? new Set(req.bossDone || []) : null;
    if (!jobs && !done) return () => true;
    return (it) => {
      if (jobs && it.job && it.recipe && it.recipe.length && jobs[it.job.name] != null && it.job.level > Number(jobs[it.job.name])) return false;
      if (done) for (const need of bossNeeds(data, it)) if (!need.some((id) => done.has(id))) return false;
      return true;
    };
  }
  const isLegendary = (it) => !!it && !it.prysma && (it.leg || (it.recipe || []).some((r) => r.id === 32079));
  const CARAC_KEYS = ['vitalite', 'sagesse', 'force', 'intelligence', 'chance', 'agilite'];
  const statsBudget = (level) => 5 * Math.max(0, level - 1);
  function stepCost(carac, v) { if (carac === 'vitalite') return 1; if (carac === 'sagesse') return 3; return Math.min(4, 1 + Math.floor(v / 100)); }
  function pointCost(carac, base) { let c = 0; for (let v = 0; v < base; v++) c += stepCost(carac, v); return c; }
  function pointsToStat(carac, pts) { let v = 0; while (pts >= stepCost(carac, v)) { pts -= stepCost(carac, v); v++; } return v; }
  // Réduit une répartition manuelle au budget d'un niveau plus bas (même proportion de points par caractéristique)
  function fitManual(manual, level) {
    const used = CARAC_KEYS.reduce((a, k) => a + pointCost(k, Number((manual[k] || {}).base) || 0), 0);
    const budget = statsBudget(level), out = {};
    for (const k of CARAC_KEYS) {
      const m = manual[k] || {}; const b = Number(m.base) || 0;
      out[k] = { parcho: m.parcho, base: used > budget ? pointsToStat(k, Math.floor(pointCost(k, b) * budget / used)) : b };
    }
    return out;
  }
  function baseFor(level, elements, exos, extra, manual) {
    let pts = basePoints(level, elements);
    if (manual) {
      pts = {};
      const fit = fitManual(manual, level);
      for (const k of CARAC_KEYS) {
        const m = fit[k];
        const v = m.base + Math.min(100, m.parcho != null ? Number(m.parcho) || 0 : 100);
        if (v) pts[k] = v;
      }
    }
    const base = Object.assign({ pa: level >= 100 ? 7 : 6, pm: 3, vitalite: 55 + 5 * (level - 1) }, extra || {});
    for (const k in pts) base[k] = (base[k] || 0) + pts[k];
    for (const k of exoList(exos)) base[k] = (base[k] || 0) + 1;
    return base;
  }

  // Choisit l'objet qui portera chaque exo : un exo par objet, sur un objet sans cette stat
  function placeExos(build, exos) {
    const used = new Set();
    const out = [];
    for (const stat of exoList(exos)) {
      let hit = -1;
      for (let i = 0; i < SLOTS.length; i++) {
        const it = build[i];
        if (!it || it.noExo || used.has(i) || !EXO_SLOTS.includes(SLOTS[i][0])) continue;
        if ((it.stats && it.stats[stat]) > 0) continue;
        hit = i; break;
      }
      if (hit >= 0) { used.add(hit); out.push({ stat, slot: SLOTS[hit][0], item: build[hit], rune: EXO_RUNE[stat] }); }
      else out.push({ stat, slot: null, item: null, rune: EXO_RUNE[stat] });
    }
    return out;
  }

  function generate(data, req) {
    const levels = [...new Set(req.levels || [200])].map(Number).filter((l) => l >= 1 && l <= 200).sort((a, b) => a - b);
    const presetA = req.preset || 'polyvalent';
    // B : une présélection volontairement différente pour offrir un vrai choix
    // B : même objectif que A, mais une autre combinaison d'objets (les objets de A sont pénalisés)
    const presetB = presetA;
    // seuils propres à chaque présélection (souhaités, cumulés avec ceux du joueur)
    const PRESET_MINS = { degres: { resMoy: 30 }, pp: { prospection: 200 }, tank: { resMoy: 32, vitalite: 4300 } };
    const mins = Object.assign({}, PRESET_MINS[presetA] || {}, req.mins || {});
    // budget « abordable » : ni légendaires, ni Prysmaradites, ni Dofus Ocre / Vulbis
    const BUDGET_OUT = new Set(['Dofus Ocre', 'Dofus Vulbis']);
    // type d'arme imposé (ex. Faux, Marteau)
    const wType = req.weaponType || null;
    const out = [];
    let prevA = null, prevB = null;
    // sorts de la classe utilisés pour mesurer les dégâts (preset Dégâts : tout le poids ; Polyvalent : moitié)
    const ELI = { feu: 2, eau: 3, terre: 1, air: 4 };
    const DMG = dm();
    const dpsFor = (level, preset, base) => {
      if (!DMG || !req.spells || !req.spells.length || !DMG_PRESETS.has(preset)) return null;
      const want = (req.elements || []).includes('puissance') ? null : new Set((req.elements || []).map((e) => ELI[e]).concat((req.elements || []).includes('terre') ? [0] : []));
      // un sort choisi : le stuff est optimisé pour ce sort seul (petit sort → dommages fixes, gros sort → caractéristique et %)
      const withPair = (sp) => { const lv = DMG.levelFor(sp, level); return lv ? Object.assign({}, lv, { pair: sp.pair != null ? sp.pair : null }) : null; };
      const pickedIds = (req.focusSpells || (req.focusSpell != null ? [req.focusSpell] : [])).map((id) => ({ id, sp: req.spells.find((sp) => sp.id === id) })).filter((x) => x.sp).map((x) => ({ id: x.id, lv: withPair(x.sp) })).filter((x) => x.lv);
      const picked = pickedIds.map((x) => x.lv);
      // contre un monstre : ses PV sont ramenés à ceux du Poutch, seules ses résistances comptent
      const target = req.dpsTarget ? [req.dpsTarget[0], 1e6, req.dpsTarget[2], req.dpsTarget[3]] : null;
      if (picked.length === 1) return { levels: picked, w: preset === 'polyvalent' || preset === 'tank' ? 0.5 : 1, target };
      if (picked.length > 1 && req.focusMode !== 'egal') {
        return { combo: pickedIds.map(({ id, lv }) => ({ lv, n: Math.max(1, Math.min(lv.turn || 9, Number((req.comboCount || {})[id]) || 1)) })), levels: picked, w: preset === 'polyvalent' || preset === 'tank' ? 0.5 : 1, target };
      }
      if (picked.length > 1) {
        // référence : dégâts de chaque sort sans équipement, pour que chacun pèse autant
        const pa = (req.targets && req.targets.pa) || 12;
        const refs = picked.map((lv) => Math.max(1, turnDamage(Object.assign({ pa: 12 }, base || {}), [lv], pa, target)));
        const avg = refs.reduce((a, b) => a + b, 0) / refs.length;
        return { multi: picked.map((lv, i) => ({ lv, k: avg / refs[i] })), levels: picked, w: preset === 'polyvalent' || preset === 'tank' ? 0.5 : 1, target };
      }
      let levels = req.spells.map(withPair).filter(Boolean);
      const mine = want ? levels.filter((lv) => DMG.elementsOf(lv).every((e) => want.has(e))) : levels;
      if (mine.length) levels = mine;
      return levels.length ? { levels, w: preset === 'polyvalent' || preset === 'tank' ? 0.5 : 1, target } : null;
    };
    // objets verrouillés : { niveau: { emplacement: id } } -> { index: objet }
    const byId = new Map(data.items.map((it) => [it.id, it]));
    const reach = accessFilter(data, req);
    const cheap = req.budget === 'abordable';
    const pool = data.items.filter((it) => !((req.legendary === false || cheap) && isLegendary(it)) && !((req.prysma === false || cheap) && it.prysma) && !(cheap && BUDGET_OUT.has(it.name)) &&
      !(wType && it.type === 'weapon' && it.typeName !== wType) && reach(it));
    // objets imposés « low cost » : { name, slot, add: { pm: 1 }, tag } — copie de l'objet avec son exo, à partir de son niveau
    const byName = new Map(data.items.map((it) => [it.name, it]));
    const forcedFor = (level) => {
      const res = {};
      for (const f of req.forced || []) {
        const it = byName.get(f.name), i = SLOTS.findIndex((x) => x[0] === f.slot);
        if (!it || i < 0 || it.level > level) continue;
        const stats = Object.assign({}, it.stats);
        for (const k in f.add || {}) stats[k] = (stats[k] || 0) + f.add[k];
        res[i] = Object.assign({}, it, { stats, forcedExo: f.tag, noExo: true });
      }
      return res;
    };
    const lockedFor = (level) => {
      const l = req.locked && req.locked[level];
      const res = forcedFor(level);
      for (const slot in l || {}) { const i = SLOTS.findIndex((x) => x[0] === slot); const it = byId.get(l[slot]); if (i >= 0 && it && !res[i]) res[i] = it; }
      return Object.keys(res).length ? res : null;
    };
    for (const level of levels) {
      const base = baseFor(level, req.elements, req.exos, req.base, req.manual);
      const mk = (preset, keepBuild, avoid) => ({
        items: pool, sets: data.sets || {}, level, base,
        weights: weightsFor(preset, req.elements, req.focus, req.mode, dpsFor(level, preset, base)),
        candWeights: weightsFor(preset, req.elements, req.focus, req.mode, null),
        dps: dpsFor(level, preset, base),
        opts: { preset, targets: req.targets, mins, minsHard: req.minsHard, respectConditions: req.respectConditions !== false },
        banned: req.banned ? new Set(req.banned) : null,
        locked: lockedFor(level),
        keep: req.keepBetween !== false && keepBuild ? new Set(keepBuild.filter(Boolean).map((x) => x.id)) : null,
        keepBuild: req.keepBetween !== false ? keepBuild : null,
        keepBonus: 25,
        avoid, avoidPenalty: avoid ? avoid.penalty : 0
      });
      const a = optimize(mk(presetA, prevA && prevA.build), { seed: 7 + level });
      // on écarte les équipements de A (pas les Dofus ni le familier, peu nombreux) : environ 3 % du score par objet repris
      const avoid = new Set(a.build.filter((x, i) => x && !/^dofus|^pet/.test(SLOTS[i][0]) && !(x.forcedExo)).map((x) => x.id));
      avoid.penalty = Math.max(60, Math.abs(a.score) * 0.03);
      const b = optimize(mk(presetB, prevB && prevB.build, avoid), { seed: 99 + level });
      const pack = (res, preset) => {
        const ctx = mk(preset, null, null);
        const sc = score(res.build, ctx);
        return {
          preset,
          slots: SLOTS.map(([slot], i) => ({ slot, item: res.build[i] })),
          stats: sc.stats,
          setBonusCount: sc.stats._setBonusCount || 0,
          exos: placeExos(res.build, req.exos),
          missing: minsMissing(sc.stats, mins), mins,
          valid: violations(res.build, ctx, sc.stats) === 0
        };
      };
      const A = pack(a, presetA), B = Object.assign(pack(b, presetB), { variant: true });
      out.push({ level, A, B, diff: compare(A.stats, B.stats) });
      prevA = a; prevB = b;
    }
    return out;
  }

  // Résumé lisible des différences entre deux stuffs
  function compare(sa, sb) {
    const keys = ['pa', 'pm', 'po', 'vitalite', 'puissance', 'dommages', 'critique', ...RES];
    const res = {};
    for (const k of keys) res[k] = (sa[k] || 0) - (sb[k] || 0);
    return res;
  }

  // Liste « atelier » : objets à obtenir, ressources cumulées, métiers
  function workshop(build, data) {
    const items = build.map((s) => s.item).filter(Boolean);
    const resources = {};
    const jobs = {};
    for (const it of items) {
      for (const r of it.recipe || []) {
        const e = resources[r.id] || (resources[r.id] = { id: r.id, name: r.name || (data.resources && data.resources[r.id] && data.resources[r.id].name) || ('#' + r.id), qty: 0 });
        e.qty += r.qty;
      }
      if (it.job) jobs[it.job.name] = Math.max(jobs[it.job.name] || 0, it.job.level || 0);
    }
    return { items, resources: Object.values(resources).sort((a, b) => b.qty - a.qty), jobs };
  }

  const api = { DMG_PRESETS, SPECIAL, dpsValue, bossResources, bossNeeds, accessFilter, FOCUS_MULT, CONTEXT_ALIAS, isLegendary, statsBudget, pointCost, pointsToStat, fitManual, CARAC_KEYS, turnDamage, statValue, minsMissing, FOCUS, fits, basePoints, baseFor, placeExos, EXO_STATS, EXO_RUNE, SLOTS, ELEMENTS, weightsFor, totalStats, setBonuses, condOk, generate, compare, workshop, score, violations };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StuffEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
