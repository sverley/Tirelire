/**
 * Tests du codeur de #591 — corriger un besoin qui a un passé. Données inventées (D84) : l'exemple de
 * référence de l'issue.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  adoptSuggestion,
  budgetPeriodContaining,
  emptyLedger,
  euros,
  indexLedger,
  isOnce,
  needPanelFields,
  onceReadingOf,
  revisable,
  reviseNeed,
  saveNeedPanel,
  tirelireBalance,
  type CategoryReview,
  type Need,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';

function banc(besoin: Partial<Need> = {}, asOf = LE_10) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.tirelires.push({ id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: { mode: 'unlimited' } });
  l.needs.push({ id: 'n', tirelireId: 't', kind: 'recurring', amount: euros(100), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20, ...besoin });
  let k = 0;
  const cible = {
    ledger: l,
    asOf,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(asOf, 1).start,
    mainAccountId: () => 'c',
    upsert(key: (typeof LEDGER_KEYS)[number], row: { id: string }) {
      const t = l[key] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove() {},
  };
  const s = new TirelireSection(cible as never);
  const n = () => l.needs.find((x) => x.id === 'n')!;
  const solde = (d: string) => tirelireBalance(l.tirelires[0]!, indexLedger(l), d);
  return { l, s, n, solde };
}

describe('[niveau 4] #591 · la question et ses réponses', () => {
  it('sans réponse rien ne s’écrit ; « à partir de » garde le passé ; « passé » le corrige', () => {
    const a = banc();
    expect(a.s.editNeedAmount(a.n(), euros(150))).toContain('à partir du 1er juillet 2026');
    expect(a.l.needs).toHaveLength(1);
    expect(a.n().amount).toBe(euros(100));
    expect(a.s.editNeedAmount(a.n(), euros(150), 'suivante')).toBe('');
    expect([a.solde('2026-03-31'), a.solde(LE_10), a.solde('2026-07-10')]).toEqual([euros(300), euros(600), euros(750)]);
    expect(a.l.needs).toMatchObject([{ id: 'n', amount: euros(100), activeTo: '2026-06-30' }, { amount: euros(150), activeFrom: '2026-07-01' }]);
    const b = banc();
    expect(b.s.editNeedAmount(b.n(), euros(150), 'aussi-le-passe')).toBe('');
    expect([b.solde('2026-03-31'), b.solde(LE_10)]).toEqual([euros(450), euros(900)]);
  });

  it('pas de question sans passé, ni pour le nom, la priorité ou les seules dates de validité ; la suite n’est pas à un besoin qui finit', () => {
    for (const besoin of [{ activeFrom: '2026-06-01' }, { activeFrom: '2026-07-01' }]) {
      const b = banc(besoin);
      expect(b.s.needQuestionFor(b.n(), { amount: euros(150) })).toBeUndefined();
    }
    expect(banc({ amount: 0 }).s.needQuestionFor(banc({ amount: 0 }).n(), { amount: euros(100) })).toEqual({ from: '2026-07-01' });
    const fini = banc({ activeTo: '2026-06-30' });
    expect(fini.s.needQuestionFor(fini.n(), { amount: euros(150) })).toEqual({ stops: '2026-06-30' });
    expect(fini.s.editNeedAmount(fini.n(), euros(150), 'suivante')).not.toBe('');
    const annuel = banc({ kind: 'dueDate', periodicity: { interval: 1, unit: 'year', anchorDate: '2026-09-30' } });
    const fiche = needPanelFields(annuel.n(), LE_10);
    for (const x of [{}, { name: 'x', priority: 1 }, { activeTo: '2026-12-31' }]) {
      const r = saveNeedPanel(annuel.n(), { ...fiche, ...x });
      expect(r.ok && annuel.s.panelQuestionFor(annuel.n(), r.row)).toBeUndefined();
    }
  });

  it('le panneau : la nouvelle version porte toute la saisie, et commence plus tard si la saisie le dit', () => {
    const b = banc();
    const r = saveNeedPanel(b.n(), { ...needPanelFields(b.n(), LE_10), amount: euros(150), activeFrom: '2026-09-01', name: 'Loisirs' });
    if (!r.ok) throw new Error(r.message);
    expect(b.s.panelQuestionFor(b.n(), r.row)).toEqual({ from: '2026-09-01' });
    expect(b.s.saveNeedRow(b.n(), r.row, 'suivante').ok).toBe(true);
    expect(b.l.needs).toMatchObject([{ activeTo: '2026-08-31' }, { activeFrom: '2026-09-01', name: 'Loisirs', amount: euros(150) }]);
  });
});

describe('[niveau 4] #591 · une nouvelle version ne casse rien (point 6)', () => {
  it('garde la fin de validité, et ne se révise pas deux fois', () => {
    const b = banc({ activeTo: '2026-12-31' });
    const { closed, opened } = reviseNeed(b.l, b.n(), LE_10, 'm');
    expect(opened.activeTo).toBe('2026-12-31');
    expect(revisable(closed, LE_10, b.l)).toBe(false);
    b.l.needs.splice(0, 1, closed, opened);
    const ligne = { tirelireId: 't', name: 'Sorties', suggestion: euros(120), target: euros(100) } as unknown as CategoryReview;
    expect(adoptSuggestion(b.l, ligne, LE_10, 'o')).toMatchObject({ ok: false, message: expect.stringContaining('version qui suit') });
  });

  it('la version close à la date de son échéance ne se lit pas « une seule fois »', () => {
    const b = banc({ kind: 'dueDate', amount: euros(600), periodicity: { interval: 6, unit: 'month', anchorDate: '2026-06-30' } });
    expect(b.s.editNeedAmount(b.n(), euros(900), 'suivante')).toBe('');
    expect(isOnce(b.n(), b.l.needs)).toBe(false);
    expect(onceReadingOf(b.n(), b.l.needs)).toBeUndefined();
  });
});

describe('[niveau 4] #591 · la ligne de commande (point 9)', () => {
  async function fichier() {
    const { l } = banc();
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) if (k !== 'accounts') for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-591-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    return f;
  }
  const jouer = async (...a: string[]): Promise<{ code: number; erreur: string; json: () => any }> => {
    if (a.at(-1) === '--valider') return ((p) => (p.code === 0 ? jouer(...a, p.json().proposal) : p))(await jouer(...a.slice(0, -1)));
    let sortie = '';
    let erreur = '';
    const code = await executer(a, { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, json: () => JSON.parse(sortie) };
  };

  it('refuse sans réponse en nommant les réponses, puis ouvre la suite', async () => {
    for (const commande of ['corriger-besoin', 'panneau-besoin']) {
      const f = await fichier();
      const base = [commande, f, '--date', LE_10, '--besoin', 'n', '--montant', '15000'];
      const sans = await jouer(...base);
      expect(sans.code).not.toBe(0);
      expect(sans.erreur).toMatch(/--vaut suivante.*1er juillet 2026.*--vaut aussi-le-passe/);
      const r = await jouer(...base, '--vaut', 'suivante', '--valider');
      expect(r.erreur).toBe('');
      const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) });
      expect(s.load().needs.find((n) => n.id === r.json().openedNeedId)).toMatchObject({ amount: euros(150), activeFrom: '2026-07-01' });
      s.close();
    }
  });
});
