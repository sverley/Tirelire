/**
 * Harnais d'audit de #820 : le parcours de bout en bout de la v0.6, au registre (I8), avec son témoin
 * rouge. L'année de la v0.5 (#819, `parcours-annee.ts`), tenue par le même utilisateur sur deux appareils.
 *
 * « Téléphone » a tenu ses comptes jusqu'au 30 juin 2026 ; « Ordinateur », vide, le rejoint par une
 * invitation, et « Téléphone » l'approuve. Hors ligne, chacun fait ses gestes ; puis ils se synchronisent, et se lisent le 31 août.
 *
 * Chaque voie est celle de l'application (D89) : le relais par `relaySync`, contre un serveur HTTP de la
 * machine ; en direct par `runSync`, sur un transport en mémoire qui tient lieu de WebRTC ; le fichier par
 * `makeBundleFile` et `receiveBundleFile`. Chacune se joue dans les deux sens, et coupée à chacune de ses
 * étapes puis reprise. Chaque appareil se ferme et se rouvre avant d'être lu. L'exemple est inventé (D84) ;
 * chaque montant attendu vient de l'issue, calculé à la main, jamais du calcul de l'application.
 *
 * Ce qu'il ne garde pas : WebRTC, le QR code et les écrans (`VM-I8-deux-instances`, #31) ; les vrais relais
 * PHP et Node (#673) ; la première mise en lien coupée ; plus de deux appareils (les autres harnais d'I8).
 */
import { afterAll, describe, expect, it } from 'vitest';
import {
  IncomeChargesSection,
  TirelireSection,
  alive,
  durationPeriods,
  euros,
  inviteThroughRelay,
  makeBundleFile,
  memoryTransportPair,
  readAlerts,
  readReport,
  receiveBundleFile,
  relaySync,
  runSync,
  setDeviceName,
  setRelayAddress,
  uuidv7,
  type Envelope,
  type ISODate,
  type Ledger,
  type Transport,
} from '../src/index.js';
import {
  Base,
  PATRON,
  commencerLAnnée,
  finDuMois,
  importer,
  jour,
  leBilan,
  lePlan,
  lesPropositions,
  lesSoldes,
  lireLAnnée,
  nommé,
  opérationsDuMois,
  parMois,
  plan,
  relevé,
  tenirLeMois,
  type Figée,
} from './parcours-annee.js';
import { parRelais, parTexte } from './entree-933-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

// ─── Les deux appareils ────────────────────────────────────────────────────────────────────────

/** L'heure des deux appareils : celle du geste, et un instant de plus à chaque lecture. */
let heure = 0;
const now = () => ++heure;
const le = (date: ISODate, h = 18) => (heure = Date.parse(date) + h * 3_600_000);

const NOMS = ['Téléphone', 'Ordinateur'] as const;
type Appareils = [téléphone: Base, ordinateur: Base];
const JUIN = finDuMois(6);
const JUILLET = finDuMois(7);
const AOÛT = finDuMois(8);

/** Tout ce que l'utilisateur lit d'un appareil. */
const toutLire = (l: Ledger, today: ISODate) => ({
  soldes: lesSoldes(l, today),
  tirelires: lireLAnnée(l, today),
  plan: lePlan(l, today),
  bilan: leBilan(l, today),
  propositions: lesPropositions(l, today),
  alertes: readAlerts(l, { today }).map((a) => a.message),
  rapport: readReport(l, PATRON, today),
});
/** Les lignes d'un appareil telles qu'elles voyagent, leur horloge comprise. */
const lignes = ({ store }: Base) => store.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));

// ─── Les trois voies ───────────────────────────────────────────────────────────────────────────

/** L'échange coupé à cette étape : tout ce qui la suivait est perdu. */
class Coupure extends Error {}
interface Voie {
  /** L'appareil vide rejoint, et reçoit tout. */
  relier(a: Appareils): Promise<void>;
  /**
   * Un échange complet, que `premier` commence. `coupée` : l'étape où il se coupe, la première étant 1 ; `arrivée` :
   * ce qui partait à cette étape est arrivé, seule la réponse s'est perdue. Rend le nombre d'étapes jouées.
   */
  échanger(premier: Base, second: Base, coupée?: number, arrivée?: boolean): Promise<number>;
}
const nomDe = (b: Base) => (b.store.siteId === NOMS[0] ? NOMS[0] : NOMS[1]);

