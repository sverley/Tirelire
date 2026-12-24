// Harnais d'audit de #741 : niveaux 0 et 1, cité en entier par le registre (I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; hors registre, au niveau 2 : `-741-coeur-harnais.test.ts`, à
// côté, et l'écran dans `apps/web/test/donnees-demandees-741-ecran-harnais.test.ts`.
/** #741 : un trou se comble par le relais seul, sans boucle ; un fichier restauré ou ouvert ailleurs est une nouvelle instance, et ne perd rien. */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { awaitingRest, exportBundle, exportBundleFor, fixedShare, importBundle, instanceApresRemplacement, lastDepositRead, LedgerStore, memoryTransportPair, openMessage, runSync, type SyncMessage } from '../src/index.js';
import { CLE, dansSonJeu } from './jeu-d-essai.js';
import { direct, ecrire, etat, hote, invite, lignes, nomDe, ouvrir, restaurer, Salon, types, unTrou, voyage } from './salon-d-essai.js';

const SQL = await initSqlJs();

describe('[niveau 0] I8 · #741 · 3 à 6. rien ne s’écrit à moitié, et un trou se comble', () => {
  it('en attente : rien ne s’en écrit ni ne s’en apprend, l’horloge non plus', async () => {
    const { salon, b } = await unTrou();
    const avant = etat(b);
    const lu = salon.lire(b);
    expect([lu.bundles, lu.applied]).toEqual([1, 0]);
    expect(etat(b)).toEqual(avant);
  });

  it.each(['direct', 'fichier'])('ce qui attend ne s’oublie pas : interrompue avant de demander, puis un échange (%s) avec une instance qui ne l’a pas non plus', async (voie) => {
    const { salon, a, b } = await unTrou();
    const c = await invite(a, 'c');
    salon.lire(b); // « suite » attend, « perdu » manque ; la demande n’est pas encore déposée
    if (voie === 'direct') await direct(b, c);
    else importBundle(b, voyage(exportBundle(c)));
    for (const s of [b, a, b]) salon.synchroniser(s);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('un trou se comble par le relais seul', () => unTrouSeComble());

  it('[niveau 1] C, qui a lu tous les dépôts d’A, répond à sa place', async () => {
    const salon = new Salon();
    const a = await hote('a');
    const [b, c] = [await invite(a, 'b'), await invite(a, 'c')];
    ecrire(a, 'un');
    for (const s of [a, b, c, a, b, c]) salon.synchroniser(s);
    ecrire(a, 'perdu');
    salon.synchroniser(a);
    salon.lire(c); // C l'a lu avant qu'il manque
    salon.perdreLeDernier();
    expect(types(salon.deposer(c))).toEqual(['lignes']); // C le redit, et ce dépôt manque aussi
    salon.perdreLeDernier();
    ecrire(a, 'suite');
    salon.synchroniser(a);
    expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
    expect(types(salon.synchroniser(c).deposes)).toEqual(['lignes', 'lignes']); // la suite, puis sa réponse
    salon.synchroniser(b);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('chacun demande et l’autre répond de ce que la demande sait ; aucun n’aboutit si la réponse n’arrive pas, et l’échange suivant reprend', async () => {
    const a = await hote('a');
    ecrire(a, 'un');
    const b = await invite(a, 'b');
    const vus: SyncMessage[] = [];
    const [x, y] = memoryTransportPair();
    const espion = { ...x, send: async (e: Parameters<typeof x.send>[0]) => (vus.push((await openMessage(a, e)) as SyncMessage), x.send(e)) };
    await Promise.all([runSync(a, espion), runSync(b, y)]);
    expect(vus.map((m) => m.type)).toEqual(['demande', 'lignes', 'bye']);
    expect(vus[1]).toMatchObject({ base: {}, knowledge: a.getKnowledge() });
    // Rien à échanger : l'échange aboutit de même.
    expect((await direct(a, b)).map((r) => [r.sent, r.received])).toEqual([[0, 0], [0, 0]]);

    // Les lignes de A se perdent en route : ni l'un ni l'autre n'annonce « Synchronisé ».
    ecrire(a, 'deux');
    ecrire(b, 'de-b');
    const avant = etat(b);
    const [u, v] = memoryTransportPair();
    const coupe = { ...u, send: async (e: Parameters<typeof u.send>[0]) => (((await openMessage(a, e)) as SyncMessage).type === 'lignes' ? undefined : u.send(e)) };
    const rendus = await Promise.allSettled([runSync(a, coupe, { timeoutMs: 300 }), runSync(b, v, { timeoutMs: 300 })]);
    expect(rendus.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(etat(b)).toEqual(avant);
    await direct(a, b);
    expect(lignes(b)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toEqual(['de-b', 'deux', 'un']);
  });

  it('un paquet qui suppose connu ce qu’on n’a pas se refuse, sans rien écrire, et dit quoi demander ; un paquet de toutes les données passe', async () => {
    const a = await hote('a');
    ecrire(a, 'un');
    const b = await invite(a, 'b');
    const c = await invite(a, 'c');
    importBundle(b, exportBundle(a));
    importBundle(a, exportBundle(b));
    ecrire(a, 'deux');
    const pourB = voyage(exportBundleFor(a, 'b'));
    expect(pourB.rows).toHaveLength(1);
    const avant = etat(c);
    expect(() => importBundle(c, pourB)).toThrow(/Rien n’a été écrit\. Demandez à l’autre appareil un paquet de toutes les données/);
    expect(etat(c)).toEqual(avant);
    expect(c.listPeers()).toEqual([]);
    importBundle(b, pourB);
    importBundle(c, exportBundle(a));
    for (const s of [b, c]) expect(lignes(s)).toEqual(lignes(a));
  });
});

async function unTrouSeComble(sansBase = false): Promise<void> {
  const { salon, a, b } = await unTrou(true, sansBase);
  expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
  expect([nomDe(b, 'perdu'), nomDe(b, 'suite'), awaitingRest(b)]).toEqual([undefined, undefined, true]);
  expect(types(salon.synchroniser(b).deposes)).toEqual([]); // personne n'a encore pu répondre
  const reponse = salon.synchroniser(a).deposes;
  expect(reponse).toEqual([expect.objectContaining({ type: 'lignes', base: b.getKnowledge(), knowledge: a.getKnowledge() })]);
  salon.synchroniser(b);
  expect(lignes(b)).toEqual(lignes(a));
  expect(awaitingRest(b)).toBe(false);
}

/** Un générateur à graine (mulberry32). */
function hasard(graine: number) {
  let t = graine;
  return (n: number) => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return Math.floor((((r ^ (r >>> 14)) >>> 0) / 4294967296) * n);
  };
}

/** Une suite au hasard d'écritures, d'échanges, de pertes, d'interruptions et de restaurations, puis le retour au calme. */
async function suite(graine: number, restaurations: boolean): Promise<string | undefined> {
  const n = hasard(graine);
  const journal: string[] = [];
  let heure = Date.UTC(2027, 0, 1);
  const now = () => (heure += 1000);
  const salon = new Salon();
  const s = [await hote('a', now)];
  ecrire(s[0]!, 'c0');
  s[0]!.upsert('operations', { id: 'op', accountId: 'acc-principal', date: '2027-01-01', label: 'Courses', amount: -100000, state: 'untreated', origin: 'manual', normalizedLabel: '' });
  s.push(await invite(s[0]!, 'b', now), await invite(s[0]!, 'c', now));
  const copies: Uint8Array[][] = s.map((x) => [x.export()]);
  let v = 0;
  const ecriture = (i: number) => {
    // Une ventilation, qui se fusionne entière (#568) : ses parts d'avant retirées, une ou deux neuves.
    const o = s[i]!;
    if (n(4) === 0 && o.load().operations.length) {
      o.toutOuRien(() => {
        for (const p of o.load().subOperations.filter((x) => !x.deletedAt)) o.remove('subOperations', p.id);
        for (let k = 0; k <= n(2); k++) o.upsert('subOperations', { id: `p${n(6)}`, operationId: 'op', share: fixedShare(++v) });
      });
      return 'une ventilation';
    }
    const id = `c${n(4)}`;
    const c = s[i]!.load().categories.find((x) => x.id === id && !x.deletedAt);
    if (c && n(5) === 0) s[i]!.remove('categories', id);
    else ecrire(s[i]!, id, `v${++v}`);
    return id;
  };
  try {
    for (let k = 0; k < 25; k++) {
      const i = n(3);
      const geste = n(restaurations ? 12 : 10);
      if (geste < 3) journal.push(`${i} écrit ${ecriture(i)}`);
      else if (geste < 6) {
        journal.push(`${i} synchronise`);
        salon.synchroniser(s[i]!);
      } else if (geste === 6) {
        const auPlus = n(2);
        journal.push(`${i} s’interrompt après ${auPlus} dépôt(s)`);
        salon.lire(s[i]!);
        salon.deposer(s[i]!, auPlus);
      } else if (geste < 9) {
        if (!salon.depots.length) continue;
        const [d] = salon.depots.splice(Math.max(0, salon.depots.length - 1 - n(3)), 1);
        journal.push(`dépôt ${d!.id} perdu (${d!.site}, ${d!.message.type})`);
      } else if (geste === 9) {
        const j = (i + 1 + n(2)) % 3;
        journal.push(`${i} et ${j} en direct`);
        await direct(s[i]!, s[j]!);
      } else if (geste === 10) {
        journal.push(`${i} se sauvegarde`);
        copies[i]!.push(s[i]!.export());
      } else {
        const c = copies[i]!;
        journal.push(`${i} restaure`);
        s[i] = await restaurer(s[i]!, c[n(c.length)]!, now);
      }
    }
    // Un dernier dépôt perdu que rien ne suit ne se voit pas (#673) : chacune en fait suivre un.
    s.forEach((x, i) => ecrire(x, `fin-${i}`, String(++v)));
    let tours = 0;
    for (let deposes = 1; deposes; tours++) {
      if (tours > 6) return `graine ${graine} : pas de calme en 6 synchronisations de chacune\n${journal.join('\n')}`;
      deposes = s.reduce((t, x) => t + salon.synchroniser(x).deposes.length, 0);
    }
    const etats = s.map((x) => JSON.stringify([lignes(x), Object.entries(x.getKnowledge()).sort()]));
    if (new Set(etats).size !== 1) return `graine ${graine} : états différents\n${journal.join('\n')}\n${etats.join('\n')}`;
    if (s.some(awaitingRest)) return `graine ${graine} : une demande reste sans réponse\n${journal.join('\n')}`;
    return undefined;
  } finally {
    for (const x of s) x.close();
  }
}

describe('[niveau 1] #741 · 9. sans boucle', () => {
  it('trois instances, des dépôts perdus, des demandes simultanées, avec et sans restaurations : le même état, puis plus rien', async () => {
    const depart = Number(process.env['GRAINE'] ?? 1);
    const combien = Number(process.env['SUITES'] ?? 120);
    const echecs: string[] = [];
    for (let g = depart; g < depart + combien && echecs.length < 3; g++) {
      const e = await suite(g, g % 2 === 0);
      if (e) echecs.push(e);
    }
    expect(echecs.join('\n\n')).toBe('');
  }, 600_000);
});

describe('[niveau 0] I8 · #741 · 10 à 14. un fichier ouvert ailleurs, ou restauré', () => {
  it('[niveau 1] une nouvelle instance : ce qu’elle garde, ce qu’elle oublie, et des écritures après toutes celles de l’appareil', async () => {
    const { salon, a, b } = await unTrou(false);
    const copie = b.export();
    b.setLocal('nom_appareil', 'Tablette');
    b.setLocal('relay_address', 'https://relais.exemple.invalid');
    ecrire(b, 'apres');
    salon.synchroniser(b);
    const r = await restaurer(b, copie, () => 0); // et l'heure de l'appareil recule
    expect(r.siteId).not.toBe('b');
    expect(r.getKnowledge()).toEqual((await ouvrir(copie)).getKnowledge());
    expect([r.getLocal('nom_appareil'), r.getLocal('relay_address'), r.getLocal('dataset_key'), r.listPeers().map((p) => p.site)]).toEqual(['Tablette', 'https://relais.exemple.invalid', CLE, ['a']]);
    expect([lastDepositRead(r), r.getLocal('relay_pushed')]).toEqual([0, undefined]);
    ecrire(r, 'neuve');
    expect(r.getKnowledge()[r.siteId]! > b.getKnowledge()['b']!).toBe(true);
    expect((await LedgerStore.create({ sqlJs: SQL, bytes: r.export(), instance: r.instanceState() })).siteId).toBe(r.siteId);
    expect(a.siteId).toBe('a');
  });

  it.each([true, false])('la ligne manquante finit par arriver : le fichier ouvert ailleurs, ou restauré (une suite : %s)', async (suite) => {
    for (const comment of ['ailleurs', 'restauré', 'direct', 'fichier'] as const) {
      const { salon, a, b } = await unTrou(suite);
      salon.lire(b);
      const d = comment === 'ailleurs' ? dansSonJeu(await ouvrir(b.export())) : await restaurer(b, b.export());
      if (comment === 'direct') await direct(a, d);
      else if (comment === 'fichier') importBundle(d, exportBundle(a));
      else for (const s of [d, a, d]) salon.synchroniser(s);
      expect(nomDe(d, 'perdu'), comment).toBe('perdu');
      expect(lignes(d), comment).toEqual(lignes(a));
    }
  });

  it('restaurer ne perd rien : ce que les autres ont, ce qu’elle avait écrit après la sauvegarde, et ses nouvelles écritures', () => restaurerNePerdRien());

  it('[niveau 1] pas de faux conflit après une restauration ; un vrai se montre', async () => {
    for (const modifiee of [false, true]) {
      const { salon, a, b } = await unTrou(false);
      const copie = b.export();
      if (modifiee) {
        ecrire(a, 'un', 'par A');
        salon.synchroniser(a);
      }
      const r = await restaurer(b, copie);
      ecrire(r, 'un', 'par B');
      const conflits = [r, a, r, a].flatMap((s) => salon.synchroniser(s).conflicts);
      expect(conflits.map((c) => [c.rowId, c.kept.v['name'], c.discarded.v['name']])).toEqual(modifiee ? [['un', 'par B', 'par A']] : []);
      expect(lignes(r)).toEqual(lignes(a));
    }
  });

  it('[niveau 1] un seul appareil, perdu : sa sauvegarde ouverte sur un neuf, qui en invite un second', async () => {
    const perdu = await LedgerStore.create({ sqlJs: SQL });
    for (const c of ['x', 'y', 'z']) ecrire(perdu, c);
    const neuf = await ouvrir(perdu.export());
    neuf.setLocal('dataset_key', CLE);
    const second = await invite(neuf, 'second');
    const salon = new Salon();
    for (const s of [neuf, second, neuf, second]) salon.synchroniser(s);
    expect([...salon.synchroniser(neuf).deposes, ...salon.synchroniser(second).deposes]).toEqual([]);
    ecrire(second, 'x', 'X');
    const conflits = [second, neuf].flatMap((s) => salon.synchroniser(s).conflicts);
    ecrire(neuf, 'x', 'XX');
    conflits.push(...[neuf, second].flatMap((s) => salon.synchroniser(s).conflicts));
    expect(conflits).toEqual([]);
    expect(lignes(second)).toEqual(lignes(neuf));
    for (const s of [neuf, second]) salon.synchroniser(s);
    expect([...salon.synchroniser(neuf).deposes, ...salon.synchroniser(second).deposes]).toEqual([]);
  });
});

async function restaurerNePerdRien(memeIdentite = false): Promise<void> {
  const { salon, a, b } = await unTrou(false);
  const copie = b.export();
  ecrire(b, 'apres-la-sauvegarde');
  for (const s of [b, a]) salon.synchroniser(s);
  const r = memeIdentite ? await ouvrir(copie, instanceApresRemplacement(b.instanceState(), b.siteId)) : await restaurer(b, copie);
  ecrire(r, 'neuve');
  for (const s of [r, a, r, a]) salon.synchroniser(s);
  expect(lignes(r)).toEqual(lignes(a));
  expect(lignes(a).map((l) => l.id)).toEqual(['apres-la-sauvegarde', 'neuve', 'perdu', 'un']);
}

describe('[niveau 1] I8 · #741 · témoins rouges', () => {
  it.fails('témoin rouge · un paquet qui suppose connu ce qu’on n’a pas, et s’écrit quand même', () => unTrouSeComble(true));
  it.fails('témoin rouge · une sauvegarde restaurée sous l’identité d’avant', () => restaurerNePerdRien(true));
});
