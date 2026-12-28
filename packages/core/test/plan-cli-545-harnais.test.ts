/**
 * Harnais d'audit de #545 : ce que l'utilisateur fait au Plan — enregistrer, corriger, garder, reprendre
 * ou supprimer un ordre, enregistrer les choix qui ont cessé, corriger ou masquer une opération prévue,
 * répondre au manque d'une échéance — se fait par la ligne de commande, par le code même de l'écran.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. De niveau 1, comme aux harnais de
 * #464, #527, #528 et #544 (principe 13, D89, I10) : les lectures des points 1 à 5, dont chaque valeur
 * vient de la fonction du cœur que l'écran appelle, sur l'exemple et sur un fichier fabriqué ; chaque
 * geste des points 6 à 12, sous chacune de ses formes, qui écrit par la commande les mêmes lignes que la
 * fonction du cœur que l'écran appelle (point 13) ; ce que la carte n'offre pas, refusé ; les écrans qui
 * prennent du cœur (point 14) et la couverture du point 15. De niveau 0 : retirer la correction d'une
 * opération prévue n'efface que la saisie et l'autre côté de son virement, et une correction reprise
 * par une opération du relevé ne se retire pas (point 11) — effacée à tort, elle serait perdue.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import {
  LedgerStore,
  budgetPeriodContaining,
  computePlan,
  exampleLedger,
  hidePlannedOperation,
  keepOrder,
  lapsedKeptOrders,
  nextPeriod,
  orderInstruction,
  planCardGestures,
  plannedCorrection,
  readAlerts,
  recordOrderPanel,
  recordProposedOrder,
  refusalAnswer,
  removeOperations,
  correctionRemovalIds,
  resumeOrder,
  shortfallGestures,
  smoothingAnswer,
  smoothingTotal,
  withdrawnAnswer,
  writeEcriture,
  writeSmoothingAnswer,
  writeWithdrawnAnswer,
  type DueDateShortfallAlert,
  type Ledger,
  type RowState,
} from '../src/index.js';
import { COMMANDES, executer, type Commande } from '../bin/commandes.js';

const SQL = await initSqlJs();
const RACINE = resolve(import.meta.dirname, '../../..');
const DATE = '2026-09-06';
const NOUVELLES = ['enregistrer-ordre', 'modifier-ordre', 'garder-ordre', 'reprendre-proposition', 'supprimer-ordre', 'enregistrer-choix-cesses', 'corriger-prevue', 'retirer-correction', 'lisser', 'refuser-lissage', 'retirer-reponse'];

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}

/** Un dossier où l'application a posé son export : les comptes de l'exemple, comme le test de #526. */
async function dossier() {
  const app = await LedgerStore.create({ sqlJs: SQL });
  for (const a of exampleLedger().accounts) app.upsert('accounts', a);
  const d = mkdtempSync(join(tmpdir(), 'tirelire-545-'));
  writeFileSync(join(d, 'budget.sqlite'), app.export());
  app.close();
  return { d, fichier: join(d, 'budget.sqlite') };
}

const commande = (nom: string): Commande => COMMANDES.find((c) => c.nom === nom)!;

/** Ce qu'une écriture change, sans horloges, les identifiants neufs remplacés par leur rang. */
function normalise(changes: Array<{ table: string; id: string; change: string; columns: Array<{ column: string; after: unknown }> }>) {
  const neufs = changes.filter((c) => c.change === 'created').map((c) => c.id);
  const remplace = (v: unknown): unknown => (typeof v === 'string' ? neufs.reduce((s, id, i) => s.split(id).join(`#${i}`), v) : v);
  return changes
    .map((c) => ({ table: c.table, id: remplace(c.id), change: c.change, columns: Object.fromEntries(c.columns.map((x) => [x.column, x.column === 'deleted_at' ? !!x.after : remplace(x.after)])) }))
    .sort((a, b) => `${a.table}${a.id}`.localeCompare(`${b.table}${b.id}`));
}

function etat(store: LedgerStore) {
  return new Map(store.rowsNewerThan({}).map((r) => [`${r.t}\u0000${r.id}`, r]));
}
function diff(avant: Map<string, RowState>, apres: Map<string, RowState>) {
  const out = [];
  for (const [cle, a] of apres) {
    const b = avant.get(cle);
    if (b && b.hlc === a.hlc) continue;
    const cols = [...new Set([...Object.keys(b?.v ?? {}), ...Object.keys(a.v)])];
    out.push({
      table: a.t,
      id: a.id,
      change: !b ? 'created' : !b.v['deleted_at'] && a.v['deleted_at'] ? 'deleted' : 'modified',
      columns: cols.map((column) => ({ column, before: b?.v[column] ?? null, after: a.v[column] ?? null })).filter((c) => c.before !== c.after),
    });
  }
  return out;
}

/** Le geste fait par l'écran, sur le fichier : ce que la fonction du cœur que l'écran appelle écrit. */
async function parLEcran(fichier: string, faire: (store: LedgerStore, ledger: Ledger) => void) {
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
  const avant = etat(store);
  faire(store, store.load());
  const changes = diff(avant, etat(store));
  store.close();
  return normalise(changes);
}

/** Le plan de la période que l'écran regarde à son ouverture : celle de la date de lecture, lue à cette date (D52). */
const plan = (ledger: Ledger) => computePlan(ledger, DATE, DATE);
const livret = (ledger: Ledger) => plan(ledger).transfers.find((t) => t.accountId === 'acc-livret')!;
const premierePrevue = (ledger: Ledger) => {
  const p = nextPeriod(budgetPeriodContaining(DATE, ledger.settings.periodStartDay), ledger.settings.periodStartDay);
  const f = computePlan(ledger, p.start, DATE).forecast!;
  return [...f.accounts, ...f.tirelires].flatMap((b) => b.movements).find((m) => m.origin === 'flux' && !!m.flowId && m.date > DATE)!;
};

