// Harnais d'audit de #224 : niveaux 0 et 1, au registre sous I8. Tests du codeur retenus, et un témoin rouge ;
// niveau 2, à l'écran : `apps/web/test/conflits-montres-224-ecran-harnais.test.ts`.
/**
 * #224 — Montrer un conflit avant d'écrire, au cœur : par le relais, en direct et par fichier, rien de ce qui est
 * reçu ne s'écrit ni ne s'apprend avant que le conflit ait été vu. Données inventées (D84).
 */
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { editDivision, LedgerStore, makeBundleFile, memoryTransportPair, receiveBundleFile, relaySync, runSync, type Conflict, type ConflictsToSee, type DirectReceipt, type ShowConflicts, type SubOperationDraft, type Transport } from '../src/index.js';
import { aCote, relie } from './jeu-d-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';
import { ecrire, etat, lignes, nomDe } from './salon-d-essai.js';
import { version } from './versions-simulees.js';

const SQL = await initSqlJs();
let temps = Date.UTC(2026, 11, 1);
const now = () => (temps += 1000);
const instance = (siteId: string) => relie({ sqlJs: SQL, siteId, now });
const copie = (s: LedgerStore) => LedgerStore.create({ sqlJs: SQL, bytes: s.export(), instance: s.instanceState(), now });

let relais: RelaisDEssai | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await relais?.arreter();
  relais = undefined;
});
const auRelais = async () => ({ url: (relais ??= await new RelaisDEssai().demarrer()).adresse });

/** Ce qu'une instance reçoit de l'autre, par chaque voie ; `show` ne montre que les conflits de celle qui reçoit. */
type Voie = (de: LedgerStore, a: LedgerStore, show?: ShowConflicts) => Promise<Conflict[]>;
const VOIES: Record<string, Voie> = {
  'par le relais': async (de, a, show) => {
    const url = await auRelais();
    await relaySync(de, url);
    return (await relaySync(a, url, undefined, undefined, undefined, true, undefined, show)).conflicts;
  },
  'en direct': async (de, a, show) => {
    const [x, y] = memoryTransportPair();
    const arret = new AbortController();
    // L'autre trouve le même conflit, et ne le lit que si celle-ci le lit.
    let lu!: () => void;
    const lue = new Promise<void>((r) => (lu = r));
    const autre = runSync(de, x, { signal: arret.signal, ...(show ? { show: () => lue } : {}) }).catch(() => undefined);
    try {
      const r = await runSync(a, y, show ? { show: (v, s) => show(v, s).then(lu) } : {});
      await autre;
      return r.conflicts;
    } finally {
      arret.abort();
    }
  },
  'par fichier': async (de, a, show) => (await receiveBundleFile(a, (await makeBundleFile(de, undefined)).text, undefined, show)).conflicts,
};
/** A et B au calme par toutes les voies, puis la même ligne modifiée des deux côtés, B la dernière. */
async function enConflit() {
  const [a, b] = [await instance('a'), await instance('b')];
  ecrire(a, 'un');
  for (const voie of Object.values(VOIES)) {
    await voie(a, b);
    await voie(b, a);
  }
  expect(lignes(a)).toEqual(lignes(b));
  ecrire(a, 'neuve', 'reçue avec le conflit');
  ecrire(a, 'un', 'vu par A');
  ecrire(b, 'un', 'vu par B');
  return [a, b] as const;
}
const noms = (vus: ConflictsToSee[]) => vus.map((v) => v.conflicts.map((c) => [c.rowId, c.kept.v['name'], c.discarded.v['name']]));
const interrompre: ShowConflicts = () => Promise.reject(new Error('interrompu'));

/** Interrompu avant que le conflit soit vu, l'échange n'a rien écrit ; le suivant le montre, puis tout s'écrit et les deux convergent. */
async function rienSansAvoirVu(nom: string, voie: Voie): Promise<void> {
  const [a, b] = await enConflit();
  if (nom === 'par le relais') await relaySync(a, await auRelais());
  const avant = { ...etat(b), instance: aCote(b) };
  const depots = relais?.requetes.filter((r) => r.methode === 'POST').length;
  const change = vi.fn();
  b.onChange(change);
  await expect(voie(a, b, interrompre)).rejects.toThrow('interrompu');
  expect({ ...etat(b), instance: aCote(b) }).toEqual(avant);
  // En direct, seul s'est noté le passage de l'autre, à côté du fichier (#924).
  expect(change).toHaveBeenCalledTimes(nom === 'en direct' ? 1 : 0);
  expect(relais?.requetes.filter((r) => r.methode === 'POST').length).toBe(depots);

  // Le même état et les mêmes conflits que sans rien montrer.
  const vus: ConflictsToSee[] = [];
  const temoin = await copie(b);
  const rendus = await VOIES['par fichier']!(a, temoin);
  const dits = await voie(a, b, async (v) => {
    vus.push(v);
    expect(etat(b)).toEqual({ ...avant, instance: undefined });
    expect(v.ledger.categories.map((c) => c.id)).toContain('neuve');
  });
  expect(noms(vus)).toEqual([[['un', 'vu par B', 'vu par A']]]);
  const court = (cs: Conflict[]) => cs.map(({ id: _, at: __, ...c }) => c);
  expect(court(dits)).toEqual(court(rendus));
  expect(lignes(b)).toEqual(lignes(temoin));
  expect(await voie(b, a)).toEqual([]);
  expect(lignes(a)).toEqual(lignes(b));
  expect(nomDe(a, 'un')).toBe('vu par B');
}

