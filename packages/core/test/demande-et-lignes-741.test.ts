/**
 * #741 : une instance dit ce qu'elle sait et demande le reste. Le salon du relais est ici une liste en
 * mémoire : les règles se jouent sans réseau, les messages passant par leur JSON.
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  awaitingRest,
  exportBundle,
  exportBundleFor,
  fixedShare,
  FORMAT_VERSION,
  importBundle,
  instanceApresRemplacement,
  lastDepositRead,
  LedgerStore,
  memoryTransportPair,
  nextDeposit,
  openMessage,
  receiveDeposits,
  requestRest,
  runSync,
  sealMessage,
  type DataMessage,
  type InstanceState,
  type StateBundle,
  type SyncMessage,
} from '../src/index.js';
import { CLE, dansSonJeu, rejoint } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const voyage = <T>(m: T) => JSON.parse(JSON.stringify(m)) as T;
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const ecrire = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
const nomDe = (s: LedgerStore, id: string) => s.load().categories.find((c) => c.id === id)?.name;
/** Tout ce qu'un refus ou une attente laisse tel quel dans le fichier et dans ce que l'instance sait. */
const etat = (s: LedgerStore) => ({ octets: Buffer.from(s.export()).toString('base64'), savoir: s.getKnowledge(), horloge: s.instanceState().lastHlc });

/** Une première instance, qui a la clé de son jeu sans avoir à demander quoi que ce soit : elle invite. */
async function hote(siteId: string, now?: () => number): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId, ...(now ? { now } : {}) });
  s.setLocal('dataset_key', CLE);
  return s;
}
const invite = async (h: LedgerStore, siteId: string, now?: () => number) => rejoint(h, await LedgerStore.create({ sqlJs: SQL, siteId, ...(now ? { now } : {}) }));
const ouvrir = (bytes: Uint8Array, instance?: InstanceState, now?: () => number) => LedgerStore.create({ sqlJs: SQL, bytes, verifier: true, ...(instance ? { instance } : {}), ...(now ? { now } : {}) });
/** Une sauvegarde remise à la place des données de `s`, sur le même appareil. */
const restaurer = (s: LedgerStore, sauvegarde: Uint8Array, now?: () => number) => ouvrir(sauvegarde, instanceApresRemplacement(s.instanceState()), now);

class Salon {
  depots: Array<{ id: number; site: string; message: DataMessage }> = [];
  dernier = 0;

  lire(s: LedgerStore) {
    return receiveDeposits(s, this.depots.filter((d) => d.site !== s.siteId && d.id > lastDepositRead(s)).map((d) => ({ id: d.id, message: voyage(d.message) })));
  }
  /** Rend les messages déposés ; `auPlus` : la synchronisation s'interrompt après autant de dépôts. */
  deposer(s: LedgerStore, auPlus = 50): DataMessage[] {
    const faits: DataMessage[] = [];
    while (faits.length < auPlus) {
      const d = nextDeposit(s);
      if (!d) return faits;
      faits.push(voyage(d.message));
      this.depots.push({ id: ++this.dernier, site: s.siteId, message: voyage(d.message) });
      d.accepted(this.dernier);
    }
    if (auPlus >= 50) throw new Error('les dépôts ne s’arrêtent pas');
    return faits;
  }
  synchroniser(s: LedgerStore) {
    const lu = this.lire(s);
    return { ...lu, deposes: this.deposer(s) };
  }
  /** Le dernier dépôt manque à qui ne l'a pas encore lu. */
  perdreLeDernier() {
    this.depots.pop();
  }
}
const types = (ms: DataMessage[]) => ms.map((m) => m.type);

async function direct(a: LedgerStore, b: LedgerStore) {
  const [x, y] = memoryTransportPair();
  return Promise.all([runSync(a, x), runSync(b, y)]);
}

/** A et B reliées et au calme ; puis A écrit `perdu`, dont le dépôt manque, et `suite`. */
async function unTrou(suite = true) {
  const salon = new Salon();
  const a = await hote('a');
  ecrire(a, 'un');
  const b = await invite(a, 'b');
  for (const s of [a, b, a, b]) salon.synchroniser(s);
  expect(salon.synchroniser(a).deposes).toEqual([]);
  ecrire(a, 'perdu');
  salon.synchroniser(a);
  salon.perdreLeDernier();
  if (suite) {
    ecrire(a, 'suite');
    salon.synchroniser(a);
  }
  return { salon, a, b };
}