/** Le geste de l'écran pour chaque commande, sur le fichier de son essai. */
const ECRAN: Record<string, (store: LedgerStore, ledger: Ledger) => void> = {
  'enregistrer-ordre': (s, l) => s.upsert('plannedFlows', recordProposedOrder(l, plan(l), livret(l), coeur.uuidv7())!),
  'modifier-ordre': (s, l) => {
    const t = livret(l);
    const f = l.plannedFlows.find((x) => x.id === t.bankOrder!.flowId)!;
    s.upsert('plannedFlows', recordOrderPanel(l, plan(l), t, coeur.uuidv7(), 62000, f.action!.allocation!.map((a) => ({ ...a, share: a.share.kind === 'fixed' ? { kind: 'fixed', amount: Math.abs(a.share.amount) } : a.share })))!);
  },
  'garder-ordre': (s, l) => s.upsert('plannedFlows', keepOrder(l, livret(l))!),
  'reprendre-proposition': (s, l) => s.upsert('plannedFlows', resumeOrder(l, livret(l))!),
  'supprimer-ordre': (s, l) => s.remove('plannedFlows', plan(l).transfers.find((t) => t.accountId === 'acc-livret-jeune')!.bankOrder!.flowId!),
  'enregistrer-choix-cesses': (s, l) => {
    for (const f of lapsedKeptOrders(l, DATE)) s.upsert('plannedFlows', f);
  },
  'corriger-prevue': (s, l) => {
    const m = premierePrevue(l);
    const r = plannedCorrection(l, m.flowId!, m.date, 1234, m.date);
    if (r.ok) writeEcriture(s, r.patch);
  },
  'retirer-correction': (s, l) => {
    const op = l.operations.find((o) => o.plannedFlowId && o.plannedDate && o.amount !== 0 && o.state === 'locked' && o.origin === 'manual' && !o.id.startsWith('op-'))!;
    const r = removeOperations(l, correctionRemovalIds(l, op), true);
    writeEcriture(s, r.ecriture!);
  },
  lisser: (s, l) => {
    const a = readAlerts(l, { today: DATE }, ['dueDateShortfall']).find((x) => x.code === 'dueDateShortfall' && x.needId === 'need-tf') as DueDateShortfallAlert;
    writeSmoothingAnswer(s, smoothingAnswer(l, a.needId, a.dueDate, a.proposal!));
  },
  'refuser-lissage': (s) => s.upsert('shortfallAnswers', refusalAnswer('need-tf', '2026-10-15')),
  'retirer-reponse': (s, l) => writeWithdrawnAnswer(s, withdrawnAnswer(l, 'reponse:need-tf:2026-10-15')),
};

describe('[niveau 1] #545 · 6 à 13. Chaque geste du Plan, par la commande et par l’écran', () => {
  it('chaque commande nouvelle écrit ; elle propose sans écrire, puis écrit ce qui est validé, les mêmes lignes que l’écran', async () => {
    for (const nom of NOUVELLES) {
      const c = commande(nom);
      expect(c?.ecrit, nom).toBeDefined();
      const { d, fichier } = await dossier();
      const args = [nom, fichier, ...(await c.ecrit!.essai(d))];
      const ecran = await parLEcran(fichier, ECRAN[nom]!);
      const avant = readFileSync(fichier);
      const p = await jouer(args, d);
      expect(p.code, `${nom} : ${p.erreur}`).toBe(0);
      expect(readFileSync(fichier).equals(avant), nom).toBe(true);
      const proposition = p.json();
      expect(normalise(proposition['changes']), nom).toEqual(ecran);
      const e = await jouer([...args, '--valider', proposition['proposal']], d);
      expect(e.code, `${nom} --valider : ${e.erreur}`).toBe(0);
      expect(e.json()['changes']).toEqual(proposition['changes']);
    }
  }, 120_000);
});

