/**
 * Harnais d'audit de #866 : corriger une saisie ne défait son rapprochement que si sa nature, son compte ou sa
 * contrepartie changent. Composé des tests du codeur, complétés ; les numéros sont ceux du « Fait quand ».
 * L'exemple de l'application, et des données inventées (D84). L'écran a son fichier.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  applyPatchToLedger, correctPlannedOperation, countedOperations, emptyLedger, entryNature, entryPart, entryUnlinks, indexLedger, saveEntry, tirelireBalance, transferRepartitions,
  type Account, type EntryFields, type Ledger, type Operation, type Patch,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { exempleSansReleve } from './exemple-sans-releve.js';
import { relie } from './jeu-d-essai.js';

const SALAIRE = exempleSansReleve().operations.find((o) => o.label === 'VIR SALAIRE AOUT')!.id;
const op = (l: Ledger, id: string) => l.operations.find((o) => o.id === id)!;
const champs = (l: Ledger, id: string, plus: Partial<EntryFields> = {}): EntryFields => {
  const o = op(l, id);
  return { accountId: o.accountId, date: o.date, label: o.label, nature: entryNature(l, o), amount: Math.abs(o.amount), ...(o.transferAccountId ? { transferAccountId: o.transferAccountId } : {}), ...plus };
};
const enregistre = (l: Ledger, id: string, plus: Partial<EntryFields> = {}) => {
  const r = saveEntry(l, champs(l, id, plus), id);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.ecriture as Patch);
};
const reprise = (l: Ledger, id: string) => [op(l, id).plannedFlowId, op(l, id).plannedDate];

describe('#866 · corriger une saisie garde ce qu’elle rapproche', () => {
  it('[niveau 0] libellé, date, montant, catégorie et tirelire, un seul ou tous : la même occurrence reste rapprochée (point 1)', () => {
    const l = exempleSansReleve();
    const tirelireId = l.tirelires[0]!.id;
    const categoryId = l.categories[0]!.id;
    const tous = { label: 'Autre', date: '2026-10-20', amount: 1, categoryId, tirelireId };
    for (const plus of [{ label: 'Autre' }, { date: '2026-10-20' }, { amount: 1 }, { categoryId }, { tirelireId }, tous]) {
      expect(entryUnlinks(l, SALAIRE, champs(l, SALAIRE, plus))).toBeUndefined();
      expect(reprise(enregistre(l, SALAIRE, plus), SALAIRE), JSON.stringify(plus)).toEqual(['flow-salaire', '2026-08-28']);
    }
  });

  it('[niveau 1] la nature, le compte ou la contrepartie changés : l’occurrence redevient libre, et la phrase la nomme (points 2 et 3)', () => {
    const l = exempleSansReleve();
    const autre = l.accounts.find((a) => a.id !== op(l, SALAIRE).accountId)!.id;
    for (const plus of [{ nature: 'expense' as const }, { nature: 'transfer' as const, transferAccountId: autre }, { accountId: autre }]) {
      expect(entryUnlinks(l, SALAIRE, champs(l, SALAIRE, plus))).toMatchObject({ flowId: 'flow-salaire', occurrenceDate: '2026-08-28', message: expect.stringContaining('28 août 2026') });
      expect(entryUnlinks(l, SALAIRE, champs(l, SALAIRE, plus))!.message).toContain(l.plannedFlows.find((f) => f.id === 'flow-salaire')!.name);
      expect(reprise(enregistre(l, SALAIRE, plus), SALAIRE)).toEqual([undefined, undefined]);
    }
    const virement = enregistre(l, SALAIRE, {});
    Object.assign(op(virement, SALAIRE), { transferAccountId: autre, amount: -100 });
    const tiers = virement.accounts.find((a) => a.id !== autre && a.id !== op(virement, SALAIRE).accountId)!.id;
    expect(entryUnlinks(virement, SALAIRE, champs(virement, SALAIRE, { transferAccountId: tiers }))).toBeDefined();
    expect(entryUnlinks(virement, SALAIRE, champs(virement, SALAIRE, { label: 'Autre' }))).toBeUndefined();
  });

  it('[niveau 0] un virement corrigé au Plan puis déverrouillé : corriger l’un ou l’autre côté garde l’occurrence (point 1)', () => {
    const l0 = exempleSansReleve();
    const flow = l0.plannedFlows.find((f) => f.kind === 'transfer' && f.counterpartAccountId)!;
    const l = applyPatchToLedger(l0, correctPlannedOperation(l0, flow.id, '2026-09-28', -100, '2026-09-28'));
    const cotes = l.operations.filter((o) => !l0.operations.some((x) => x.id === o.id));
    expect(cotes).toHaveLength(2);
    for (const c of cotes) c.state = 'reconciled';
    const porteur = cotes.find((o) => o.plannedFlowId)!.id;
    for (const c of cotes) {
      expect(entryUnlinks(l, c.id, champs(l, c.id, { label: 'Autre' }))).toBeUndefined();
      const apres = enregistre(l, c.id, { label: 'Autre' });
      expect(reprise(apres, porteur)).toEqual([flow.id, '2026-09-28']);
      expect(cotes.map((x) => [op(apres, x.id).amount, op(apres, x.id).transferOperationId])).toEqual(cotes.map((x) => [x.amount, x.transferOperationId]));
    }
  });

  it('[niveau 0] une saisie de montant nul, qui masque une dépense prévue, garde sa nature et son rapprochement', () => {
    const l = exempleSansReleve();
    const flow = l.plannedFlows.find((f) => f.amount < 0 && f.kind !== 'transfer')!;
    const o = op(l, SALAIRE);
    Object.assign(o, { amount: 0, accountId: flow.accountId, plannedFlowId: flow.id, state: 'untreated' });
    expect(entryNature(l, o)).toBe('expense');
    const apres = enregistre(l, SALAIRE, { amount: 500 });
    expect(op(apres, SALAIRE)).toMatchObject({ amount: -500, plannedFlowId: flow.id });
  });

  it('[niveau 0] une saisie ponctuelle le reste (point 4)', () => {
    const l = exempleSansReleve();
    op(l, SALAIRE).oneOff = true;
    for (const plus of [{ label: 'Autre' }, { nature: 'expense' as const }]) expect(op(enregistre(l, SALAIRE, plus), SALAIRE).oneOff).toBe(true);
  });

  it('[niveau 2] une saisie neuve, ou qui ne rapproche rien, s’enregistre sans rapprochement ni marque (point 6)', () => {
    const neuve = saveEntry(emptyLedger(), { accountId: 'a', date: '2026-01-02', label: 'Neuve', nature: 'expense', amount: 1 });
    expect(neuve.ok && ['oneOff', 'plannedFlowId', 'plannedDate'].filter((k) => k in neuve.operation)).toEqual([]);
    const l = exempleSansReleve();
    const id = 'op-dentiste';
    expect(entryUnlinks(l, id, champs(l, id, { nature: 'income' }))).toBeUndefined();
    expect(['oneOff', 'plannedFlowId', 'plannedDate'].filter((k) => k in op(enregistre(l, id, { label: 'Autre' }), id))).toEqual([]);
  });

  it('[niveau 0] virement à deux lignes et deux répartitions : changer un libellé ne change ni la répartition ni un solde (point 5)', () => {
    for (const etats of [['reconciled', 'reconciled'], ['locked', 'reconciled'], ['reconciled', 'locked']] as const) {
      for (const porte of ['d', 'c']) {
        const l = emptyLedger();
        l.accounts = [
          { id: 'courant', name: 'Courant', kind: 'principal', openingBalance: 100000, openingDate: '2026-01-01' },
          { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
        ];
        for (const id of ['epargne', 'vacances']) l.tirelires.push({ id, name: id, placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
        const ligne = (id: string, accountId: string, autre: string, amount: number, state: Operation['state']): Operation => ({
          id, accountId, origin: 'manual', date: '2026-10-05', label: 'V', normalizedLabel: 'V', amount, state, transferAccountId: autre === 'c' ? 'livret' : 'courant', transferOperationId: autre,
          ...(porte === id ? { plannedFlowId: 'ordre', plannedDate: '2026-10-05' } : {}),
        });
        l.operations = [ligne('d', 'courant', 'c', -5000, etats[0]), ligne('c', 'livret', 'd', 5000, etats[1])];
        l.subOperations = [
          { id: 'sd', operationId: 'd', share: { kind: 'variable' }, tirelireId: 'epargne' },
          { id: 'sc', operationId: 'c', share: { kind: 'variable' }, tirelireId: 'vacances' },
        ];
        const lu = (x: Ledger) => ({
          parts: transferRepartitions(x).get('c')!.parts,
          soldes: x.tirelires.map((t) => tirelireBalance(t, indexLedger(x), '2026-12-31')),
          rapproche: countedOperations(x.operations).filter((o) => o.plannedFlowId).map((o) => o.id),
        });
        for (const id of ['d', 'c']) {
          const tirelireId = entryPart(l, id)?.tirelireId ?? '';
          expect(lu(enregistre(l, id, { label: 'Autre', tirelireId })), `${etats} ${porte} ${id}`).toEqual(lu(l));
        }
      }
    }
  });

  it('[niveau 0] « saisir --saisie » fait de même et le dit, sans --valider comme avec (point 7)', async () => {
    const app = await relie({ sqlJs: await initSqlJs() });
    const ex = exempleSansReleve();
    op(ex, SALAIRE).oneOff = true;
    for (const [collection, lignes] of Object.entries(ex))
      if (Array.isArray(lignes)) for (const ligne of lignes) app.upsert(collection as 'accounts', ligne as Account);
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-866-'));
    const fichier = join(cwd, 'budget.sqlite');
    writeFileSync(fichier, app.export());
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(['saisir', fichier, '--saisie', SALAIRE, '--date', '2026-09-03', ...args], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie) as Record<string, any>;
    };
    // Point 1 : reçue partout où elle se lit — alertes, Plan et Bilan disent la même chose avant et après, au libellé près.
    const lectures = async () => {
      let tout = '';
      for (const [commande, ...args] of [['alertes'], ['plan'], ['situation'], ['soldes']] as const) {
        const code = await executer([commande, fichier, '--date', '2026-09-03', ...args], { cwd, sortie: (t) => (tout += t + '\n'), erreur: (t) => (tout += t + '\n') });
        expect(code, tout).toBe(0);
      }
      return tout.replaceAll('VIR SALAIRE AOUT', 'Autre');
    };
    const avant = await lectures();
    const garde = await jouer('--libelle', 'Autre');
    expect(garde['operation']).toMatchObject({ plannedFlowId: 'flow-salaire', plannedDate: '2026-08-28', oneOff: true });
    expect(garde['unlinkedOccurrence']).toBeUndefined();
    expect((await jouer('--libelle', 'Autre', '--valider', garde['proposal']))['unlinkedOccurrence']).toBeUndefined();
    expect(await lectures()).toBe(avant);
    const propose = await jouer('--nature', 'expense');
    const defait = await jouer('--nature', 'expense', '--valider', propose['proposal']);
    for (const r of [propose, defait]) {
      expect(r['unlinkedOccurrence']).toMatchObject({ flowId: 'flow-salaire', occurrenceDate: '2026-08-28' });
      expect(r['operation'].plannedFlowId).toBeUndefined();
    }
    expect(await lectures()).not.toBe(avant);
    expect((await jouer('--libelle', 'Encore'))['operation'].plannedFlowId).toBeUndefined();
  });
});
