// Harnais d'audit de #1099 : niveaux 0 et 1, cité en entier par le registre (I7 et I2, docs/gardes.md). Ce qui est en attente à la
// banque ne sort pas de l'appareil, et ne compte ni deux fois, ni zéro, ni dans le réel. Les autres règles, hors registre :
// `attente-1099-regles-harnais.test.ts`. Les numéros sont ceux du « Fait quand ». Tout y est inventé (D84), sur l'exemple (D108).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  accountBalance, addDays, alive, bankLogText, bilanPeriods, computePlan, ecrireBudgetJson, etatLuDuProjet, exampleLedger, exportBundleFor, forecastFromReading,
  instanceApresRemplacement, JOUR_DE_L_EXEMPLE, normalizeLabel, type Ledger, type Operation, type PendingOperation,
} from '../src/index.js';
import { banque, banqueNeuve, decor, accorder, lire, J, P, pret, synchroniser } from './banque-1000-essai.js';
import { op } from './banque-simulee-1000.js';
import { entrerParRelais, hote, nommer, paquet } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

const LIBELLE = 'ZZYX EN ATTENTE INVENTEE';
/** Ce que porte un texte d'une opération en attente : son libellé, son montant, ou la clé où l'appareil la garde. */
const traces = (texte: string) => [LIBELLE, '-73194', '-731.94', 'banque-attente'].filter((x) => texte.includes(x));
const ANNONCEE = () => op(J(1), '-731.94', LIBELLE, { status: 'OTHR' });

describe('[niveau 0] I7 · #1099 · ce qui est en attente à la banque reste à côté du fichier, sur l’appareil qui a lu', () => {
  banqueNeuve();

  async function rienNEnSort(fuite = false) {
    const { banque: b, a, b: autre } = await decor([op(J(2), '-4.00', 'COMPTABILISEE'), ANNONCEE()]);
    await accorder(a, b);
    await lire(a, b);
    const l = a.load();
    expect(traces(JSON.stringify(l.pending)), 'elle est gardée').toContain(LIBELLE);
    const budget = { ...ecrireBudgetJson(l), ...(fuite ? { attente: l.pending } : {}) };
    for (const [quoi, sortie] of Object.entries({
      'le fichier': Buffer.from(a.export()).toString('latin1'),
      'un paquet': JSON.stringify(exportBundleFor(a, undefined, 'X')),
      'un budget JSON': JSON.stringify(budget),
      'l’état du budget': JSON.stringify(etatLuDuProjet(l)),
      'le journal': bankLogText(a) + a.getLocal('banque-journal'),
    })) expect(traces(sortie), quoi).toEqual([]);
    synchroniser(a, autre);
    expect(traces(JSON.stringify([autre.load(), autre.instanceState()])), 'l’autre appareil').toEqual([]);
    expect(traces(JSON.stringify(instanceApresRemplacement(a.instanceState()))), 'après un remplacement des données').toEqual([]);
  }
  it('3, 4 · ni le fichier, ni un paquet, ni un budget JSON, ni le journal, ni l’autre appareil ne la portent ; remplacer les données l’efface', () => rienNEnSort());
  it.fails('témoin rouge · un budget JSON qui porterait ce qui est en attente', () => rienNEnSort(true));

  it('3 · par la ligne de commande : ni une sauvegarde, ni une invitation, ni ce qui part au relais, ni un paquet', async () => {
    const t = await pret();
    banque.comptes[0]!.operations = [ANNONCEE()];
    expect((await t.valider('lire-banque', '--vers', 'lecture.json')).code).toBe(0);
    const attente = t.instance().local['banque-attente']!;
    expect(traces(attente)).toContain(LIBELLE);
    mkdirSync(join(t.cwd, 'sorties'));
    for (const args of [['sauvegarder', '--sortie', 'sorties/copie.sqlite'], ['inviter', '--sans-relais', '--sortie', 'sorties/invitation.txt']] as const) {
      const r = await t.jouer(args[0], ...args.slice(1));
      expect(r.code, r.erreur).toBe(0);
      expect(traces(readFileSync(join(t.cwd, args.at(-1)!), 'latin1') + r.dit), args[0]).toEqual([]);
    }
    expect(traces(readFileSync(t.fichier, 'latin1'))).toEqual([]);

    vi.unstubAllGlobals();
    vi.useRealTimers();
    const relais = await new RelaisDEssai().demarrer();
    try {
      const h = await hote('Bureau', relais.adresse);
      const n = await nommer('Salon');
      await entrerParRelais(h, n);
      await h.parLeCoeur((s) => {
        s.setLocal('banque-attente', attente);
        // Ce qui part, avant d'être chiffré.
        expect(traces(JSON.stringify(exportBundleFor(s, undefined, 'X')))).toEqual([]);
      });
      await h.ecrire('neuve');
      await h.synchro();
      await n.synchro();
      await paquet(h, n);
      expect(await n.lignes()).toContain('neuve');
      expect(traces(JSON.stringify(h.instance().local))).toContain(LIBELLE);
      expect(traces(JSON.stringify([relais.requetes, n.instance(), h.lire('paquet.json')]) + readFileSync(n.fichier, 'latin1') + readFileSync(h.fichier, 'latin1'))).toEqual([]);
    } finally {
      await relais.arreter();
    }
  }, 60_000);

  it('4 · « remplacer-donnees » l’efface de l’appareil', async () => {
    const t = await pret();
    banque.comptes[0]!.operations = [ANNONCEE()];
    await t.valider('lire-banque', '--vers', 'lecture.json');
    writeFileSync(join(t.cwd, 'autre.sqlite'), readFileSync(t.fichier));
    const r = await t.valider('remplacer-donnees', '--par-fichier', 'autre.sqlite');
    expect(r.code, r.erreur).toBe(0);
    expect(traces(JSON.stringify(t.instance()))).toEqual([]);
  });
});

