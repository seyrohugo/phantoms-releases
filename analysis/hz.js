// Analyse des stuffs Huzounet avec le moteur du générateur (exécuté dans la page)
window.__hzRun = async function (opts) {
  const E = window.StuffEngine, D = window.StuffDamage;
  const gz = await (await fetch(opts.base)).arrayBuffer();
  const data = JSON.parse(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const byName = new Map(data.items.map((i) => [norm(i.name), i]));
  const CLS = { iop: 'Iop', cra: 'Crâ', eniripsa: 'Eniripsa', enutrof: 'Enutrof', feca: 'Féca', sram: 'Sram', xelor: 'Xélor', ecaflip: 'Ecaflip', sadida: 'Sadida', sacrieur: 'Sacrieur', pandawa: 'Pandawa', roublard: 'Roublard', zobal: 'Zobal', steamer: 'Steamer', eliotrope: 'Eliotrope', huppermage: 'Huppermage', ouginak: 'Ouginak', forgelance: 'Forgelance', osamodas: 'Osamodas' };
  const spellsOf = (c) => { const k = Object.keys(data.spells).find((x) => norm(x) === norm(CLS[c] || c)); return k ? data.spells[k] : []; };
  const ELI = { feu: 2, eau: 3, terre: 1, air: 4 };
  const elemsOf = (tags) => { const e = tags.filter((t) => ELI[t]); return e.length ? e : tags.includes('multi') ? ['terre', 'feu', 'eau', 'air'] : ['terre']; };
  const lvsFor = (sp, L, elements) => { const want = new Set(elements.map((e) => ELI[e]).concat(elements.includes('terre') ? [0] : []));
    return sp.map((x) => { const l = D.levelFor(x, L); return l ? Object.assign({}, l, { pair: x.pair }) : null; }).filter((l) => l && D.elementsOf(l).every((e) => want.has(e))); };
  const docs = window.__hzAll ? [...window.__hzAll.values()] : [];
  const res = [];
  for (const d of docs) {
    const L = Number(d.level), elements = elemsOf(d.tags || []);
    const build = E.SLOTS.map(() => null), miss = [], names = [];
    for (const k in d.items || {}) { const n = d.items[k] && d.items[k].name; if (!n) continue; const it = byName.get(norm(n)); if (!it) { miss.push(n); continue; }
      const i = E.SLOTS.findIndex(([s, t], j) => t === it.type && !build[j] && E.fits(it, j)); if (i >= 0) { build[i] = it; names.push(it.name); } else miss.push(n + '*'); }
    const base = E.baseFor(L, elements, {}, null, null);
    const t = E.totalStats(build, { sets: data.sets, base });
    const ctx = { opts: { preset: 'degats', respectConditions: true } };
    const lv = lvsFor(spellsOf(d.classe), L, elements);
    res.push({ id: d.id, c: d.classe, m: d.mode, L, b: d.budget || '', o: d.orientation || '', tags: (d.tags || []).join('+'), v: d.views || 0, miss,
      names, pa: t.pa, pm: t.pm, po: t.po || 0, pv: t.vitalite, res: Math.round(E.statValue(t, 'resMoy')), crit: t.critique || 0, pp: t.prospection || 0, pou: t.dmgPoussee || 0,
      ret: (t.retraitPa || 0) + (t.retraitPm || 0), esq: (t.esquivePa || 0) + (t.esquivePm || 0), tac: t.tacle || 0, fui: t.fuite || 0, sb: t._setBonus || 0, viol: E.violations(build, ctx, t),
      dmg: lv.length ? Math.round(E.dpsValue(t, { levels: lv }, 12)) : 0 });
  }
  window.__hzRes = res;
  // comparaison avec le générateur sur un échantillon
  const cmp = [];
  const sample = res.filter(opts.filter || ((r) => r.m === 'pvm' && r.L === 200 && r.b === 'low' && !/tank|pp|doPou/.test(r.tags)));
  const best = {}; for (const r of sample) { const k = r.c + '|' + r.tags; if (!best[k] || r.v > best[k].v) best[k] = r; }
  const picks = Object.values(best).slice(0, opts.max || 80);
  window.__hzCmpTotal = picks.length; window.__hzCmp = cmp;
  for (const r of picks) {
    const elements = elemsOf(r.tags.split('+')), sp = spellsOf(r.c), lv = lvsFor(sp, r.L, elements);
    const g = E.generate(data, { levels: [r.L], preset: 'degats', elements, targets: { pa: 12, pm: 6 }, spells: sp, exos: {}, budget: r.b === 'low' ? 'abordable' : 'opti', respectConditions: true })[0];
    const ev = (s) => ({ dmg: Math.round(E.dpsValue(s, { levels: lv }, 12)), pa: s.pa, pm: s.pm, pv: s.vitalite, res: Math.round(E.statValue(s, 'resMoy')), po: s.po || 0 });
    cmp.push({ c: r.c, tags: r.tags, hz: { dmg: r.dmg, pa: r.pa, pm: r.pm, pv: r.pv, res: r.res, po: r.po }, A: ev(g.A.stats), B: ev(g.B.stats), Aitems: g.A.slots.filter((s) => s.item).map((s) => s.item.name) });
    await new Promise((ok) => setTimeout(ok, 0));
  }
  window.__hzDone2 = true;
};
