/**
 * Tests du codeur de #932 que son harnais ne retient pas : la clé changée dans un groupe, l'auteur devenu connu, un nom donné à
 * l'appel, et un tirage au hasard.
 * Données et clés inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { changeDatasetKey, depositsDue, instanceIdentity, makeBundleFile, memberList, nextDeposit, receiveBundleFile, relaySync, type LedgerStore } from '../src/index.js';
import { direct, ecrire, entrer, groupe, instance, lignes, noms, restaurer, SalonFerme } from './membres-932-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

const fichier = async (s: LedgerStore) => (await makeBundleFile(s)).text;

describe('[niveau 4] #932 · l’échange entier', () => {
  it('la clé changée : l’annonce est signée, le nouveau salon reçoit la liste avec tout l’état', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const relais = await new RelaisDEssai().demarrer();
    try {
      for (const s of [a, b, a]) await relaySync(s, { url: relais.adresse });
      changeDatasetKey(a);
      await relaySync(a, { url: relais.adresse });
      expect((await relaySync(b, { url: relais.adresse })).keyReplaced).toBe(true);
      expect(relais.requetes.filter((r) => r.corps).every((r) => r.corps!.envelope['v'] === 2)).toBe(true);
    } finally {
      await relais.arreter();
    }
  });

  for (const voie of ['direct', 'fichier'])
    it(`17. l’auteur devenu connu d’abord ici ou au relais : un échange ${voie} avec qui n’a pas ses lignes n’éteint pas la demande`, async () => {
      for (const appris of ['ici', 'au relais']) {
        const [b, d, e] = (await groupe('b', 'd', 'e')) as [LedgerStore, LedgerStore, LedgerStore];
        const salon = new SalonFerme();
        await salon.calmer(b, d, e);
        const c = await instance('c');
        entrer(e, c);
        ecrire(c, 'de c');
        await salon.synchroniser(c);
        await salon.synchroniser(b);
        if (appris === 'ici') entrer(b, c);
        else {
          salon.expirer();
          await salon.deposer(e);
          await salon.lire(b); // rien n'est encore déposé
        }
        expect(noms(b)).toEqual([]);
        if (voie === 'direct') for (const r of await direct(d, b)) expect(r.status).toBe('fulfilled');
        else await receiveBundleFile(b, await fichier(d));
        expect(depositsDue(b, salon.room).request).toBe(true);
        await salon.calmer(b, c);
        expect([appris, noms(b)]).toEqual([appris, ['de c']]);
      }
    });

  it('17. la réponse d’un autre salon n’éteint pas la demande à faire dans celui où l’auteur a déposé', async () => {
    const [b, d] = (await groupe('b', 'd')) as [LedgerStore, LedgerStore];
    const [ici, ailleurs] = [new SalonFerme(), new SalonFerme('https://ailleurs.exemple.fr/r/essai')];
    await ici.calmer(b, d);
    const c = await instance('c');
    entrer(d, c);
    ecrire(c, 'de c');
    await ici.calmer(b, c);
    await ailleurs.calmer(b, d);
    expect([noms(b), memberList(b)]).toEqual([[], memberList(d)]);
    await ici.calmer(b, c);
    expect(noms(b)).toEqual(['de c']);
    await ailleurs.calmer(b, d); // b y porte ce qu'il vient d'apprendre
    for (const s of [ici, ailleurs]) expect(await s.calmer(b, c, d).then(() => s.calmer(b, c, d))).toBe(1);
  });

  it('15. un nom neuf donné à l’appel s’annonce comme il se dépose', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const salon = new SalonFerme();
    await salon.calmer(a, b);
    expect(depositsDue(a, salon.room, 'neuf')).toEqual({ rows: 0, request: false, members: true });
    expect(nextDeposit(a, 'neuf')?.message.type).toBe('lignes');
  });

  it('au hasard : entrées, écritures, restaurations, expirations, salon vidé, deux relais, directs et fichiers ; tout converge et se calme', async () => {
    for (let g = 1; g <= 15; g++) {
      let graine = g * 7919;
      const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
      const un = <T>(xs: readonly T[]) => xs[alea(xs.length)]!;
      const salons = [new SalonFerme(), new SalonFerme('https://ailleurs.exemple.fr/r/essai')];
      const tous = await groupe('a', 'b');
      const attendu = new Set<string>();
      let k = 0;
      for (let i = 0; i < 40; i++) {
        const j = alea(tous.length);
        const s = tous[j]!;
        const assistant = memberList(s)!.members.find((m) => m.id === instanceIdentity(s).id)!.kind === 'assistant';
        const geste = alea(14);
        if (geste < 4) {
          attendu.add(`l${k}`);
          ecrire(s, `l${k++}`);
        } else if (geste < 9) await salons[alea(4) ? 0 : 1]!.synchroniser(s);
        else if (geste === 9 && tous.length < 5 && !assistant) {
          const neuf = await instance(`n${k++}`);
          entrer(s, neuf, un(['appareil', 'assistant']));
          tous.push(neuf);
        } else if (geste === 10) await direct(s, un(tous.filter((x) => x !== s)));
        else if (geste === 11) await receiveBundleFile(un(tous.filter((x) => x !== s)), await fichier(s)).catch((e: { reason?: string }) => expect(e.reason).toBe('inconnu'));
        else if (geste === 12 && !assistant) tous[j] = await restaurer(s, s.export(), `r${k++}`);
        else if (geste === 13) (alea(3) ? un(salons).expirer(un(salons).latest) : un(salons).vider());
      }
      await salons[0]!.calmer(...tous);
      for (const s of tous) {
        expect(noms(s), `graine ${g}`).toEqual([...attendu].sort());
        expect(lignes(s), `graine ${g}`).toEqual(lignes(tous[0]!));
        expect(memberList(s), `graine ${g}`).toEqual(memberList(tous[0]!));
      }
      await salons[0]!.calmer(...tous);
    }
  }, 120_000);
});