const LU = JOUR_DE_L_EXEMPLE;
const ENFANTS = 'acc-enfants';
const annonce = (date: string, label: string, amount: number): PendingOperation => ({ date, label, amount });
const ligne = (id: string, date: string, label: string, amount: number, plus: Partial<Operation> = {}): Operation => ({ id, accountId: P, date, label, normalizedLabel: normalizeLabel(label), amount, origin: 'imported', state: 'untreated', ...plus });
const saisie = (id: string, date: string, label: string, amount: number, plus: Partial<Operation> = {}) => ligne(id, date, label, amount, { origin: 'manual', ...plus });
/** La saisie qui corrige l'occurrence d'Internet (−75,00, le 12 septembre) ; à zéro, elle la masque. */
const internet = (amount: number) => saisie('corrige', '2026-09-12', 'Internet', amount, { plannedFlowId: 'flow-internet', plannedDate: '2026-09-12' });
/** Un virement prévu de plus, du compte courant vers la carte des enfants, qui n'a pas de relevé importé. */
const avecVirement = (): Ledger => {
  const l = exampleLedger();
  return { ...l, plannedFlows: [...l.plannedFlows, { ...l.plannedFlows.find((f) => f.id === 'flow-vir-livret')!, id: 'flow-enfants', name: 'Argent de poche', counterpartAccountId: ENFANTS, amount: -3_000, labelPattern: undefined, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-08' } } as never] };
};
const FIN = bilanPeriods(exampleLedger(), LU)[0]!.end;

/** Ce que les opérations en attente ajoutent au solde prévu, à la fin de la période `n`. */
interface Cas {
  dit: string;
  attente: Partial<Record<string, PendingOperation[]>>;
  la?: Operation[];
  livre?: () => Ledger;
  n?: number;
  ajoute: Partial<Record<string, number>>;
}
const CAS: Cas[] = [
  { dit: 'rien ne la dit déjà : elle compte, même datée d’hier', attente: { [P]: [annonce(J(1), 'BOULANGERIE', -700)] }, ajoute: { [P]: -700 } },
  { dit: 'sur un compte sans relevé importé, qui le reste', attente: { [ENFANTS]: [annonce(J(1), 'BOULANGERIE', -700)] }, ajoute: { [ENFANTS]: -700 } },
  { dit: 'déjà importée, à la même date ou à trois jours', attente: { [P]: [annonce(J(1), 'BOULANGERIE', -700)] }, la: [ligne('x', J(4), 'BOULANGERIE', -700)], ajoute: {} },
  { dit: 'deux pareilles, une seule importée', attente: { [P]: [annonce(J(1), 'BOULANGERIE', -700), annonce(J(1), 'BOULANGERIE', -700)] }, la: [ligne('x', J(1), 'BOULANGERIE', -700)], ajoute: { [P]: -700 } },
  { dit: 'deux pareilles, une importée qui rapproche sa saisie : le mouvement est déjà compté une fois, l’autre compte', attente: { [P]: [annonce(J(1), 'BOULANGERIE', -700), annonce(J(1), 'BOULANGERIE', -700)] }, la: [saisie('s', J(1), 'Pain', -700), ligne('x', J(1), 'BOULANGERIE', -700, { resumedOperationId: 's' })], ajoute: { [P]: -700 } },
  { dit: 'deux paiements que leurs dates de carte distinguent', attente: { [P]: [annonce(J(1), 'CB 03/09 BOULANGERIE', -700)] }, la: [ligne('x', J(1), 'CB 01/09 BOULANGERIE', -700)], ajoute: { [P]: -700 } },
  { dit: 'deux pareilles, une seule saisie', attente: { [P]: [annonce(J(1), 'BOULANGERIE', -700), annonce(J(1), 'BOULANGERIE', -700)] }, la: [saisie('s', J(1), 'Pain', -700)], ajoute: { [P]: -700 } },
  { dit: 'la saisie tombe après la fin de la période', attente: { [P]: [annonce(FIN, 'BOULANGERIE', -700)] }, la: [saisie('s', addDays(FIN, 2), 'Pain', -700)], ajoute: { [P]: -700 } },
  { dit: 'la même, à la période suivante', attente: { [P]: [annonce(FIN, 'BOULANGERIE', -700)] }, la: [saisie('s', addDays(FIN, 2), 'Pain', -700)], n: 1, ajoute: {} },
  { dit: 'une occurrence prévue la dit déjà, au montant toléré', attente: { [P]: [annonce(LU, 'VIR CAF', 10_000)] }, ajoute: {} },
  { dit: 'deux pareilles, une seule occurrence', attente: { [P]: [annonce(LU, 'VIR CAF', 10_000), annonce(LU, 'VIR CAF', 10_000)] }, ajoute: { [P]: 10_000 } },
  { dit: 'l’occurrence tombe après la fin de la période', attente: { [P]: [annonce(FIN, 'VIR SALAIRE', 340_000)] }, ajoute: { [P]: 340_000 } },
  { dit: 'la même, à la période suivante', attente: { [P]: [annonce(FIN, 'VIR SALAIRE', 340_000)] }, n: 1, ajoute: {} },
  { dit: 'l’occurrence, corrigée par une saisie d’un autre montant', attente: { [P]: [annonce(J(-5), 'FREE', -7_500)] }, la: [internet(-8_000)], ajoute: {} },
  { dit: 'l’occurrence masquée ne compte pas, et ne la remplace pas', attente: { [P]: [annonce(J(-5), 'FREE', -7_500)] }, la: [internet(0)], ajoute: { [P]: -7_500 } },
  { dit: 'un virement prévu, annoncé des deux côtés', livre: avecVirement, attente: { [P]: [annonce(J(-1), 'VIR', -3_000)], [ENFANTS]: [annonce(J(-1), 'RECU', 3_000)] }, ajoute: {} },
  { dit: 'l’arrivée d’un virement saisi', attente: { [ENFANTS]: [annonce(LU, 'RECU', 5_000)] }, la: [saisie('v', LU, 'Argent', -5_000, { transferAccountId: ENFANTS })], ajoute: {} },
  { dit: 'un virement saisi, annoncé des deux côtés', attente: { [P]: [annonce(LU, 'VIR ENFANTS', -5_000)], [ENFANTS]: [annonce(LU, 'RECU', 5_000)] }, la: [saisie('v', LU, 'Argent', -5_000, { transferAccountId: ENFANTS })], ajoute: {} },
  { dit: 'un virement importé du compte qui l’émet, annoncé des deux côtés', attente: { [P]: [annonce(LU, 'VIR ENFANTS', -5_000)], [ENFANTS]: [annonce(LU, 'RECU', 5_000)] }, la: [ligne('v', LU, 'VIR ENFANTS', -5_000, { transferAccountId: ENFANTS })], ajoute: {} },
  { dit: 'un virement prévu qu’une saisie corrige, annoncé des deux côtés au montant prévu', livre: avecVirement, attente: { [P]: [annonce(J(-1), 'VIR', -3_000)], [ENFANTS]: [annonce(J(-1), 'RECU', 3_000)] }, la: [saisie('v', J(-2), 'Argent de poche', -3_500, { plannedFlowId: 'flow-enfants', plannedDate: '2026-09-08', transferAccountId: ENFANTS })], ajoute: {} },
  { dit: 'deux pareilles, une seule saisie, qui corrige une occurrence', attente: { [P]: [annonce(J(-5), 'FREE', -7_500), annonce(J(-5), 'FREE', -7_500)] }, la: [internet(-7_500)], ajoute: { [P]: -7_500 } },
  { dit: 'une saisie et une occurrence, chacune la sienne, l’occurrence d’abord', attente: { [P]: [annonce(LU, 'VIR CAF', 10_000), annonce(LU, 'VIR PAUL', 10_000)] }, la: [saisie('s', LU, 'Paul me rembourse', 10_000)], ajoute: {} },
  { dit: 'une saisie et une occurrence, chacune la sienne, la saisie d’abord', attente: { [P]: [annonce(LU, 'VIR PAUL', 10_000), annonce(LU, 'VIR CAF', 10_000)] }, la: [saisie('s', LU, 'Paul me rembourse', 10_000)], ajoute: {} },
];

describe('[niveau 1] I2 · #1099 · ce qui est en attente compte une fois et une seule dans le solde prévu, et jamais dans le réel', () => {
  function verifier({ dit, attente, la = [], livre = exampleLedger, n = 0, ajoute }: Cas, enDouble = 0) {
    const base = livre();
    const sans: Ledger = { ...base, operations: [...base.operations, ...la] };
    const avec: Ledger = { ...sans, pending: Object.entries(attente).map(([accountId, operations]) => ({ accountId, readOn: LU, operations: operations! })) };
    const periodes = bilanPeriods(sans, LU);
    const [a, b] = [sans, avec].map((l) => forecastFromReading(l, periodes[n]!, LU)) as [ReturnType<typeof forecastFromReading>, ReturnType<typeof forecastFromReading>];
    expect(b.tirelires, `${dit} : les tirelires`).toEqual(a.tirelires);
    for (const x of b.accounts) {
      const y = a.accounts.find((z) => z.id === x.id)!;
      const plus = ajoute[x.id] ?? 0;
      expect(x.end - y.end + enDouble, `${dit} : ${x.id}`).toBe(plus);
      expect(x.movements.filter((m) => m.origin === 'attente').reduce((s, m) => s + m.amount, 0), `${dit} : le détail`).toBe(plus);
      expect(x.end, `${dit} : départ et mouvements`).toBe(x.start + x.movements.reduce((s, m) => s + m.amount, 0));
      if (x.unallocated !== undefined) expect(x.unallocated - y.unallocated!, `${dit} : au non affecté`).toBe(plus);
      expect([x.start, x.tracked, x.knownUntil, x.awaited, x.unknownBalance], `${dit} : le réel`).toEqual([y.start, y.tracked, y.knownUntil, y.awaited, y.unknownBalance]);
    }
    for (const c of alive(avec.accounts)) expect(accountBalance(c, avec, LU), `${dit} : solde réel`).toBe(accountBalance(c, sans, LU));
    const plan = (l: Ledger) => periodes.map(({ start }) => (({ transfers, lines }) => ({ transfers, lines }))(computePlan(l, start, LU)));
    expect(plan(avec), `${dit} : ce que le budget demande`).toEqual(plan(sans));
  }
  for (const c of CAS) it(`5, 6, 7 · ${c.dit}`, () => verifier(c));
  it.fails('témoin rouge · une opération déjà importée qui compterait encore', () => verifier(CAS[2]!, -700));
});