describe('[niveau 0] #224 · montrer avant d’écrire', () => {
  for (const [nom, voie] of Object.entries(VOIES))
    it(`${nom}, interrompu avant : rien d’écrit ni d’appris ; le suivant le montre, puis tout s’écrit et les deux convergent`, () => rienSansAvoirVu(nom, voie));

  it('témoin rouge · un échange qui écrit avant de montrer', async () => {
    const ecritDAbord: Voie = async (de, a, show) => {
      const conflicts = await VOIES['par fichier']!(de, a);
      if (conflicts.length) await show?.({ conflicts, ledger: a.load() });
      return conflicts;
    };
    await expect(rienSansAvoirVu('par fichier', ecritDAbord)).rejects.toMatchObject({ name: 'AssertionError' });
  });

  it('interrompu par une voie, le conflit se montre par une autre', async () => {
    const [a, b] = await enConflit();
    for (const voie of Object.values(VOIES)) await expect(voie(a, b, interrompre)).rejects.toThrow('interrompu');
    const vus: ConflictsToSee[] = [];
    await VOIES['par fichier']!(a, b, async (v) => void vus.push(v));
    expect(vus).toHaveLength(1);
    // Déjà reçu par fichier : le relais et le direct n'ont plus rien à montrer.
    for (const voie of [VOIES['par le relais']!, VOIES['en direct']!]) expect(await voie(a, b, interrompre)).toEqual([]);
    await VOIES['en direct']!(b, a);
    expect(lignes(a)).toEqual(lignes(b));
  });

  it('trois instances, l’une lisant tard et après une interruption, finissent dans le même état', async () => {
    const url = await auRelais();
    const [a, b, c] = [await instance('a'), await instance('b'), await instance('c')];
    ecrire(a, 'un');
    for (const s of [a, b, c, a, b, c]) await relaySync(s, url);
    for (const s of [a, b, c]) ecrire(s, 'un', `vu par ${s.siteId}`);
    const sync = (s: LedgerStore, show?: ShowConflicts) => relaySync(s, url, undefined, undefined, undefined, true, undefined, show);
    await sync(a);
    await expect(sync(b, interrompre)).rejects.toThrow('interrompu');
    // Pendant que B lit, C se synchronise, et A aussi.
    let vus = 0;
    await sync(b, async () => {
      vus++;
      await sync(c, async () => void vus++);
      await sync(a);
    });
    expect(vus).toBe(2);
    for (let i = 0; i < 2; i++) for (const s of [a, b, c]) await sync(s, async () => void vus++);
    for (const s of [b, c]) expect(lignes(s)).toEqual(lignes(a));
    expect(nomDe(a, 'un')).toBe('vu par c');
  });

  it('une donnée modifiée pendant la lecture reste ; le conflit qu’elle crée se montre à son tour, le premier non', async () => {
    const [a, b] = await enConflit();
    ecrire(b, 'intacte');
    await VOIES['par fichier']!(b, a); // `intacte` est connue des deux
    ecrire(a, 'un', 'encore vu par A');
    ecrire(a, 'intacte', 'changée par A');
    ecrire(b, 'un', 'encore vu par B');
    const vus: ConflictsToSee[] = [];
    await VOIES['par fichier']!(a, b, async (v) => {
      vus.push(v);
      if (vus.length === 1) {
        ecrire(b, 'intacte', 'changée en lisant');
        ecrire(b, 'saisie', 'en lisant');
      }
    });
    expect(noms(vus)).toEqual([[['un', 'encore vu par B', 'encore vu par A']], [['intacte', 'changée en lisant', 'changée par A']]]);
    expect([nomDe(b, 'intacte'), nomDe(b, 'saisie'), nomDe(b, 'neuve')]).toEqual(['changée en lisant', 'en lisant', 'reçue avec le conflit']);
  });

  it('ce que cette version ne comprend pas (#43) : interrompu, il reste tel quel ; vu, il s’écrit comme sans rien montrer', async () => {
    // `r` et `d` connaissent des tables et des colonnes que `b` ne connaît pas ; `r` relève en plus `format_min`.
    const [vb, vd, vr] = [await version('une partie'), await version('tout'), await version('tout', { min: 18 })];
    const url = await auRelais();
    const o = { sqlJs: SQL, now };
    for (const nom of Object.keys(VOIES)) {
      const [b, d, r] = [await vb.relie({ ...o, siteId: 'b' }), await vd.relie({ ...o, siteId: 'd' }), await vr.relie({ ...o, siteId: 'r' })];
      const poser = (s: LedgerStore, weight: number, offBank: boolean) => {
        s.upsert('splits' as never, { id: 's', parts: [{ personId: 'p', weight }], activeFrom: '2026-01-01' } as never);
        s.upsert('accounts', { id: 'livret', name: 'Livret', kind: 'epargne', offBank } as never);
      };
      poser(d, 1, true);
      await vb.coeur.receiveBundleFile(b, (await vd.coeur.makeBundleFile(d)).text);
      poser(r, 2, false);
      const contenu = (await vr.coeur.makeBundleFile(r)).text;
      if (nom === 'par le relais') await vr.coeur.relaySync(r, url);
      const recevoir = async (show: ShowConflicts) => {
        if (nom === 'par fichier') return vb.coeur.receiveBundleFile(b, contenu, undefined, show);
        if (nom === 'par le relais') return vb.coeur.relaySync(b, url, undefined, undefined, undefined, true, undefined, show);
        const [x, y] = memoryTransportPair();
        const arret = new AbortController();
        const autre = vr.coeur.runSync(await vr.coeur.LedgerStore.create({ ...o, bytes: r.export(), instance: r.instanceState() }), x, { signal: arret.signal }).catch(() => undefined);
        try {
          return await vb.coeur.runSync(b, y, { show });
        } finally {
          arret.abort();
          await autre;
        }
      };
      const garde = (s: LedgerStore) => [s.formatMin, s.query('SELECT "table", id, data FROM extra_rows'), s.query("SELECT extra FROM accounts WHERE id = 'livret'"), lignes(s)];
      const temoin = await vb.coeur.LedgerStore.create({ ...o, bytes: b.export(), instance: b.instanceState() });
      await vb.coeur.receiveBundleFile(temoin, contenu);
      const avant = { ...etat(b), instance: aCote(b) };
      const rienDEcrit = () => expect({ ...etat(b), instance: aCote(b) }).toEqual(avant);
      expect(b.formatMin).toBe(17);

      await expect(recevoir(interrompre)).rejects.toThrow('interrompu');
      rienDEcrit();
      const vus: ConflictsToSee[] = [];
      await recevoir(async (v) => {
        vus.push(v);
        rienDEcrit();
      });
      expect(vus.map((v) => v.conflicts.map((c) => [c.table, c.rowId]))).toEqual([[['accounts', 'livret'], ['splits', 's']]]);
      expect(garde(b)).toEqual(garde(temoin));
      expect(b.formatMin).toBe(18);
    }
  });
});

