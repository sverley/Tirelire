// Harnais d'audit de #924, hors registre, au niveau 2 : ce que la copie oublie ou perd, et ce qui ne change pas sans groupe. Le reste est dans `assistant-924-harnais.test.ts`.
// Tests du codeur retenus par l'auditeur. Données et clés inventées (D84).
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche.
import { describe, expect, it } from 'vitest';
import { assistantChanges, planRollback, startGroup, type LedgerStore } from '../src/index.js';
import { sealMessage } from '../src/enveloppe.js';
import { exportBundle, receiveBundleFile } from '../src/sync.js';
import { bref, changees, copie, donner, groupe, idDe, now, passer } from './assistant-924-essai.js';
import { ecrire, entrer, instance } from './membres-932-essai.js';

type S = LedgerStore;
const quatre = async (qui: S, ...a: S[]) => {
  for (const s of a) await donner(qui, s);
};

describe('[niveau 2] #924 · ce que la copie oublie', () => {
  it('12. une entrée illisible se perd seule', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    ecrire(a, 'un');
    ecrire(a, 'deux');
    await quatre(a, x);
    ecrire(x, 'un', 'x1');
    ecrire(x, 'deux', 'x2');
    await donner(x, a);
    await donner(a, b, (m) => {
      const e = m.avant!.find((v) => v.id === 'un' && v.v)!;
      (e.v as Record<string, unknown>)['nature'] = 'inconnue';
      (m.avant as unknown[]).push(null, 3, { t: 'meta', id: 'x', hlc: '', v: null }, { t: 'categories', id: 'un', hlc: 'hier', v: null });
    });
    expect(bref(planRollback(b, { assistant: idDe(x) }))).toEqual({ remis: ['deux'], retires: [], restent: ['un lost'] });
  });

  it('13. 90 jours après avoir été remplacée, une version s’oublie ; reçue plus vieille, elle ne se garde pas', async () => {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [S, S, S];
    ecrire(a, 'un');
    await quatre(a, x);
    ecrire(x, 'un', 'x1');
    await donner(x, a);
    passer(50);
    ecrire(x, 'un', 'x2');
    await donner(x, a);
    passer(45);
    // « un » s'est oublié ; « x1 » reste, et n'est pas d'avant lui.
    expect(bref(planRollback(a, { assistant: idDe(x) })).restent).toEqual(['un lost']);
    const jour2 = changees(a, x)[0]!.day;
    expect(bref(planRollback(a, { assistant: idDe(x), since: jour2 })).remis).toEqual(['un']);
    await donner(a, b);
    expect(JSON.stringify(copie(b))).not.toContain('"un","nature"');
    expect(bref(planRollback(b, { assistant: idDe(x) })).restent).toEqual(['un lost']);
    passer(60);
    expect(bref(planRollback(a, { assistant: idDe(x), since: jour2 })).restent).toEqual(['un lost']);
  });

  it('29. sans assistant, aucune copie, et rien de neuf dans un paquet', async () => {
    const [a, b] = [await instance('a', now), await instance('b', now)];
    startGroup(a, 'a');
    entrer(a, b);
    ecrire(a, 'un');
    const m = exportBundle(a);
    expect(m).not.toHaveProperty('avant');
    await receiveBundleFile(b, JSON.stringify(await sealMessage(a, m)));
    expect(copie(b)).toEqual([]);
    expect(assistantChanges(b)).toEqual([]);
    expect(() => planRollback(b, { assistant: 'x' })).toThrow();
  });
});