describe('[niveau 1] #545 · 13. Ce que la carte n’offre pas, la commande le refuse', () => {
  it('un geste ailleurs : code 1, rien d’écrit, en disant ce que la carte offre', async () => {
    const refus = [
      ['supprimer-ordre', 'garder-ordre', '--compte', 'acc-livret'],
      ['reprendre-proposition', 'garder-ordre', '--compte', 'acc-livret'],
      ['enregistrer-ordre', 'garder-ordre', '--compte', 'acc-marie'],
      ['enregistrer-choix-cesses', 'garder-ordre'],
      ['lisser', 'retirer-reponse', '--besoin', 'need-tf', '--echeance', '2026-10-15'],
      ['refuser-lissage', 'retirer-reponse', '--besoin', 'need-tf', '--echeance', '2026-10-15'],
    ];
    for (const [nom, essai, ...plus] of refus) {
      const { d, fichier } = await dossier();
      const base = await commande(essai!).ecrit!.essai(d);
      const avant = readFileSync(fichier);
      const r = await jouer([nom!, fichier, '--date', DATE, ...plus], d);
      expect(r.code, `${nom} : ${r.sortie}`).toBe(1);
      expect(r.erreur).toContain('Rien n’a été écrit');
      expect(readFileSync(fichier).equals(avant)).toBe(true);
      void base;
    }
    const { d, fichier } = await dossier();
    await commande('garder-ordre').ecrit!.essai(d);
    const r = await jouer(['supprimer-ordre', fichier, '--date', DATE, '--compte', 'acc-livret'], d);
    expect(r.erreur).toContain('« Confirmer mon nouvel ordre », « Garder mon ordre tel quel », « Corriger mon ordre »');
  });

  it('les vérifications de l’écran et les refus du cœur, avec leur message', async () => {
    const { d, fichier } = await dossier();
    const args = await commande('corriger-prevue').ecrit!.essai(d);
    const sans = args.filter((_, i) => args[i] !== '--montant' && args[i - 1] !== '--montant');
    expect((await jouer(['corriger-prevue', fichier, ...sans, '--montant', '-5'], d)).erreur).toContain('Montant invalide (en positif ; zéro la masque).');
    expect((await jouer(['corriger-prevue', fichier, ...sans, '--montant', '5', '--jour', 'aucune'], d)).erreur).toContain('La date est obligatoire.');
    expect((await jouer(['corriger-prevue', fichier, ...sans, '--masquer'], d)).code).toBe(0);
    const deux = JSON.stringify([{ kind: 'variable', tirelireId: 'env-vac' }, { kind: 'variable', tirelireId: 'env-tf' }]);
    const m = await jouer(['modifier-ordre', fichier, '--date', DATE, '--compte', 'acc-livret', '--parts', deux], d);
    expect(m.code).toBe(1);
    expect(m.erreur).toContain('Une seule part peut prendre le reste');
    const e2 = await dossier();
    const l = await commande('lisser').ecrit!.essai(e2.d);
    const tard = await jouer(['lisser', e2.fichier, ...l, '--parts', JSON.stringify([{ date: '2026-12-01', amount: 100 }])], e2.d);
    expect(tard.code).toBe(1);
    expect(tard.erreur).toContain('au plus tard à la date de l’échéance');
    expect((await jouer(['lisser', e2.fichier, ...l, '--parts', JSON.stringify([{ date: '2026-09-10', amount: 0 }])], e2.d)).erreur).toContain('Chaque part est un montant positif.');
    expect(hidePlannedOperation(exampleLedger(), 'inconnu', DATE).message).toBeUndefined();
  });
});