describe('[niveau 1] #224 · un conflit déjà vu', () => {
  it('une ventilation dont un niveau a été retiré (#297) ne se remontre pas dans le même échange', async () => {
    const a = await instance('a');
    a.upsert('categories', { id: 'cat', name: 'cat', nature: 'expense' });
    a.upsert('operations', { id: 'op_0000000000000224', accountId: a.load().accounts[0]!.id, origin: 'imported', date: '2026-11-15', label: 'CARTE EXEMPLE', normalizedLabel: 'EXEMPLE', amount: -10000, state: 'untreated' });
    const part = (id: string, amount?: number): SubOperationDraft => ({ id, categoryId: 'cat', share: amount === undefined ? { kind: 'variable' } : { kind: 'fixed', amount } });
    const diviser = (s: LedgerStore, drafts: SubOperationDraft[], parent?: string) => {
      const p = editDivision(s.load(), 'op_0000000000000224', drafts, {}, parent);
      for (const x of p.subOperations) s.upsert('subOperations', x);
      for (const id of p.removedSubOperations ?? []) s.remove('subOperations', id);
    };
    diviser(a, [part('p', -4000), part('q')]);
    diviser(a, [part('r')], 'p');
    const b = await instance('b');
    await VOIES['par fichier']!(a, b);
    // A récrit ce que contient `p`, puis retire `p` ; B récrit aussi ce que `p` contient, en dernier.
    diviser(a, [part('r', -100), part('s')], 'p');
    diviser(a, [part('q')]);
    diviser(b, [part('r', -500), part('t')], 'p');
    let vus = 0;
    const rendus = await VOIES['par fichier']!(a, b, async (v) => {
      if (++vus > 1) throw new Error('le même conflit se remontre');
      expect(v.conflicts.every((c) => c.table === 'sub_operations')).toBe(true);
    });
    expect(vus).toBe(1);
    expect(rendus.length).toBeGreaterThan(0);
    // Le cas visé : la fusion a retiré elle-même une part, sous une horloge neuve d'ici.
    expect(rendus.some((c) => c.kept.v['deleted_at'] && c.kept.hlc.endsWith(':b'))).toBe(true);
  });
});

