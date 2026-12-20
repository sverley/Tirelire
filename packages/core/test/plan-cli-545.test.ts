/**
 * Tests du codeur de #545 : ce que l'utilisateur fait au Plan — enregistrer, corriger, garder, reprendre
 * ou supprimer un ordre, enregistrer les choix qui ont cessé, corriger ou masquer une opération prévue,
 * répondre au manque d'une échéance — se fait par la ligne de commande, par le code même de l'écran.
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

describe('[niveau 4] #545 · 6 à 13. Chaque geste du Plan, par la commande et par l’écran', () => {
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

describe('[niveau 4] #545 · 13. Ce que la carte n’offre pas, la commande le refuse', () => {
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

describe('[niveau 4] #545 · 1 à 5. Lire ce que l’écran Plan montre pour décider', () => {
  it('sur l’exemple : la carte du Livret A, ses gestes, sa consigne, le manque et son total, par les fonctions de l’écran', async () => {
    const r = await jouer(['plan', '--exemple', '--date', DATE], '.');
    const doc = r.json();
    const ledger = exampleLedger();
    const t = livret(ledger);
    const carte = doc['cards'].find((c: any) => c.accountId === 'acc-livret');
    expect(carte.gestures.map((g: any) => g.gesture)).toEqual(planCardGestures(ledger, t));
    expect(carte.gestures.map((g: any) => g.gesture)).toEqual(['confirm', 'keep', 'correct']);
    expect(carte.bankOrder).toMatchObject({ amount: 60000, drift: 5000, signaled: true, status: { kind: 'toChange', amount: 65000 } });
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
    store.upsert('tirelires', { id: 'tir-essai', name: 'Projet inventé', placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalance: 0, openingDate: '2026-08-01' });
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
    expect(budgetPeriodContaining(prop['order'].periodicity.anchorDate, 1).start <= DATE).toBe(true);
    const e = await jouer([...args, '--valider', prop['proposal']], d);
    expect(e.code, e.erreur).toBe(0);
  });
});

describe('[niveau 4] #545 · 14 et 15. Les écrans prennent du cœur, chaque fonction est faite', () => {
  const lire = (f: string) => readFileSync(join(RACINE, f), 'utf8');
  it('le Plan, le manque, la consigne et l’assistant appellent le cœur', () => {
    const plan = lire('apps/web/src/views/Plan.svelte');
    for (const f of ['hasUserData(', 'planCardGestures(', 'recordProposedOrder(', 'recordOrderPanel(', 'orderPanelStart(', 'plannedCorrection(', 'hidePlannedOperation(', 'correctionRemovalIds(', 'bankOrderStatus(', 'proposedOrder(']) expect(plan).toContain(f);
    expect(plan).not.toMatch(/correctPlannedOperation|standingTransferFlow|keepStandingOrder|roundOrderUp/);
    const manque = lire('apps/web/src/lib/Manque.svelte');
    for (const f of ['smoothingTotal', 'readSmoothingParts(', 'shortfallGestures(']) expect(manque).toContain(f);
    expect(lire('apps/web/src/lib/consigneOrdre.ts')).toContain('orderInstruction(f)');
    expect(lire('apps/web/src/views/Wizard.svelte')).toContain('orderToPlace(app.assistantPlan');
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
