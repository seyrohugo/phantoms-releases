// Calcul des dégâts d'un sort avec un stuff, sur une cible (Poutch ou monstre).
// Formule Dofus : jet × (100 + carac + puissance) / 100 + dommages fixes + dommages de l'élément (+ dommages critiques),
// puis % dommages aux sorts et % mêlée / distance, puis côté cible : (dégâts − résistance fixe) × (100 − résistance %) / 100.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StuffDamage = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // éléments dans l'ordre de la base : 0 neutre, 1 terre, 2 feu, 3 eau, 4 air
  const ELEM = [
    { name: 'Neutre', carac: 'force', dmg: 'dmgNeutre' },
    { name: 'Terre', carac: 'force', dmg: 'dmgTerre' },
    { name: 'Feu', carac: 'intelligence', dmg: 'dmgFeu' },
    { name: 'Eau', carac: 'chance', dmg: 'dmgEau' },
    { name: 'Air', carac: 'agilite', dmg: 'dmgAir' }
  ];

  // Cible d'entraînement : aucune résistance
  const POUTCH = { id: 0, name: 'Poutch', race: 'Entraînement', boss: 0, gfx: null, grades: [[200, 100000, [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]] };

  // Dégâts d'une ligne d'effet pour un jet donné, avant résistances
  function rawLine(roll, el, stats, crit, melee) {
    const E = ELEM[el] || ELEM[0];
    const carac = Math.max(0, stats[E.carac] || 0) + (stats.puissance || 0);
    let v = Math.floor(roll * (100 + carac) / 100) + (stats.dommages || 0) + (stats[E.dmg] || 0) + (crit ? (stats.dmgCrit || 0) : 0);
    v = Math.floor(v * (100 + (stats.dmgSorts || 0)) / 100);
    v = Math.floor(v * (100 + ((melee ? stats.dmgMelee : stats.dmgDistance) || 0)) / 100);
    return Math.max(0, v);
  }

  // Après les résistances de la cible (grade = [niveau, pv, res%[5], resFixe[5]])
  function onTarget(v, el, grade) {
    const pct = grade[2][el] || 0, fix = grade[3][el] || 0;
    return Math.max(0, Math.floor((v - fix) * (100 - pct) / 100));
  }

  // Un sort (un niveau du sort) sur une cible : min / max / moyenne, normal et critique, moyenne pondérée par le % critique
  function spellOn(level, stats, grade) {
    const melee = level.r && level.r[1] <= 1;
    const side = (lines, crit) => {
      let min = 0, max = 0, avg = 0, heal = 0;
      for (const [el, a, b, steal] of lines) {
        const lo = onTarget(rawLine(a, el, stats, crit, melee), el, grade);
        const hi = onTarget(rawLine(b, el, stats, crit, melee), el, grade);
        min += lo; max += hi; avg += (lo + hi) / 2;
        if (steal) heal += Math.floor((lo + hi) / 4);
      }
      return { min, max, avg, heal };
    };
    const normal = side(level.dmg, false);
    const crit = side(level.crit && level.crit.length ? level.crit : level.dmg, true);
    const pc = level.cc > 0 ? Math.min(100, level.cc + (stats.critique || 0)) : 0;
    const expected = normal.avg * (1 - pc / 100) + crit.avg * pc / 100;
    return { normal, crit, critChance: pc, expected, perAp: level.ap ? expected / level.ap : expected };
  }

  // Le niveau du sort accessible au niveau du personnage
  function levelFor(spell, charLevel) {
    let best = null;
    for (const l of spell.levels || []) if ((l.min || 1) <= charLevel && l.dmg && l.dmg.length) best = l;
    return best;
  }

  // Éléments touchés par un niveau de sort
  function elementsOf(level) { return [...new Set((level.dmg || []).map((x) => x[0]))]; }

  return { ELEM, POUTCH, rawLine, onTarget, spellOn, levelFor, elementsOf };
});
