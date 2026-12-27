/**
 * Test du codeur de #923, de diagnostic : des suites de gestes tirées au sort, par un vrai relais local, et ce que l'audit a fait corriger. Ses autres tests sont dans le harnais de l'auditeur,
 * `radier-923-harnais.test.ts`. Données et clés inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeDatasetKey, FormatRefused, groupStanding, keyAnnouncementText, memberList, needsNewInvitation, readKeyAnnouncement, relaySync, removeMembers, setRelayAddress, type LedgerStore } from '../src/index.js';
import { parTexte } from './entree-933-essai.js';
import { Cercle, accordes, cle, ecrire, entrer, entres, id, instance, lignes, radier, radies, rouvrir } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
let c: Cercle;
beforeEach(async () => (c = new Cercle((relais = await new RelaisDEssai().demarrer()))));
afterEach(() => relais.arreter());

/** Combien de suites de gestes ; plus, par l'environnement, pour chercher un défaut. */
const GRAINES = Number(process.env['GRAINES'] ?? 20);
const refuse = (err: unknown) => {
  if (!(err instanceof FormatRefused)) throw err;
};
const muet = () => (relais.avant = () => ({ code: 503 }));
const parle = () => delete relais.avant;

describe('[niveau 4] #923 · radier et couper, au relais', () => {
  /** B change la clé de son côté, et sa liste porte celui qu'X a fait entrer ; A, qui ne le connaît pas, radie X. */
  async function inconnu() {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    entrer(x, await instance('n'), 'appareil', 'Inconnu');
    await c.sync(x);
    await c.sync(b);
    changeDatasetKey(b);
    return { a, b, x };
  }

  it('17. l’inconnu écarté se nomme, par le relais, une seule fois', async () => {
    const { a, b, x } = await inconnu();
    await c.sync(b);
    radier(a, x);
    expect((await c.sync(a)).toApproveAgain).toEqual(['Inconnu']);
    expect((await c.sync(a)).toApproveAgain).toBeUndefined();
  });

  it('17. l’inconnu écarté se nomme, par texte', async () => {
    const { a, b, x } = await inconnu();
    radier(a, x);
    expect(await readKeyAnnouncement(a, await keyAnnouncementText(b))).toEqual({ outcome: 'followed', toApproveAgain: ['Inconnu'] });
    expect(entres(a)).toEqual(['a', 'b']);
  });

  it('17. l’inconnu écarté se nomme, par une nouvelle entrée', async () => {
    const { a, b, x } = await inconnu();
    await c.sync(b);
    radier(a, x);
    expect(await parTexte(b, a, {}, 'a')).toMatchObject({ accepted: true, toApproveAgain: ['Inconnu'] });
    expect(entres(a)).toEqual(['a', 'b']);
  });

  it('17. l’hôte qu’un radié avait fait entrer, et dont on vient de suivre l’invitation, reste', async () => {
    const [a, x] = (await c.groupe('a', 'x')) as [LedgerStore, LedgerStore];
    const n = await instance('n');
    entrer(x, n);
    setRelayAddress(n, relais.adresse);
    changeDatasetKey(n);
    radier(a, x);
    await parTexte(n, a, {}, 'a');
    expect([entres(a), radies(a)]).toEqual([['a', 'n'], [id(x)]]);
    expect(cle(a)).not.toBe(cle(n));
    await c.calmer(a, n);
    accordes(a, n);
  });

  it('20. un radié que la première annonce ignorait l’apprend de qui l’avait fait entrer', async () => {
    const [a, b] = (await c.groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const n = await instance('n');
    entrer(b, n);
    setRelayAddress(n, relais.adresse);
    radier(b, n);
    // A, qui ne sait rien de N, coupe le premier.
    changeDatasetKey(a);
    await c.sync(a);
    expect((await c.sync(n)).standing).toMatchObject({ status: 'waiting', name: 'b' });
    await c.sync(b);
    expect((await c.sync(n)).standing).toMatchObject({ status: 'removed', by: id(b), name: 'b' });
    expect(cle(n)).not.toBe(cle(b));
  });

  it('16, 22. la clé abandonnée se coupe au relais d’ici, même si l’autre salon était à un autre', async () => {
    const [a, b] = (await c.groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const ailleurs = await new RelaisDEssai().demarrer();
    try {
      changeDatasetKey(a);
      const abandonnee = cle(a);
      // A passe à un autre relais pendant que le premier se tait ; B coupe ensuite l'ancien salon.
      muet();
      await relaySync(a, { url: ailleurs.adresse });
      parle();
      changeDatasetKey(b);
      await c.sync(b);
      await relaySync(a, { url: ailleurs.adresse });
      expect(cle(a)).toBe(cle(b));
      expect([...ailleurs.salons.values()].filter((s) => s.ferme)).toHaveLength(1);
      expect(cle(a)).not.toBe(abandonnee);
    } finally {
      await ailleurs.arreter();
    }
  });

  it('au hasard : écritures, entrées, radiations, changements, annonces par texte, relais muet ; ceux qui restent finissent d’accord, et tout se calme', async () => {
    for (let g = 1; g <= GRAINES; g++) {
      let graine = g * 7919;
      const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
      relais.salons.clear();
      parle();
      const tous = await c.groupe('a', 'b', 'd', 'e');
      const dehors = new Set<string>();
      let k = 0;
      /** Les annonces données en texte, à lire plus tard, dans n'importe quel ordre. */
      const textes: string[] = [];
      const actif = (s: LedgerStore) => groupStanding(s)?.status !== 'removed';
      for (let i = 0; i < 30; i++) {
        const vivants = tous.filter(actif);
        const s = vivants[alea(vivants.length)]!;
        const appareil = memberList(s)!.members.find((m) => m.id === id(s))?.kind === 'appareil' && !['waiting', 'approve'].includes(groupStanding(s)?.status ?? '');
        const geste = alea(19);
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
        else if (geste === 16 && appareil && !needsNewInvitation(s)) await keyAnnouncementText(s).then((t) => textes.push(t), refuse);
        else if (geste > 16 && textes.length) await readKeyAnnouncement(s, textes[alea(textes.length)]!).catch(refuse);
        else if (geste === 15) tous[tous.indexOf(s)] = await rouvrir(s);
      }
      parle();
      for (let i = 0; i < 6; i++) for (const s of tous) await c.sync(s).catch((e: unknown) => expect.fail(`graine ${g} : ${String(e)}`));
      // Seuls peuvent rester à part, sans le savoir, ceux qu'un radié avait fait entrer sous une clé à lui, que personne d'autre n'a connue.
      let restent = tous.filter((s) => !groupStanding(s));
      for (let un: LedgerStore | undefined; (un = restent.find((s) => seul(s, restent))); ) restent = restent.filter((s) => s !== un);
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
      // Aucun appareil ne reste devant un salon fermé, puisque ici toute annonce vaut ; et qui attend la clé d'un membre l'a reçue, si celui-ci l'a.
      for (const s of tous) {
        const { status, by } = groupStanding(s) ?? {};
        const appareil = memberList(s)!.members.some((m) => m.id === id(s) && m.kind === 'appareil');
        expect([contexte, appareil && (status === 'closed' || (status === 'waiting' && restent.some((r) => id(r) === by)))]).toEqual([contexte, false]);
      }
    }
  }, 1_200_000);
});

/** Aucun de ceux qui ont une autre clé ne connaît cette instance, entrée de proche en proche par un membre qu'ils ont radié. */
function seul(s: LedgerStore, tous: LedgerStore[]): boolean {
  const autres = tous.filter((t) => cle(t) !== cle(s));
  const parUnRadie = (t: LedgerStore) => {
    const vus = new Set<string>();
    for (let i = id(s); !vus.has(i); i = memberList(s)!.members.find((m) => m.id === i)?.by ?? i) vus.add(i);
    return radies(t).some((r) => vus.has(r));
  };
  return autres.length > 0 && autres.every((t) => !memberList(t)!.members.some((m) => m.id === id(s)) && parUnRadie(t));
}