const relais = new RelaisDEssai();
const parLeRelais: Voie = {
  async relier([téléphone, ordinateur]) {
    if (!relais.salons.size) await relais.demarrer();
    setRelayAddress(téléphone.store, relais.adresse);
    const invitation = await inviteThroughRelay(téléphone.store, relais.adresse, { kind: 'appareil', name: NOMS[0] });
    expect(await parRelais(téléphone.store, ordinateur.store, invitation)).toMatchObject({ accepted: true, effect: 'join' });
    await relaySync(ordinateur.store, { url: relais.adresse }, NOMS[1]);
    await relaySync(téléphone.store, { url: relais.adresse }, NOMS[0]);
  },
  async échanger(premier, second, coupée, arrivée) {
    relais.requetes = [];
    relais.avant = (r, n) => {
      if (n !== coupée) return undefined;
      const salon = relais.salons.get(r.chemin);
      if (arrivée && r.corps && salon) salon.depots.push({ id: ++salon.latest, ...r.corps });
      return { code: 502 };
    };
    try {
      for (const b of [premier, second, premier]) await relaySync(b.store, { url: relais.adresse }, nomDe(b));
    } catch (e) {
      if (relais.requetes.length === coupée) throw new Coupure(undefined, { cause: e });
      throw e;
    } finally {
      delete relais.avant;
    }
    return relais.requetes.length;
  },
};

const enDirect: Voie = {
  async relier(a) {
    expect(await parTexte(a[0].store, a[1].store, { name: NOMS[0] })).toMatchObject({ accepted: true, effect: 'join' });
    // Dans l'application, l'appareil qui invite reçoit la réponse, et ouvre l'échange.
    await enDirect.échanger(...a);
  },
  async échanger(premier, second, coupée) {
    const coupe = new AbortController();
    let messages = 0;
    let parti!: () => void;
    const premierMessage = new Promise<void>((r) => (parti = r));
    const surLaLigne = (t: Transport): Transport => ({
      ...t,
      send(e: Envelope) {
        if (coupe.signal.aborted) return undefined;
        if (++messages === coupée) return coupe.abort(new Coupure());
        parti();
        return t.send(e);
      },
    });
    const [ici, là] = memoryTransportPair().map(surLaLigne) as [Transport, Transport];
    const échange = (b: Base, t: Transport) => runSync(b.store, t, { name: nomDe(b), signal: coupe.signal });
    const un = échange(premier, ici);
    // Le second se manifeste quand le premier message est parti, ou perdu.
    await Promise.race([premierMessage, un.catch(() => undefined)]);
    const issues = await Promise.allSettled([un, échange(second, là)]);
    const refus = issues.flatMap((i) => (i.status === 'rejected' ? [i.reason] : []));
    if (refus.length) throw refus[0];
    return messages;
  },
};

const parFichier: Voie = {
  async relier(a) {
    expect(await parTexte(a[0].store, a[1].store, { name: NOMS[0] })).toMatchObject({ accepted: true, effect: 'join' });
    await parFichier.échanger(...a);
  },
  async échanger(premier, second, coupée) {
    let étape = 0;
    for (const [de, vers] of [[premier, second], [second, premier]] as const) {
      const { text } = await makeBundleFile(de.store, de.store.listPeers().find((p) => p.site === vers.store.siteId)?.site, nomDe(de));
      if (++étape !== coupée) await receiveBundleFile(vers.store, text);
      else {
        // Le fichier, copié à moitié, se refuse sans rien écrire.
        const avant = lignes(vers);
        await expect(receiveBundleFile(vers.store, text.slice(0, text.length / 2))).rejects.toThrow('Rien n’a été écrit');
        expect(lignes(vers)).toEqual(avant);
        throw new Coupure();
      }
    }
    return étape;
  },
};
afterAll(() => (relais.salons.size ? relais.arreter() : undefined));

// ─── Le parcours ───────────────────────────────────────────────────────────────────────────────