describe('[niveau 1] #224 · en direct', () => {
  const attendre = async (fait: () => boolean) => {
    // Les minuteurs sont simulés, pas l'heure : la clé se calcule hors du fil, à son rythme.
    for (const fin = performance.now() + 10_000; !fait() && performance.now() < fin; ) await new Promise((r) => setImmediate(r));
    expect(fait()).toBe(true);
  };
  const minute = 60_000;

  it('chacun lit pendant des minutes : l’échange aboutit des deux côtés ; au-delà de dix, il échoue sans rien écrire', async () => {
    for (const abouti of [true, false]) {
      const [a, b] = await enConflit();
      const avant = [etat(a), etat(b)];
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const lus: Record<string, () => void> = {};
      const lecteur = (nom: string): ShowConflicts => () => new Promise((lu) => (lus[nom] = lu));
      const [x, y] = memoryTransportPair();
      const fini = Promise.allSettled([runSync(a, x, { show: lecteur('a'), timeoutMs: minute }), runSync(b, y, { show: lecteur('b'), timeoutMs: minute })]);
      await attendre(() => Object.keys(lus).length === 2);
      await vi.advanceTimersByTimeAsync(5 * minute);
      if (abouti) lus['a']!();
      await vi.advanceTimersByTimeAsync(4.9 * minute);
      expect([etat(a), etat(b)].map((e, i) => e.octets === avant[i]!.octets)).toEqual([!abouti, true]);
      if (abouti) lus['b']!();
      else await vi.advanceTimersByTimeAsync(minute);
      const r = await fini;
      vi.useRealTimers();
      if (abouti) {
        expect(r.map((x) => x.status === 'fulfilled' && x.value.conflicts.length)).toEqual([1, 1]);
        expect(lignes(a)).toEqual(lignes(b));
      } else {
        expect(r.map((x) => x.status === 'rejected' && (x.reason as Error).message)).toEqual(Array(2).fill('Synchronisation : délai dépassé'));
        expect([etat(a), etat(b)]).toEqual(avant);
      }
    }
  });

  it('sans conflit, ou sans rien demander à voir, le délai ne change pas', async () => {
    for (const conflit of [true, false]) {
      const [a, b] = await enConflit();
      if (!conflit) await VOIES['par fichier']!(b, a).then(() => VOIES['par fichier']!(a, b)).then(() => ecrire(a, 'autre'));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      // B ne répond plus dès que ses lignes sont parties : son « bye » n'arrive pas.
      const [x, y] = memoryTransportPair();
      let envois = 0;
      const muet: Transport = { ...y, send: (m) => (++envois > 2 ? undefined : y.send(m)) };
      const recus: DirectReceipt[] = [];
      const chezA = runSync(a, x, { timeoutMs: minute, received: (r) => void recus.push(r), ...(conflit ? {} : { show: interrompre }) });
      const rate = expect(chezA).rejects.toThrow('délai dépassé');
      const chezB = runSync(b, muet).catch(() => undefined);
      await attendre(() => recus.length === 1);
      await vi.advanceTimersByTimeAsync(minute);
      await rate;
      await chezB;
      // Écrit avant d'échouer : ce qui a été reçu, conflits compris, a été rendu.
      expect(recus[0]).toMatchObject({ peer: 'b', conflicts: conflit ? [{ rowId: 'un' }] : [] });
      vi.useRealTimers();
    }
  });

  it('l’autre se déconnecte : l’échange échoue aussitôt, après avoir reçu tout ce qui était envoyé', async () => {
    const [a, b] = await enConflit();
    const [x, y] = memoryTransportPair();
    let partir!: () => void;
    let envois = 0;
    const recus: DirectReceipt[] = [];
    const chezA = runSync(a, { ...x, onClose: (cb) => (partir = cb) }, { show: async () => partir(), received: (r) => void recus.push(r) });
    const arret = new AbortController();
    const chezB = runSync(b, { ...y, send: (m) => (++envois > 2 ? undefined : y.send(m)) }, { signal: arret.signal }).catch(() => undefined);
    await expect(chezA).rejects.toThrow('déconnecté');
    arret.abort();
    await chezB;
    expect(recus).toHaveLength(1);
    expect(nomDe(a, 'un')).toBe('vu par B');
  });
});