describe('[niveau 4] #741 · 1 et 2. les messages', () => {
  it('l’en-tête, un champ inconnu ignoré, et ce qui se refuse sans rien écrire', async () => {
    const a = await hote('a');
    ecrire(a, 'un');
    const b = await invite(a, 'b');
    const p = voyage(exportBundle(a, undefined, 'Téléphone'));
    expect(Object.keys(p).sort()).toEqual(['base', 'dataset', 'format', 'knowledge', 'min', 'name', 'rows', 'sentAt', 'site', 'type', 'version']);
    expect(p).toMatchObject({ format: 'tirelire-etat', version: FORMAT_VERSION, min: FORMAT_VERSION, type: 'lignes', base: {} });
    const avant = etat(b);
    const { min: _, ...sansMin } = p;
    const refus: Array<[string, unknown, RegExp]> = [
      ['min trop grand', { ...p, version: FORMAT_VERSION + 2, min: FORMAT_VERSION + 1 }, /plus récente.*mettez à jour Tirelire sur cet appareil/],
      ['version plus ancienne', { ...p, version: FORMAT_VERSION - 1, min: FORMAT_VERSION - 1 }, /antérieure.*sur l’autre appareil/],
      ['un paquet de #740', { ...sansMin, type: 'paquet' }, /antérieure.*sur l’autre appareil/],
      ['un ancien type', { ...p, type: 'changes' }, /complet/],
      ['une demande par fichier', { ...p, type: 'demande' }, /complet/],
      ['un savoir illisible', { ...p, knowledge: { a: 'x' } }, /complet/],
      ['une horloge d’une autre instance', { ...p, base: { z: p.knowledge['a'] } }, /complet/],
    ];
    for (const [nom, m, dit] of refus) {
      expect(() => importBundle(b, m as StateBundle), nom).toThrow(dit);
      expect(() => receiveDeposits(b, [{ id: 1, message: p }, { id: 2, message: nom.startsWith('une demande') ? { ...p, type: 'demande', knowledge: 3 } : m }]), nom).toThrow(dit);
      expect(etat(b), nom).toEqual(avant);
    }
    // Une version plus récente qu'on sait lire, avec un champ de plus.
    expect(importBundle(b, { ...p, version: FORMAT_VERSION + 1, inconnu: 1 } as never).applied).toBe(1);
  });
});

describe('[niveau 4] #741 · 3. en direct', () => {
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

  it('un message d’avant ces messages se refuse en le disant à l’autre', async () => {
    const a = await hote('a');
    const [x, y] = memoryTransportPair();
    const recus: SyncMessage[] = [];
    y.onMessage((e) => void openMessage(a, e).then((m) => recus.push(m as SyncMessage)));
    const rendu = runSync(a, x).catch((e: Error) => e.message);
    await y.send(await sealMessage(a, { format: 'tirelire-etat', version: FORMAT_VERSION, dataset: a.datasetId, site: 'b', type: 'hello', knowledge: {} }));
    expect(await rendu).toMatch(/version antérieure/);
    await expect.poll(() => recus.at(-1)).toMatchObject({ type: 'bye', refused: expect.stringMatching(/version antérieure/) });
  });
});