/** « Téléphone », ses comptes tenus jusqu'au 30 juin, comme dans le parcours de la v0.5. Tenu une fois pour toutes les voies. */
let jusquEnJuin: Promise<{ figée: Figée; label: string }> | undefined;
const téléphoneEnJuin = () =>
  (jusquEnJuin ??= (async () => {
    le(jour(1, 1));
    const base = await Base.vide(NOMS[0], now);
    setDeviceName(base.store, NOMS[0]);
    const label = await commencerLAnnée(base);
    for (let m = 1; m <= 6; m++) {
      le(finDuMois(m));
      await tenirLeMois(base, m, label);
    }
    return { figée: base.figer(), label };
  })());

type Import = typeof importer;

/** 1 et 2. Relier par cette voie, puis travailler sans se voir. Rend les deux appareils tels qu'ils sont avant de se retrouver. */
async function sansSeVoir(voie: Voie, importerAoût: Import): Promise<[Figée, Figée]> {
  const { figée, label } = await téléphoneEnJuin();
  le(JUIN, 20);
  const téléphone = await Base.reprendre(figée, now);
  const ordinateur = await Base.vide(NOMS[1], now);
  setDeviceName(ordinateur.store, NOMS[1]);

  // ─── 1. Relier ───────────────────────────────────────────────────────────────────────────────
  await voie.relier([téléphone, ordinateur]);
  const enJuin = toutLire(await téléphone.rouvrir(), JUIN);
  expect(enJuin.soldes).toMatchObject({ comptes: { 'Compte courant': 7900, Livret: 1500 }, tirelires: { Charges: 180 } });
  expect(toutLire(await ordinateur.rouvrir(), JUIN)).toEqual(enJuin);

  // ─── 2. « Téléphone » importe juillet, et refuse la proposition sur « Électricité » ──────────
  le(JUILLET);
  await tenirLeMois(téléphone, 7, label);
  // « Ordinateur » porte « Courses » à 450 € à partir d'août.
  const tirelires = new TirelireSection(ordinateur.destination(JUILLET));
  const courses = nommé(tirelires.tirelires, 'Courses').id;
  expect(tirelires.correctNeed(tirelires.needs.find((n) => n.tirelireId === courses)!, { amount: euros(450) }, 'suivante')).toMatchObject({ ok: true });

  // Les deux importent le même relevé d'août.
  le(AOÛT);
  const août = opérationsDuMois(8, label);
  for (const b of [téléphone, ordinateur]) expect(await importerAoût(b, relevé(août))).toBe(août.length);

  // Les deux renomment « Internet », « Ordinateur » le dernier.
  for (const [i, nom] of ['Fibre', 'Box'].entries()) {
    le(AOÛT, 19 + i);
    const flux = new IncomeChargesSection([téléphone, ordinateur][i]!.destination(AOÛT));
    flux.renommer(nommé(flux.flows, 'Internet'), nom);
  }
  le(AOÛT, 21);
  const figées: [Figée, Figée] = [téléphone.figer(), ordinateur.figer()];
  téléphone.store.close();
  ordinateur.store.close();
  return figées;
}

/** 3. Ce que chaque appareil rend le 31 août, calculé à la main (#820). */
function seRetrouvent(l: Ledger): ReturnType<typeof toutLire> {
  const lu = toutLire(l, AOÛT);
  expect(lu.soldes, `« Compte courant » : ${lu.soldes.comptes['Compte courant']} €`).toEqual({ comptes: { 'Compte courant': 9495, Livret: 2000 }, tirelires: { Charges: 205, Courses: 50, Épargne: 1600, Vacances: 400 } });
  // Huit relevés de sept opérations, chacune une fois ; août, une fois.
  expect(alive(l.operations)).toHaveLength(56);
  expect(alive(l.operations).filter((o) => o.date >= jour(8, 1)).map((o) => [o.date, o.amount / 100, o.state]).sort()).toEqual(
    opérationsDuMois(8, '').map(([date, , montant]) => [date, montant, 'reconciled']),
  );
  expect(alive(l.plannedFlows).filter((f) => !f.activeTo && f.kind === 'fixedCharge').map((f) => f.name).sort()).toEqual(['Box', 'Loyer', 'Électricité']);
  // La proposition refusée ne revient pas, et rien ne reste à signaler.
  expect([lu.propositions, lu.alertes]).toEqual([[], []]);
  // « Courses » à 450 € dès août : 50 € de moins à la marge, septembre compris.
  expect(lu.plan).toEqual(plan(4).map((p, i) => (i < 7 ? p : { ...p, dotations: { ...p.dotations, Courses: 450 }, marge: 735 })));
  expect(lu.tirelires).toEqual({ Charges: [30, 60, 90, 120, 150, 180, 175, 205], Courses: [20, 0, 0, 0, 0, 0, 0, 50], Épargne: parMois((m) => 200 * m).slice(0, 8), Vacances: parMois((m) => 50 * m).slice(0, 8) });
  expect(lu.bilan).toEqual({ entrés: 20000, sortis: 11505, deCôté: 2000, repris: 0, àClasser: 0, dépenses: { Logement: 7200, Énergie: 835, Abonnements: 270, Alimentation: 3200 } });
  return lu;
}

