/** Tests du codeur de #655 : une ligne ajoutée à la main n'a de date de validité que si on l'a posée. */
import { describe, expect, it } from 'vitest';
import {
  alive,
  AccountsSection,
  computePlan,
  defaultMainAccount,
  emptyLedger,
  exampleLedger,
  IncomeChargesSection,
  MAIN_ACCOUNT_ID,
  TirelireSection,
  validityState,
  type ISODate,
  type Ledger,
  type LedgerKey,
} from '../src/index.js';

const LECTURES: ISODate[] = ['2026-10-10', '2026-12-22'];

/** Un projet vierge, en mémoire, et la destination que les sections écrivent. */
function vierge(asOf: ISODate) {
  const ledger: Ledger = emptyLedger();
  ledger.accounts.push(defaultMainAccount());
  let n = 0;
  return {
    ledger,
    asOf,
    newId: () => `id-${++n}`,
    mainAccountId: () => MAIN_ACCOUNT_ID,
    periodStart: () => `${asOf.slice(0, 7)}-01`,
    upsert: (key: LedgerKey, row: { id: string }) => {
      const t = ledger[key] as Array<{ id: string }>;
      const i = t.findIndex((r) => r.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove: () => {},
    coussin: 0,
    setCoussin: () => {},
  };
}
const dates = (rows: ReadonlyArray<{ activeFrom?: string; activeTo?: string }>) => rows.map((r) => [r.activeFrom, r.activeTo]);

describe('[niveau 4] #655', () => {
  it('1 · les deux dates du formulaire partent vides, à toute date de lecture', () => {
    for (const asOf of LECTURES)
      for (const genre of ['income', 'fixedCharge'] as const) {
        const v = new IncomeChargesSection(vierge(asOf)).valeursAvancees(genre);
        expect([v.activeFrom, v.activeTo], `${genre} ${asOf}`).toEqual(['', '']);
      }
  });

  it('2 · « Scolarité » lue le 22/12/2026 : ni début ni fin, en vigueur, comptée en janvier 2027', () => {
    const d = vierge('2026-12-22');
    const s = new IncomeChargesSection(d);
    expect(s.ajouter('fixedCharge', { name: 'Scolarité', amount: 8000 }, s.valeursAvancees('fixedCharge')).ok).toBe(true);
    const [f] = d.ledger.plannedFlows;
    expect(dates([f!])).toEqual([[undefined, undefined]]);
    expect(validityState(f!, d.asOf)).toBe(validityState({}, d.asOf));
    const plan = computePlan(d.ledger, '2027-01-15', d.asOf);
    expect(plan.totals.fixedCharges).toBe(8000);
  });

  it('2 · « Prime » : ni début ni fin, aux deux dates de lecture', () => {
    for (const asOf of LECTURES) {
      const d = vierge(asOf);
      const s = new IncomeChargesSection(d);
      s.ajouter('income', { name: 'Prime', amount: 30000 }, s.valeursAvancees('income'));
      expect(dates(d.ledger.plannedFlows), asOf).toEqual([[undefined, undefined]]);
    }
  });

  it('2 · une date posée s’enregistre seule ou avec l’autre ; posée puis vidée, elle n’est pas posée', () => {
    const cas = [
      [{ activeFrom: '2027-01-01' }, ['2027-01-01', undefined]],
      [{ activeTo: '2027-06-30' }, [undefined, '2027-06-30']],
      [{ activeFrom: '2027-01-01', activeTo: '2027-06-30' }, ['2027-01-01', '2027-06-30']],
      [{ activeFrom: '', activeTo: '' }, [undefined, undefined]],
    ] as const;
    for (const [saisie, attendu] of cas) {
      const d = vierge('2026-12-22');
      const s = new IncomeChargesSection(d);
      s.ajouter('fixedCharge', { name: 'Scolarité', amount: 8000 }, s.valeursAvancees('fixedCharge', saisie));
      expect(dates(d.ledger.plannedFlows)).toEqual([attendu]);
    }
  });

  it('3 · recopier l’aide sans toucher aux dates prend toute la ligne, versions et dates comprises', () => {
    const d = vierge('2026-10-10');
    const s = new IncomeChargesSection(d);
    const a = s.aide('income')!;
    const r = s.ajouter('income', { name: a.name, amount: a.amount }, s.valeursAvancees('income'));
    expect(r).toMatchObject({ ok: true, shortcut: true });
    const attendu = exampleLedger().plannedFlows.filter((f) => f.kind === 'income' && f.name === 'Salaire');
    expect(attendu).toHaveLength(2);
    expect(dates(d.ledger.plannedFlows)).toEqual(dates(attendu));
  });

  it('3 · une date posée égale à celle de l’aide prend la ligne ; différente, la ligne saisie n’a qu’elle', () => {
    const run = (activeTo: ISODate) => {
      const d = vierge('2026-10-10');
      const s = new IncomeChargesSection(d);
      const a = s.aide('income')!;
      const r = s.ajouter('income', { name: a.name, amount: a.amount }, s.valeursAvancees('income', { activeTo }));
      return { r, d, a };
    };
    const egale = run(new IncomeChargesSection(vierge('2026-10-10')).aide('income')!.version.activeTo!);
    expect(egale.r).toMatchObject({ shortcut: true });
    const autre = run('2027-03-31');
    expect(autre.r).toMatchObject({ shortcut: false });
    expect(dates(autre.d.ledger.plannedFlows)).toEqual([[undefined, '2027-03-31']]);
  });

  it('5 · les autres ajouts restent sans date de validité', () => {
    for (const asOf of LECTURES) {
      const d = vierge(asOf);
      const flux = new IncomeChargesSection(d);
      // Comme l'assistant : sans champs avancés.
      expect(flux.ajouter('income', { name: 'Prime', amount: 30000 }).ok).toBe(true);
      expect(flux.ajouter('fixedCharge', { name: 'Scolarité', amount: 8000 }).ok).toBe(true);
      const tirelires = new TirelireSection(d);
      expect(tirelires.addEveryday({ name: 'Loisirs', amount: 6000 }).ok).toBe(true);
      expect(tirelires.addPeriodic({ name: 'Chaudière', amount: 15000, withFlow: true }).ok).toBe(true);
      expect(tirelires.addSavings({ name: 'Voyage', monthly: 5000 }).ok).toBe(true);
      expect(tirelires.addNeedTo(alive(d.ledger.tirelires)[0]!, { name: 'Sorties', amount: 2000 }).ok).toBe(true);
      expect(new AccountsSection(d).ajouter({ name: 'Compte neuf', balance: 100 }).ok).toBe(true);
      const lignes = [...d.ledger.plannedFlows, ...d.ledger.needs, ...d.ledger.tirelires, ...d.ledger.accounts.slice(1)];
      expect(d.ledger.plannedFlows.map((f) => f.kind)).toEqual(['income', 'fixedCharge', 'dueDate']);
      for (const l of lignes as unknown as Array<Record<string, unknown>>) {
        expect([l['activeFrom'], l['activeTo'], l['closingDate']], `${asOf} ${String(l['name'])}`).toEqual([undefined, undefined, undefined]);
      }
    }
  });
});