describe('[niveau 4] #741 · 4. par fichier', () => {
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

describe('[niveau 4] #741 · 5 à 8. recevoir, demander, répondre', () => {
  it('couvert, ou en attente : lus ensemble, un paquet que les autres rendent applicable s’applique, quel que soit l’ordre', async () => {
    const a = await hote('a');
    const b = await invite(a, 'b');
    ecrire(a, 'un');
    const p1 = voyage(exportBundle(a));
    const k1 = a.getKnowledge();
    ecrire(a, 'deux');
    const p2 = voyage(exportBundle(a, k1));
    expect(receiveDeposits(b, [{ id: 1, message: p2 }, { id: 2, message: p1 }]).applied).toBe(2);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('en attente : rien ne s’en écrit ni ne s’en apprend, l’horloge non plus', async () => {
    const { salon, b } = await unTrou();
    const avant = etat(b);
    const lu = salon.lire(b);
    expect([lu.bundles, lu.applied]).toEqual([1, 0]);
    expect(etat(b)).toEqual(avant);
  });

  it('ce qui attend sans rien porter de nouveau n’est pas un manque', async () => {
    const { salon, a, b } = await unTrou(false);
    const c = await invite(a, 'c');
    ecrire(c, 'de-c');
    // C répond à une demande d'A que B n'a pas les moyens d'appliquer, mais dont elle sait déjà tout le savoir.
    await direct(b, c);
    const message = { ...exportBundle(c, a.getKnowledge()), knowledge: c.getKnowledge() };
    receiveDeposits(b, [{ id: salon.dernier + 1, message }]);
    expect(nextDeposit(b)?.message.type).toBe('lignes'); // l'écho de ce qu'elle tient de C
    nextDeposit(b)!.accepted(salon.dernier + 2);
    expect(nextDeposit(b)).toBeUndefined();
  });

  it('un trou se comble par le relais seul', async () => {
    const { salon, a, b } = await unTrou();
    expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
    expect([nomDe(b, 'perdu'), nomDe(b, 'suite'), awaitingRest(b)]).toEqual([undefined, undefined, true]);
    expect(types(salon.synchroniser(b).deposes)).toEqual([]); // personne n'a encore pu répondre
    const reponse = salon.synchroniser(a).deposes;
    expect(reponse).toEqual([expect.objectContaining({ type: 'lignes', base: b.getKnowledge(), knowledge: a.getKnowledge() })]);
    salon.synchroniser(b);
    expect(lignes(b)).toEqual(lignes(a));
    expect(awaitingRest(b)).toBe(false);
  });

  it('C, qui a lu tous les dépôts d’A, répond à sa place', async () => {
    const salon = new Salon();
    const a = await hote('a');
    const [b, c] = [await invite(a, 'b'), await invite(a, 'c')];
    ecrire(a, 'un');
    for (const s of [a, b, c, a, b, c]) salon.synchroniser(s);
    ecrire(a, 'perdu');
    salon.synchroniser(a);
    salon.lire(c); // C l'a lu avant qu'il manque
    salon.perdreLeDernier();
    ecrire(a, 'suite');
    salon.synchroniser(a);
    for (const s of [b, c, b]) salon.synchroniser(s);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('la demande se dépose en rejoignant, après ses propres changements ; elle survit à la fermeture, et une réponse sans ligne suffit', async () => {
    const salon = new Salon();
    const a = await hote('a');
    ecrire(a, 'un');
    expect(types(salon.synchroniser(a).deposes)).toEqual(['lignes']); // qui invite ne demande rien
    const d = await ouvrir(a.export());
    d.setLocal('dataset_key', undefined);
    dansSonJeu(d); // le fichier ouvert ailleurs, qui prend la clé
    ecrire(d, 'de-d');
    expect(types(salon.synchroniser(d).deposes)).toEqual(['lignes', 'demande']);
    const d2 = await LedgerStore.create({ sqlJs: SQL, bytes: d.export(), instance: voyage(d.instanceState()) });
    expect(d2.siteId).toBe(d.siteId);
    expect(awaitingRest(d2)).toBe(true);
    expect(salon.synchroniser(d2).deposes).toEqual([]);
    salon.synchroniser(a);
    salon.synchroniser(d2);
    expect(awaitingRest(d2)).toBe(false);
    // Rien de plus à dire : la réponse part quand même, vide.
    requestRest(d2);
    expect(types(salon.synchroniser(d2).deposes)).toEqual(['demande']);
    const vide = salon.synchroniser(a).deposes;
    expect(vide).toEqual([expect.objectContaining({ type: 'lignes', rows: [], base: d2.getKnowledge() })]);
    salon.synchroniser(d2);
    expect(awaitingRest(d2)).toBe(false);
  });

  it('une demande perdue se redépose dès qu’un dépôt d’une autre instance l’a suivie', async () => {
    const { salon, a, b } = await unTrou();
    salon.synchroniser(b);
    salon.perdreLeDernier();
    expect(salon.synchroniser(a).deposes).toEqual([]);
    expect(salon.synchroniser(b).deposes).toEqual([]);
    ecrire(a, 'encore');
    salon.synchroniser(a);
    expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
    salon.synchroniser(a);
    salon.synchroniser(b);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('une seule répond quand la première sait tout ; interrompue avant de répondre, une instance répond à la synchronisation suivante', async () => {
    const { salon, a, b } = await unTrou();
    const c = await invite(a, 'c');
    await direct(a, c);
    for (const s of [c, a, c, b, a, c]) salon.synchroniser(s);
    requestRest(b);
    salon.synchroniser(b);
    salon.lire(a);
    expect(types(salon.synchroniser(c).deposes)).toEqual(['lignes']);
    // A, interrompue après sa lecture, lit la réponse de C : elle n'a plus à répondre.
    expect(salon.synchroniser(a).deposes).toEqual([]);

    salon.synchroniser(b);
    requestRest(b);
    expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
    salon.lire(a);
    const a2 = await LedgerStore.create({ sqlJs: SQL, bytes: a.export(), instance: voyage(a.instanceState()) });
    expect(types(salon.synchroniser(a2).deposes)).toEqual(['lignes']);
    // Sa réponse n'a pas déplacé le départ de ses dépôts ordinaires.
    ecrire(a2, 'ensuite');
    const [ordinaire] = salon.synchroniser(a2).deposes as StateBundle[];
    expect(ordinaire!.rows.map((r) => r.id)).toEqual(['ensuite']);
  });
});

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

describe('[niveau 4] #741 · 9. sans boucle', () => {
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

describe('[niveau 4] #741 · 10 à 14. un fichier ouvert ailleurs, ou restauré', () => {
  it('une nouvelle instance : ce qu’elle garde, ce qu’elle oublie, et des écritures après toutes celles de l’appareil', async () => {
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

  it('restaurer ne perd rien : ce que les autres ont, ce qu’elle avait écrit après la sauvegarde, et ses nouvelles écritures', async () => {
    const { salon, a, b } = await unTrou(false);
    const copie = b.export();
    ecrire(b, 'apres-la-sauvegarde');
    for (const s of [b, a]) salon.synchroniser(s);
    const r = await restaurer(b, copie);
    ecrire(r, 'neuve');
    for (const s of [r, a, r, a]) salon.synchroniser(s);
    expect(lignes(r)).toEqual(lignes(a));
    expect(lignes(a).map((l) => l.id)).toEqual(['apres-la-sauvegarde', 'neuve', 'perdu', 'un']);
  });

  it('pas de faux conflit après une restauration ; un vrai se montre', async () => {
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

  it('un seul appareil, perdu : sa sauvegarde ouverte sur un neuf, qui en invite un second', async () => {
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