/** 3 à 5. Se retrouver par cette voie, dans les deux sens, d'un trait puis coupé à chaque étape. Rend ce qui s'y lit, le même partout. */
async function parcoursV06(voie: Voie, importerAoût: Import = importer): Promise<ReturnType<typeof toutLire>> {
  const figées = await sansSeVoir(voie, importerAoût);
  const salons = structuredClone(relais.salons);
  let attendu: ReturnType<typeof toutLire> | undefined;
  for (const sens of [[0, 1], [1, 0]] as const) {
    let étapes = 0;
    // 0 : d'un trait. Au relais, un dépôt coupé en route se perd, ou arrive sans que sa réponse revienne.
    for (let essai = 0; essai <= étapes * (voie === parLeRelais ? 2 : 1); essai++) {
      const arrivée = essai > étapes;
      const coupée = arrivée ? essai - étapes : essai;
      le(AOÛT, 21);
      relais.salons = structuredClone(salons);
      const appareils: Appareils = [await Base.reprendre(figées[0], now), await Base.reprendre(figées[1], now)];
      const échanger = (n?: number) => voie.échanger(appareils[sens[0]], appareils[sens[1]], n, arrivée);
      if (coupée) {
        await expect(échanger(coupée), `coupé à l’étape ${coupée} sur ${étapes}`).rejects.toThrow(Coupure);
        for (const a of appareils) await a.rouvrir();
        await échanger();
      } else étapes = await échanger();
      const [téléphone, ordinateur] = [await appareils[0].rouvrir(), await appareils[1].rouvrir()];
      const lu = seRetrouvent(téléphone);
      expect(seRetrouvent(ordinateur)).toEqual(lu);
      expect(lignes(appareils[1])).toEqual(lignes(appareils[0]));
      expect(lu).toEqual((attendu ??= lu));
      for (const a of appareils) a.store.close();
    }
    expect(étapes, 'l’échange n’a rien eu à couper').toBeGreaterThan(1);
  }
  return attendu!;
}

describe('[niveau 0] harnais du registre · I8, la v0.6', () => {
  describe('parcours v0.6 · la même année tenue sur deux appareils', () => {
    let premièreVoie: ReturnType<typeof toutLire> | undefined;
    it.each([['par le relais', parLeRelais], ['en direct', enDirect], ['par fichier', parFichier]] as const)(
      'ils travaillent sans se voir, puis se retrouvent %s, dans les deux sens, même coupés en route',
      async (_nom, voie) => {
        const lu = await parcoursV06(voie);
        // 4. Le même résultat, quelle que soit la voie.
        expect(lu).toEqual((premièreVoie ??= lu));
      },
      120_000,
    );
  });

  it.fails('témoin rouge · un relevé dont chaque appareil tire au hasard l’identité des opérations compte août deux fois', async () => {
    const auHasard: Import = (base, octets) =>
      importer(base, octets, (e) => {
        let json = JSON.stringify(e);
        for (const { id } of e.operations) json = json.replaceAll(id, uuidv7());
        return JSON.parse(json) as typeof e;
      });
    try {
      await parcoursV06(parFichier, auHasard);
    } catch (e) {
      // Un échec pour une autre raison ne prouverait rien : le témoin n'échoue alors pas, et rougit.
      if (e instanceof Error && e.message.includes('« Compte courant » : 10310 €')) throw e;
    }
  }, 120_000);
});
