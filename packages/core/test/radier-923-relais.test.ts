/**
 * Test du codeur de #923, de diagnostic : des suites de gestes tirées au sort, par un vrai relais local. Ses autres tests sont dans le harnais de l'auditeur,
 * `radier-923-harnais.test.ts`. Données et clés inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeDatasetKey, groupStanding, memberList, needsNewInvitation, removeMembers, type LedgerStore } from '../src/index.js';
import { Cercle, cle, ecrire, entrer, id, instance, lignes, radies, rouvrir } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
let c: Cercle;
beforeEach(async () => (c = new Cercle((relais = await new RelaisDEssai().demarrer()))));
afterEach(() => relais.arreter());

const muet = () => (relais.avant = () => ({ code: 503 }));
const parle = () => delete relais.avant;

describe('[niveau 4] #923 · radier et couper, au relais', () => {
  it('au hasard : écritures, entrées, radiations, changements, relais muet ; ceux qui restent finissent d’accord, et tout se calme', async () => {
    for (let g = 1; g <= 20; g++) {
      let graine = g * 7919;
      const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
      relais.salons.clear();
      parle();
      const tous = await c.groupe('a', 'b', 'd', 'e');
      const dehors = new Set<string>();
      let k = 0;
      const actif = (s: LedgerStore) => groupStanding(s)?.status !== 'removed';
      for (let i = 0; i < 30; i++) {
        const vivants = tous.filter(actif);
        const s = vivants[alea(vivants.length)]!;
        const appareil = memberList(s)!.members.find((m) => m.id === id(s))?.kind === 'appareil' && !['waiting', 'approve'].includes(groupStanding(s)?.status ?? '');
        const geste = alea(16);
        if (geste < 3) ecrire(s, `l${k++}`);
        else if (geste < 11) await c.sync(s).catch(() => undefined);
        else if (geste === 11 && tous.length < 8 && appareil && !needsNewInvitation(s)) {
          const neuf = await instance(`n${k++}`);
          entrer(s, neuf, alea(3) ? 'appareil' : 'assistant');
          neuf.joinDataset(s.datasetId, cle(s));
          neuf.setLocal('relay_address', relais.adresse);
          ecrire(neuf, `de ${neuf.siteId}`);
          tous.push(neuf);
        } else if (geste === 12 && appareil) changeDatasetKey(s);
        else if (geste === 13 && appareil && alea(2)) {
          const cible = memberList(s)!.members.filter((m) => m.id !== id(s))[alea(3)];
          if (cible) (removeMembers(s, [cible.id]), dehors.add(cible.id));
        } else if (geste === 14) (alea(2) ? muet() : parle());
        else if (geste === 15) tous[tous.indexOf(s)] = await rouvrir(s);
      }
      parle();
      for (let i = 0; i < 6; i++) for (const s of tous) await c.sync(s).catch((e: unknown) => expect.fail(`graine ${g} : ${String(e)}`));
      // Seul peut rester à part, sans le savoir, celui qu'un radié avait fait entrer sous une clé à lui, que personne d'autre n'a connue.
      const restent = tous.filter((s) => !groupStanding(s) && !seul(s, tous));
      const contexte = `graine ${g} : ${tous.map((s) => `${s.siteId}=${groupStanding(s)?.status ?? 'ok'}`).join(' ')}`;
      expect(restent.length, contexte).toBeGreaterThan(0);
      for (const s of restent) {
        expect([contexte, cle(s)]).toEqual([contexte, cle(restent[0]!)]);
        expect(lignes(s), contexte).toEqual(lignes(restent[0]!));
        expect(memberList(s), contexte).toEqual(memberList(restent[0]!));
        for (const m of memberList(s)!.members) expect(radies(s), contexte).not.toContain(m.id);
      }
      // Plus rien ne bouge.
      const avant = cle(restent[0]!);
      relais.requetes = [];
      for (const s of restent) await c.sync(s);
      expect([contexte, cle(restent[0]!), relais.requetes.filter((r) => r.methode !== 'GET').length]).toEqual([contexte, avant, 0]);
      // Qui n'est pas radié, et l'ignore encore, dit ce qu'il attend.
      for (const s of tous) if (groupStanding(s)) expect(groupStanding(s)!.text, contexte).toMatch(/radié|invitation/);
    }
  }, 240_000);
});

/** Aucun de ceux qui ont une autre clé ne connaît cette instance, entrée de proche en proche par un membre qu'ils ont radié. */
function seul(s: LedgerStore, tous: LedgerStore[]): boolean {
  const autres = tous.filter((t) => !groupStanding(t) && cle(t) !== cle(s));
  const parUnRadie = (t: LedgerStore) => {
    const vus = new Set<string>();
    for (let i = id(s); !vus.has(i); i = memberList(s)!.members.find((m) => m.id === i)?.by ?? i) vus.add(i);
    return radies(t).some((r) => vus.has(r));
  };
  return autres.length > 0 && autres.every((t) => !memberList(t)!.members.some((m) => m.id === id(s)) && parUnRadie(t));
}