describe('[niveau 1] #545 · 1 à 5. Lire ce que l’écran Plan montre pour décider', () => {
  it('sur l’exemple : la carte du Livret A, ses gestes, sa consigne, le manque et son total, par les fonctions de l’écran', async () => {
    const r = await jouer(['plan', '--exemple', '--date', DATE], '.');
    const doc = r.json();
    const ledger = exampleLedger();
    const t = livret(ledger);
    const carte = doc['cards'].find((c: any) => c.accountId === 'acc-livret');
    expect(carte.gestures.map((g: any) => g.gesture)).toEqual(planCardGestures(ledger, t));
    expect(carte.gestures.map((g: any) => g.gesture)).toEqual(['confirm', 'keep', 'correct']);
    expect(carte.bankOrder).toMatchObject({ amount: 60000, drift: 5500, signaled: true, status: { kind: 'toChange', amount: 66000 } });
    expect(carte.signaledParts).toEqual([{ tirelireId: 'env-vac', tirelireName: 'Vacances', requested: 20000 }]);
    expect(carte.recordedOrders[0].instruction).toEqual(orderInstruction(ledger.plannedFlows.find((f) => f.id === 'flow-vir-livret')!));
    expect(carte.proposal.orderToPlace.instruction).toMatchObject({ label: 'TIRELIRE LIVRET A', day: 28, windowDays: 5 });
    expect(carte.proposal.labelAlreadyShown).toBe(true);
    expect(doc['lapsedKeptOrders']).toEqual([]);
    const tf = doc['shortfalls'].find((s: any) => s.needId === 'need-tf');
    expect(tf.answer.total).toBe(smoothingTotal(tf.answer.parts));
    expect(tf.gestures.map((g: any) => g.gesture)).toEqual(shortfallGestures(readAlerts(ledger, { today: DATE }, ['dueDateShortfall'])[0] as DueDateShortfallAlert));
    expect(doc['forecast']).toBeNull();
    const oct = (await jouer(['plan', '--exemple', '--date', DATE, '--periode', '2026-10-10'], '.')).json();
    const mouvements = [...oct['forecast'].accounts, ...oct['forecast'].tirelires].flatMap((b: any) => b.movements);
    expect(mouvements.filter((m: any) => m.origin === 'flux').every((m: any) => m.correctable)).toBe(true);
    expect(mouvements.filter((m: any) => m.origin !== 'flux').every((m: any) => !m.correctable)).toBe(true);
  });

  it('les choix qui ont cessé se lisent sans s’écrire ; une correction se lit avec l’opération prévue qu’elle corrige', async () => {
    const { d, fichier } = await dossier();
    await commande('enregistrer-choix-cesses').ecrit!.essai(d);
    const avant = readFileSync(fichier);
    const doc = (await jouer(['plan', fichier, '--date', DATE], d)).json();
    expect(doc['lapsedKeptOrders']).toEqual([{ flowId: 'flow-vir-livret', flowName: 'Virement Livret A' }]);
    expect(readFileSync(fichier).equals(avant)).toBe(true);
    const e = await dossier();
    const args = await commande('retirer-correction').ecrit!.essai(e.d);
    const op = args[args.indexOf('--operation') + 1];
    const oct = (await jouer(['plan', e.fichier, '--date', DATE, '--periode', '2026-10-10'], e.d)).json();
    const corrige = [...oct['forecast'].accounts, ...oct['forecast'].tirelires].flatMap((b: any) => b.movements).find((m: any) => m.operationId === op);
    expect(corrige.corrects).toMatchObject({ hidden: false });
  });

  it('sur un fichier fabriqué : un compte sans ordre offre « Enregistrer » et « Modifier avant d’enregistrer » ; l’ordre nouveau s’ancre sur la période en cours', async () => {
    const { d, fichier } = await dossier();
    const store = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
    store.upsert('tirelires', { id: 'tir-essai', name: 'Projet inventé', placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-08-01' });
    store.upsert('needs', { id: 'bes-essai', tirelireId: 'tir-essai', kind: 'recurring', amount: 12345, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-01' }, priority: 20 });
    writeFileSync(fichier, store.export());
    store.close();
    const doc = (await jouer(['plan', fichier, '--date', DATE, '--periode', '2026-11-10'], d)).json();
    const carte = doc['cards'].find((c: any) => c.accountId === 'acc-livret');
    expect(carte.gestures.map((g: any) => g.gesture)).toEqual(['record', 'modifyBeforeRecord']);
    const args = ['modifier-ordre', fichier, '--date', DATE, '--periode', '2026-11-10', '--compte', 'Livret A', '--montant', '13000'];
    const p = await jouer(args, d);
    expect(p.code, p.erreur).toBe(0);
    const prop = p.json();
    expect(prop['gesture']).toBe('modifyBeforeRecord');
    expect(prop['order'].amount).toBe(-13000);
    expect(prop['allocation'].unallocated).toBe(13000 - 12345);
    expect(budgetPeriodContaining(prop['order'].periodicity.anchorDate, 1).start).toBe(budgetPeriodContaining(DATE, 1).start);
    const e = await jouer([...args, '--valider', prop['proposal']], d);
    expect(e.code, e.erreur).toBe(0);
  });
});

describe('[niveau 1] #545 · 14 et 15. Les écrans prennent du cœur, chaque fonction est faite', () => {
  const lire = (f: string) => readFileSync(join(RACINE, f), 'utf8');
  it('le Plan, le manque, la consigne et l’assistant appellent le cœur', () => {
    const plan = lire('apps/web/src/views/Plan.svelte');
    for (const f of ['hasUserData(', 'planCardGestures(', 'recordProposedOrder(', 'recordOrderPanel(', 'orderPanelStart(', 'bankOrderStatus(', 'proposedOrder(']) expect(plan).toContain(f);
    expect(plan).not.toMatch(/correctPlannedOperation|standingTransferFlow|keepStandingOrder|roundOrderUp/);
    // La correction d'une opération prévue a suivi le solde prévu dans « Où j’en suis » du Bilan (#473, point 2).
    const situation = lire('apps/web/src/lib/BilanSituation.svelte');
    for (const f of ['plannedCorrection(', 'hidePlannedOperation(', 'correctionRemovalIds(']) expect(situation).toContain(f);
    expect(situation).not.toMatch(/correctPlannedOperation/);
    const manque = lire('apps/web/src/lib/Manque.svelte');
    for (const f of ['smoothingTotal', 'readSmoothingParts(', 'shortfallGestures(']) expect(manque).toContain(f);
    expect(lire('apps/web/src/lib/consigneOrdre.ts')).toContain('orderInstruction(f)');
    // Les ordres à poser du résumé passent au cœur avec les calculs de l'assistant (#546) : l'assistant les prend de lui, qui les lit par `orderToPlace`.
    expect(lire('apps/web/src/views/Wizard.svelte')).toContain('ordresAPoserDuResume(app.assistantPlan');
    expect(lire('packages/core/src/assistant-resume.ts')).toContain('orderToPlace(plan');
  });

  it('chaque fonction du cœur qu’ils appellent est faite par une commande ; témoin : une table sans « plan » rougit', () => {
    const FICHIERS = ['apps/web/src/views/Plan.svelte', 'apps/web/src/lib/Manque.svelte', 'apps/web/src/lib/consigneOrdre.ts', 'apps/web/src/lib/ConsigneOrdre.svelte'];
    const ETAT = ['lapsedKeptOrders', 'smoothingAnswer', 'refusalAnswer', 'withdrawnAnswer', 'writeSmoothingAnswer', 'writeWithdrawnAnswer'];
    const appelees = (f: string): string[] =>
      [...lire(f).matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*'@tirelire\/core'/g)]
        .flatMap((m) => m[1]!.split(','))
        .map((n) => n.trim())
        .filter((n) => n && !n.startsWith('type '))
        .map((n) => n.split(/\s+as\s+/)[0]!.trim())
        .filter((n) => typeof (coeur as Record<string, unknown>)[n] === 'function');
    const etat = lire('apps/web/src/lib/state.svelte.ts');
    for (const n of ETAT) expect(etat).toContain(`${n}(`);
    const manques = (table: readonly Commande[]) => {
      const faites = new Set<unknown>(table.flatMap((c) => c.fait));
      return [...FICHIERS.flatMap((f) => appelees(f).map((n) => [f, n] as const)), ...ETAT.map((n) => ['state', n] as const)].filter(([, n]) => !faites.has((coeur as Record<string, unknown>)[n])).map(([f, n]) => `${f} : ${n}`);
    };
    expect(manques(COMMANDES)).toEqual([]);
    expect(manques(COMMANDES.filter((c) => c.nom !== 'plan'))).toContain('apps/web/src/views/Plan.svelte : hasUserData');
  });
});

// ── Ajouts de l'auditeur ──────────────────────────────────────────────────────────────────────

/** Le fichier d'un essai de la table (#526) : l'exemple écrit dans l'export, puis ce que `apres` y écrit. */
async function exemple(apres?: (store: LedgerStore, ledger: Ledger) => void) {
  const f = await dossier();
  await commande('retirer-reponse').ecrit!.essai(f.d);
  if (apres) await ecrireDans(f.fichier, apres);
  return f;
}
async function ecrireDans(fichier: string, faire: (store: LedgerStore, ledger: Ledger) => void) {
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
  faire(store, store.load());
  writeFileSync(fichier, store.export());
  store.close();
}
/** Un fichier fabriqué (D84) : les comptes de l'exemple, une tirelire inventée sur le Livret A, sans ordre. */
async function fabrique() {
  const f = await dossier();
  await ecrireDans(f.fichier, (store) => {
    store.upsert('tirelires', { id: 'tir-essai', name: 'Projet inventé', placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-08-01' });
    store.upsert('tirelires', { id: 'tir-autre', name: 'Autre inventée', placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-08-01' });
    store.upsert('needs', { id: 'bes-essai', tirelireId: 'tir-essai', kind: 'recurring', amount: 12345, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-01' }, priority: 20 });
    store.upsert('needs', { id: 'bes-autre', tirelireId: 'tir-autre', kind: 'recurring', amount: 4000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-01' }, priority: 30 });
  });
  return f;
}
const charger = async (fichier: string) => {
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
  const l = store.load();
  store.close();
  return l;
};
/** Le plan de la période qui contient `jour`, lu comme l'écran Plan le lit à la date de l'exemple (D52). */
const planDe = (l: Ledger, jour: string) => computePlan(l, coeur.periodReadingDate(budgetPeriodContaining(jour, l.settings.periodStartDay), DATE), DATE);
const carteDe = (l: Ledger, jour: string, compte = 'acc-livret') => planDe(l, jour).transfers.find((t) => t.accountId === compte)!;
const noms = (l: Ledger) => ({ tirelires: coeur.alive(l.tirelires), categories: coeur.alive(l.categories), retirees: l.tirelires.filter((t) => t.deletedAt) });
const sansId = <T extends { id: string }>({ id: _id, ...reste }: T) => reste;

/** Joue la commande, vérifie qu'elle propose sans écrire et qu'elle écrit les lignes du geste de l'écran ; rend la proposition. */
async function memeLignes(fichier: string, d: string, args: string[], ecran: (store: LedgerStore, ledger: Ledger) => void) {
  const attendu = await parLEcran(fichier, ecran);
  const avant = readFileSync(fichier);
  const p = await jouer([args[0]!, fichier, '--date', DATE, ...args.slice(1)], d);
  expect(p.code, `${args.join(' ')} : ${p.erreur}`).toBe(0);
  expect(readFileSync(fichier).equals(avant)).toBe(true);
  const proposition = p.json();
  expect(normalise(proposition['changes']), args[0]).toEqual(attendu);
  expect(attendu.length, args[0]).toBeGreaterThan(0);
  const e = await jouer([args[0]!, fichier, '--date', DATE, ...args.slice(1), '--valider', proposition['proposal']], d);
  expect(e.code, e.erreur).toBe(0);
  return proposition;
}

describe('[niveau 1] #545 · 6, 7, 11, 12 et 13. Chaque forme de chaque geste, les mêmes lignes que l’écran', () => {
  it('6. « Enregistrer mon ordre permanent » sur un fichier fabriqué, la période regardée à venir : l’ordre s’ancre sur la période en cours', async () => {
    const { d, fichier } = await fabrique();
    const p = await memeLignes(fichier, d, ['enregistrer-ordre', '--compte', 'acc-livret', '--periode', '2026-11-10'], (s, l) =>
      s.upsert('plannedFlows', recordProposedOrder(l, planDe(l, '2026-11-10'), carteDe(l, '2026-11-10'), coeur.uuidv7())!),
    );
    expect(p['gesture']).toBe('record');
    expect(budgetPeriodContaining(p['order'].periodicity.anchorDate, 1).start).toBe(budgetPeriodContaining(DATE, 1).start);
    expect(p['instruction']).toEqual(orderInstruction({ id: p['flowId'], ...p['order'] }));
    expect(p['allocation'].lines.length).toBe(2);
  });

  it('6 et 7. un choix de garder qui a cessé : confirmer ou corriger l’ordre y met fin', async () => {
    const garde = (s: LedgerStore, l: Ledger) => s.upsert('plannedFlows', { ...l.plannedFlows.find((x) => x.id === 'flow-vir-livret')!, kept: { amount: 10000 } });
    for (const [nom, ecran] of [
      ['enregistrer-ordre', (s: LedgerStore, l: Ledger) => s.upsert('plannedFlows', recordProposedOrder(l, plan(l), livret(l), coeur.uuidv7())!)],
      ['modifier-ordre', (s: LedgerStore, l: Ledger) => {
        const f = l.plannedFlows.find((x) => x.id === 'flow-vir-livret')!;
        s.upsert('plannedFlows', recordOrderPanel(l, plan(l), livret(l), coeur.uuidv7(), Math.abs(f.amount), f.action!.allocation!.map((a) => ({ ...a, share: a.share.kind === 'fixed' ? { kind: 'fixed', amount: Math.abs(a.share.amount) } : a.share })))!);
      }],
    ] as const) {
      const { d, fichier } = await exemple(garde);
      expect((await charger(fichier)).plannedFlows.find((x) => x.id === 'flow-vir-livret')!.kept).toBeDefined();
      const p = await memeLignes(fichier, d, [nom, '--compte', 'acc-livret'], ecran);
      expect(p['order'].kept, nom).toBeUndefined();
      expect((await charger(fichier)).plannedFlows.find((x) => x.id === 'flow-vir-livret')!.kept, nom).toBeUndefined();
    }
  });

  it('7. « Modifier avant d’enregistrer » avec des parts données : la ventilation lue, le non affecté sur le compte d’accueil', async () => {
    const { d, fichier } = await fabrique();
    const parts = [{ kind: 'fixed' as const, tirelireId: 'tir-essai', amount: 10000 }, { kind: 'percent' as const, tirelireId: 'tir-autre', pct: 10 }];
    const p = await memeLignes(fichier, d, ['modifier-ordre', '--compte', 'acc-livret', '--periode', '2026-11-10', '--montant', '20000', '--parts', JSON.stringify(parts)], (s, l) => {
      const c = coeur.checkOrderCorrection(20000, parts, noms(l));
      if (!c.ok) throw new Error(c.message);
      s.upsert('plannedFlows', recordOrderPanel(l, planDe(l, '2026-11-10'), carteDe(l, '2026-11-10'), coeur.uuidv7(), c.amount, c.allocation)!);
    });
    expect(p['gesture']).toBe('modifyBeforeRecord');
    expect(p['allocation'].lines.map((x: any) => x.amount)).toEqual([10000, 2000]);
    expect(p['allocation'].unallocated).toBe(8000);
  });

  it('7. « Modifier avant d’enregistrer » sans parts : la ventilation que le plan propose pour ce montant', async () => {
    const { d, fichier } = await fabrique();
    await memeLignes(fichier, d, ['modifier-ordre', '--compte', 'acc-livret', '--periode', '2026-11-10', '--montant', '10000'], (s, l) => {
      const t = carteDe(l, '2026-11-10');
      const pl = planDe(l, '2026-11-10');
      const c = coeur.checkOrderCorrection(10000, coeur.orderPartsOf(coeur.proposedOrderAllocation(pl, t, 10000)), noms(l));
      if (!c.ok) throw new Error(c.message);
      s.upsert('plannedFlows', recordOrderPanel(l, pl, t, coeur.uuidv7(), c.amount, c.allocation)!);
    });
    // Le montant ne couvre pas ce que le budget demande : la ventilation proposée pour lui n'est pas celle de la proposition.
    const l = await charger(fichier);
    expect(coeur.proposedOrderAllocation(planDe(l, '2026-11-10'), carteDe(l, '2026-11-10'), 10000)).not.toEqual(carteDe(l, '2026-11-10').proposal!.allocation);
  });

  it('11. « Masquer » une opération prévue, puis « Rétablir l’opération prévue »', async () => {
    const { d, fichier } = await exemple();
    const l0 = await charger(fichier);
    const m = premierePrevue(l0);
    const p = await memeLignes(fichier, d, ['corriger-prevue', '--flux', m.flowId!, '--occurrence', m.date, '--masquer'], (s, l) => writeEcriture(s, hidePlannedOperation(l, m.flowId!, m.date).patch));
    expect(p['gesture']).toBe('hide');
    const masque = (await charger(fichier)).operations.find((o) => o.plannedFlowId === m.flowId && o.plannedDate === m.date && !o.deletedAt)!;
    expect(masque.amount).toBe(0);
    const r = await memeLignes(fichier, d, ['retirer-correction', '--operation', masque.id], (s, l) => writeEcriture(s, removeOperations(l, correctionRemovalIds(l, masque), false).ecriture!));
    expect(r['gesture']).toBe('restore');
  });

  it('12. « Modifier » le lissage : les parts données ; « Revenir sur le refus »', async () => {
    const retire = (s: LedgerStore, l: Ledger) => writeWithdrawnAnswer(s, withdrawnAnswer(l, 'reponse:need-tf:2026-10-15'));
    const parts = [{ date: '2026-09-10', amount: 3000 }, { date: '2026-10-01', amount: 2000 }];
    const a = await exemple(retire);
    const p = await memeLignes(a.fichier, a.d, ['lisser', '--besoin', 'need-tf', '--echeance', '2026-10-15', '--parts', JSON.stringify(parts)], (s, l) => writeSmoothingAnswer(s, smoothingAnswer(l, 'need-tf', '2026-10-15', parts)));
    expect(p['total']).toBe(5000);
    expect(p['parts']).toEqual(parts);
    const b = await exemple((s, l) => {
      retire(s, l);
      s.upsert('shortfallAnswers', refusalAnswer('need-tf', '2026-10-15'));
    });
    const r = await memeLignes(b.fichier, b.d, ['retirer-reponse', '--besoin', 'need-tf', '--echeance', '2026-10-15'], (s, l) => {
      const id = readAlerts(l, { today: DATE }, ['dueDateShortfall']).find((x): x is DueDateShortfallAlert => x.code === 'dueDateShortfall' && x.needId === 'need-tf')!.answer!.answerId;
      writeWithdrawnAnswer(s, withdrawnAnswer(l, id));
    });
    expect(r['gesture']).toBe('withdrawRefusal');
  });

  it('10. une autre commande n’écrit pas les choix qui ont cessé', async () => {
    const { d, fichier } = await exemple((s, l) => s.upsert('plannedFlows', { ...l.plannedFlows.find((x) => x.id === 'flow-vir-livret')!, kept: { amount: 10000 } }));
    const m = premierePrevue(await charger(fichier));
    const p = await jouer(['corriger-prevue', fichier, '--date', DATE, '--flux', m.flowId!, '--occurrence', m.date, '--masquer'], d);
    expect(p.code, p.erreur).toBe(0);
    expect(p.json()['changes'].some((c: any) => c.table === 'planned_flows' || c.table === 'plannedFlows')).toBe(false);
  });
});

describe('[niveau 1] #545 · 1 à 5 et 13. Chaque valeur lue vient de la fonction du cœur que l’écran appelle', () => {
  /** Compare la lecture `plan` à ce que les fonctions de l'écran rendent sur la même base, à la même date. */
  function commeLEcran(doc: Record<string, any>, l: Ledger, jour: string) {
    const periode = budgetPeriodContaining(jour, l.settings.periodStartDay);
    const pl = planDe(l, jour);
    const alertes = readAlerts(l, { today: DATE, from: periode.start }, [...coeur.PLAN_WARNING_CODES, 'dueDateShortfall', 'missingFlow', 'transferToOrder']);
    expect(doc['hasUserData']).toBe(coeur.hasUserData(l));
    expect(doc['cards'].map((c: any) => c.accountId)).toEqual(pl.transfers.map((t) => t.accountId));
    for (const t of pl.transfers) {
      const c = doc['cards'].find((x: any) => x.accountId === t.accountId);
      expect(c.requested).toBe(t.permanent);
      expect(c.gestures.map((g: any) => g.gesture)).toEqual(planCardGestures(l, t));
      expect(c.gestures.map((g: any) => g.button)).toEqual(planCardGestures(l, t).map((g) => coeur.PLAN_CARD_GESTURES[g]));
      expect(c.bankOrder?.status ?? undefined).toEqual(coeur.bankOrderStatus(t, l.settings.orderRounding));
      expect(c.signaledParts.map((p: any) => [p.tirelireId, p.requested])).toEqual([...coeur.signaledPartRequests(t)]);
      expect(c.recordedOrders.map((o: any) => o.flowId)).toEqual(coeur.recordedOrders(l, t).map((f) => f.id));
      for (const [i, f] of coeur.recordedOrders(l, t).entries()) expect(c.recordedOrders[i].instruction).toEqual(orderInstruction(f));
      const propose = t.proposal && coeur.proposalShown(t) ? coeur.proposedOrder(l, pl, t) : undefined;
      expect(!!c.proposal).toBe(!!t.proposal && coeur.proposalShown(t));
      if (c.proposal) {
        expect(c.proposal.amount).toBe(t.proposal!.amount);
        expect(!!c.proposal.orderToPlace).toBe(!!propose);
        if (propose) expect(c.proposal.orderToPlace.order).toMatchObject(sansId(propose.flow));
        if (propose) expect(c.proposal.orderToPlace.instruction).toEqual(orderInstruction(propose.flow));
        expect(c.proposal.labelAlreadyShown).toBe(!!propose?.labelAlreadyShown);
      }
      // La commande dit aussi l'opération qui rapproche l'occurrence, par son libellé.
      expect(c.occurrences).toEqual((t.occurrences ?? []).map((o) => (o.operationId ? { ...o, operationLabel: l.operations.find((x) => x.id === o.operationId)!.label } : o)));
      const virements = c.proposal && !t.bankOrder ? (coeur.transfersToOrderByAccount(alertes).get(t.accountId) ?? []) : [];
      expect(c.transfersToOrder.map((v: any) => v.operationId)).toEqual(virements.map((v) => v.operationId));
    }
    expect(doc['lapsedKeptOrders'].map((x: any) => x.flowId)).toEqual(lapsedKeptOrders(l, DATE).map((f) => f.id));
    const prevu = pl.forecast;
    expect(!!doc['forecast']).toBe(!!prevu);
    if (prevu) {
      const lus = [...doc['forecast'].accounts, ...doc['forecast'].tirelires].flatMap((b: any) => b.movements);
      const vrais = [...prevu.accounts, ...prevu.tirelires].flatMap((b) => b.movements);
      expect(lus.length).toBe(vrais.length);
      vrais.forEach((m, i) => {
        const c = coeur.movementCorrection(l, m);
        expect(lus[i].amount).toBe(m.amount);
        expect(lus[i].correctable).toBe(c.correctable);
        expect(lus[i].corrects?.flowId).toBe(c.correction?.plannedFlowId);
      });
      expect(doc['forecast'].accounts.map((a: any) => a.balance ?? a.forecast)).toEqual(prevu.accounts.map((a: any) => a.balance ?? a.forecast));
    }
    const manques = coeur.shortfallsSignaledIn(alertes, periode.key);
    expect(doc['shortfalls'].map((s: any) => [s.needId, s.dueDate, s.amount])).toEqual(manques.map((a) => [a.needId, a.dueDate, a.amount]));
    manques.forEach((a, i) => {
      expect(doc['shortfalls'][i].gestures.map((g: any) => g.gesture)).toEqual(shortfallGestures(a));
      expect(doc['shortfalls'][i].proposal?.total ?? null).toBe(a.proposal ? smoothingTotal(a.proposal) : null);
      expect(doc['shortfalls'][i].answer?.answerId ?? null).toBe(a.answer?.answerId ?? null);
    });
    return { cartes: pl.transfers.length, prevu: !!prevu, manques: manques.length };
  }

  it('sur l’exemple, la période en cours et la suivante ; sur l’exemple avec un choix cessé, une correction et un refus', async () => {
    const vus = { cartes: 0, prevu: 0, manques: 0 };
    const compter = (r: { cartes: number; prevu: boolean; manques: number }) => ((vus.cartes += r.cartes), (vus.prevu += +r.prevu), (vus.manques += r.manques));
    for (const jour of [DATE, '2026-10-10']) compter(commeLEcran((await jouer(['plan', '--exemple', '--date', DATE, '--periode', jour], '.')).json(), exampleLedger(), jour));
    const { d, fichier } = await exemple((s, l) => {
      s.setSetting('orderRounding', 3000);
      s.upsert('plannedFlows', { ...l.plannedFlows.find((x) => x.id === 'flow-vir-livret')!, kept: { amount: 10000 } });
      const m = premierePrevue(l);
      writeEcriture(s, hidePlannedOperation(l, m.flowId!, m.date).patch);
      writeWithdrawnAnswer(s, withdrawnAnswer(l, 'reponse:need-tf:2026-10-15'));
      s.upsert('shortfallAnswers', refusalAnswer('need-tf', '2026-10-15'));
    });
    const l = await charger(fichier);
    expect(lapsedKeptOrders(l, DATE).length).toBe(1);
    // Le pas d'arrondi de ce fichier : le montant auquel passer l'ordre chez la banque en dépend.
    expect(coeur.bankOrderStatus(planDe(l, DATE).transfers.find((t) => t.accountId === 'acc-livret')!, l.settings.orderRounding)).toEqual({ kind: 'toChange', amount: 66000 });
    for (const jour of [DATE, '2026-10-10']) compter(commeLEcran((await jouer(['plan', fichier, '--date', DATE, '--periode', jour], d)).json(), l, jour));
    expect(vus.cartes).toBeGreaterThan(0);
    expect(vus.prevu).toBeGreaterThan(0);
    expect(vus.manques).toBeGreaterThan(0);
  });

  it('sur un fichier fabriqué : la carte sans ordre, la période en cours et une à venir', async () => {
    const { d, fichier } = await fabrique();
    const l = await charger(fichier);
    for (const jour of [DATE, '2026-11-10']) commeLEcran((await jouer(['plan', fichier, '--date', DATE, '--periode', jour], d)).json(), l, jour);
  });
});

describe('[niveau 0] #545 · 11. Retirer une correction n’efface qu’elle', () => {
  it('un virement corrigé : la saisie et l’autre côté seulement ; repris par une opération du relevé, il ne se retire pas', async () => {
    const { d, fichier } = await exemple();
    const occurrence = (await charger(fichier)).plannedFlows.find((f) => f.id === 'flow-vir-livret')!;
    expect(occurrence.kind).toBe('transfer');
    const p = await jouer(['corriger-prevue', fichier, '--date', DATE, '--flux', 'flow-vir-livret', '--occurrence', '2026-10-28', '--montant', '61000'], d);
    expect(p.code, p.erreur).toBe(0);
    expect((await jouer(['corriger-prevue', fichier, '--date', DATE, '--flux', 'flow-vir-livret', '--occurrence', '2026-10-28', '--montant', '61000', '--valider', p.json()['proposal']], d)).code).toBe(0);
    const nov = await jouer(['corriger-prevue', fichier, '--date', DATE, '--flux', 'flow-vir-livret', '--occurrence', '2026-11-28', '--montant', '62000'], d);
    expect((await jouer(['corriger-prevue', fichier, '--date', DATE, '--flux', 'flow-vir-livret', '--occurrence', '2026-11-28', '--montant', '62000', '--valider', nov.json()['proposal']], d)).code).toBe(0);
    const l = await charger(fichier);
    const saisie = l.operations.find((o) => o.plannedFlowId === 'flow-vir-livret' && o.plannedDate === '2026-10-28' && !o.deletedAt)!;
    const jumelle = l.operations.find((o) => o.id === saisie.transferOperationId)!;
    expect(jumelle.transferOperationId).toBe(saisie.id);
    const leurs = new Set([saisie.id, jumelle.id]);
    const parts = new Set(l.subOperations.filter((s) => leurs.has(s.operationId)).map((s) => s.id));

    // Reprise par une opération du relevé : le solde prévu ne la montre plus comme une correction, comme à l'écran ; refusée, rien d'écrit.
    const repris = await dossier();
    writeFileSync(repris.fichier, readFileSync(fichier));
    await ecrireDans(repris.fichier, (s) =>
      s.upsert('operations', { ...jumelle, id: 'op-releve-inventee', origin: 'imported', label: 'VIR INVENTE', resumedOperationId: saisie.id, transferOperationId: undefined, plannedFlowId: undefined, plannedDate: undefined, state: 'reconciled' } as never),
    );
    const avant = readFileSync(repris.fichier);
    const refus = await jouer(['retirer-correction', repris.fichier, '--date', DATE, '--operation', saisie.id], repris.d);
    expect(refus.code).toBe(1);
    expect(refus.erreur).toContain('Rien n’a été écrit');
    expect(readFileSync(repris.fichier).equals(avant)).toBe(true);

    // Sans reprise : seules la saisie, l'autre côté et leurs parts sont effacées.
    const r = await jouer(['retirer-correction', fichier, '--date', DATE, '--operation', saisie.id], d);
    expect(r.code, r.erreur).toBe(0);
    const changes = r.json()['changes'] as Array<{ table: string; id: string; change: string }>;
    expect(changes.length).toBeGreaterThanOrEqual(2);
    for (const c of changes) {
      expect(c.change, `${c.table} ${c.id}`).toBe('deleted');
      expect(leurs.has(c.id) || parts.has(c.id), `${c.table} ${c.id}`).toBe(true);
    }
    expect(changes.filter((c) => leurs.has(c.id)).length).toBe(2);
    expect((await jouer(['retirer-correction', fichier, '--date', DATE, '--operation', saisie.id, '--valider', r.json()['proposal']], d)).code).toBe(0);
    const apres = await charger(fichier);
    expect(coeur.alive(apres.operations).length).toBe(coeur.alive(l.operations).length - 2);
  });
});
