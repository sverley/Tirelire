/** Les calculs d'ordre des automatismes d'un budget JSON (#761) : ce qui se déplace, et les clés de rang. */
import { describe, expect, it } from 'vitest';
import '../src/index.js';
import { clesDeRang, deplaces, placeChangee } from '../src/rang-automatismes.js';

describe('[niveau 4] #761 — les calculs d’ordre', () => {
  it('le moins possible d’identifiants déplacés', () => {
    expect([...deplaces(['a', 'b', 'c', 'd'], ['d', 'a', 'b', 'c'])]).toEqual(['d']);
    expect([...deplaces(['a', 'b', 'c'], ['x', 'a', 'c'])]).toEqual([]);
    expect(deplaces(['a', 'b', 'c'], ['c', 'b', 'a']).size).toBe(2);
    expect(placeChangee('a', ['a', 'b'], ['b', 'a'])).toBe(true);
    expect(placeChangee('a', ['a', 'b'], ['x', 'a', 'b'])).toBe(false);
  });
  it('toute liste, clés égales, étrangères ou collées comprises, prend des clés dans son ordre', () => {
    let graine = 7;
    const alea = (n: number) => (graine = (graine * 1103515245 + 12345) % 2147483648) % n;
    const possibles = ['a', 'a0', 'a00', 'b', 'h', 'hz', 'z', 'zz', 'Z', '0', 'é', undefined, undefined, undefined];
    for (let t = 0; t < 3000; t++) {
      const n = 1 + alea(8);
      const gardees = Array.from({ length: n }, () => possibles[alea(possibles.length)]).filter((x) => x !== undefined).sort().reverse() as string[];
      const liste = Array.from({ length: n }, (_, i) => ({ id: `i${9 - i}`, rank: undefined as string | undefined }));
      const places = liste.map((_, i) => i).sort(() => alea(3) - 1).slice(0, gardees.length).sort((a, b) => a - b);
      places.forEach((p, i) => (liste[p]!.rank = gardees[i]));
      const cles = clesDeRang(liste);
      const triee = [...liste].sort((x, y) => (cles.get(x.id)! < cles.get(y.id)! ? 1 : cles.get(x.id)! > cles.get(y.id)! ? -1 : y.id.localeCompare(x.id)));
      expect(triee.map((x) => x.id), JSON.stringify([liste, [...cles]])).toEqual(liste.map((x) => x.id));
    }
    const mille = clesDeRang(Array.from({ length: 1000 }, (_, i) => ({ id: `${i}` })));
    expect(Math.max(...[...mille.values()].map((k) => k.length))).toBeLessThan(8);
  });
});
