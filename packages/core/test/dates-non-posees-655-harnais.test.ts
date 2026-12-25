/**
 * Harnais d'audit de #655 — « Une ligne ajoutée à la main n'a de date de validité que si on l'a posée » :
 * le cœur et la ligne de commande. L'écran est dans `apps/web/test/dates-non-posees-655-harnais.test.ts`.
 *
 * Les tests sont ceux du codeur, déplacés et complétés ; sont de moi la ligne d'aide qui change à mesure
 * qu'on prend les raccourcis (point 1) et, à la ligne de commande, le revenu, le début posé, les raccourcis
 * et la recopie de l'aide (point 4). Niveau 0 : une date enregistrée sans avoir été posée, ou posée et
 * perdue, reste dans le fichier après correction du code, et rien ne la distingue d'une autre. Niveau 2 :
 * recopier l'aide prend la ligne de l'exemple (#214, D43).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  alive,
  AccountsSection,
  computePlan,
  defaultMainAccount,
  emptyLedger,
  exampleLedger,
  IncomeChargesSection,
  LedgerStore,
  MAIN_ACCOUNT_ID,
  TirelireSection,
  validityState,
  type ISODate,
  type Ledger,
  type LedgerKey,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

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
const exempleDe = (nom: string) => exampleLedger().plannedFlows.filter((f) => f.name === nom);
const dates = (rows: ReadonlyArray<{ activeFrom?: string; activeTo?: string }>) => rows.map((r) => [r.activeFrom, r.activeTo]);

describe('[niveau 0] #655 · 1, 2, 3, 5 — seules les dates posées s’enregistrent', () => {
  it('1 · les deux dates du formulaire partent vides, à toute date de lecture', () => {
    for (const asOf of LECTURES)
      for (const genre of ['income', 'fixedCharge'] as const) {
        const v = new IncomeChargesSection(vierge(asOf)).valeursAvancees(genre);
        expect([v.activeFrom, v.activeTo], `${genre} ${asOf}`).toEqual(['', '']);
      }
  });

  it('1 · elles restent vides quelle que soit la ligne de l’exemple qui donne les autres aides', () => {
    for (const genre of ['income', 'fixedCharge'] as const) {
      const d = vierge('2026-12-22');
      const s = new IncomeChargesSection(d);
      const vues: string[] = [];
      for (const g of s.restants(genre)) {
        vues.push(s.aide(genre)!.name);
        const v = s.valeursAvancees(genre);
        expect([v.activeFrom, v.activeTo], `${genre}, aide « ${g.name} »`).toEqual(['', '']);
        s.appliquer(g, genre);
      }
      expect(vues).toEqual(s.exemple(genre).map((g) => g.name));
    }
  });

  it('2 · « Scolarité » lue le 22/12/2026 : ni début ni fin, en vigueur, comptée en janvier 2027', () => {
    const d = vierge('2026-12-22');
    const s = new IncomeChargesSection(d);
    expect(s.ajouter('fixedCharge', { name: 'Scolarité', amount: 8000 }, s.valeursAvancees('fixedCharge')).ok).toBe(true);
    const [f] = d.ledger.plannedFlows;
    expect(dates([f!])).toEqual([[undefined, undefined]]);
    expect(validityState(f!, d.asOf)).toBe('active');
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

describe('[niveau 2] #655 · 3 — recopier l’aide prend la ligne de l’exemple', () => {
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
});

/** Un fichier neuf, et les commandes qui le lisent et l'écrivent. */
const DATE: ISODate = '2026-12-22';

async function lancer(cwd: string, ...args: string[]) {
  let sortie = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (sortie += t + '\n') });
  expect(code, sortie).toBe(0);
  return sortie;
}

async function projet(): Promise<string> {
  const dossier = mkdtempSync(join(tmpdir(), 't655-'));
  const SQL = await initSqlJs();
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'essai' });
  writeFileSync(join(dossier, 'f.sqlite'), store.export());
  return dossier;
}

const lire = async (d: string, date: ISODate) => JSON.parse(await lancer(d, 'flux-prevus', 'f.sqlite', '--date', date));
type Flux = { name: string; activeFrom?: string; activeTo?: string };
const enregistres = async (d: string, date: ISODate): Promise<Flux[]> => (await lire(d, date)).groups.flatMap((g: { flows: Flux[] }) => g.flows);
const bornes = (f: Flux) => [f.activeFrom ?? null, f.activeTo ?? null];
/** L'essai puis l'écriture validée ; rend ce que dit « shortcut ». */
async function ajouter(d: string, date: ISODate, genre: 'income' | 'fixedCharge', nom: string, montant: number, ...plus: string[]) {
  const args = ['ajouter-flux', 'f.sqlite', '--date', date, '--genre', genre, '--nom', nom, '--montant', String(montant), ...plus];
  const essai = JSON.parse(await lancer(d, ...args));
  return JSON.parse(await lancer(d, ...args, '--valider', essai.proposal)).shortcut as boolean;
}

describe('[niveau 0] #655 · 4 — la ligne de commande ne pose que les dates qu’on lui donne', () => {
  it('« help.advanced » rend les deux dates vides, et les raccourcis gardent les leurs', async () => {
    const d = await projet();
    for (const date of LECTURES) {
      const { proposals } = await lire(d, date);
      for (const g of ['income', 'fixedCharge']) expect([proposals.help[g].advanced.activeFrom, proposals.help[g].advanced.activeTo]).toEqual(['', '']);
      const salaire = proposals.shortcuts[0].flows.find((f: Flux) => f.name === 'Salaire');
      expect(salaire.versions.map(bornes)).toEqual(exempleDe('Salaire').map(bornes));
    }
  });

  it('un revenu et une charge fixe, sans date, avec « aucune », avec l’une ou l’autre', async () => {
    for (const date of LECTURES)
      for (const genre of ['income', 'fixedCharge'] as const) {
        const d = await projet();
        await ajouter(d, date, genre, 'Sans', 8000);
        await ajouter(d, date, genre, 'Aucune', 8000, '--debut', 'aucune', '--fin', 'aucune');
        await ajouter(d, date, genre, 'Debut', 8000, '--debut', '2027-01-01');
        await ajouter(d, date, genre, 'Fin', 8000, '--fin', '2027-06-30');
        const par = Object.fromEntries((await enregistres(d, date)).map((f) => [f.name, bornes(f)]));
        expect(par, `${genre} ${date}`).toEqual({ Sans: [null, null], Aucune: [null, null], Debut: ['2027-01-01', null], Fin: [null, '2027-06-30'] });
      }
  });
});

describe('[niveau 2] #655 · 3, 4 — à la ligne de commande, recopier l’aide prend la ligne de l’exemple', () => {
  it('« Salaire » sans date donne les deux versions ; une autre fin en fait une ligne saisie, avec elle seule', async () => {
    const date: ISODate = '2026-10-10';
    const d = await projet();
    const { name, amount } = (await lire(d, date)).proposals.help.income;
    expect(await ajouter(d, date, 'income', name, amount)).toBe(true);
    // Les deux versions naissent au même instant, sous le même nom : leur identifiant seul les range (#879).
    const parDebut = (x: unknown[], y: unknown[]) => String(x[0] ?? '').localeCompare(String(y[0] ?? ''));
    expect((await enregistres(d, date)).map(bornes).sort(parDebut)).toEqual(exempleDe('Salaire').map(bornes).sort(parDebut));
    const e = await projet();
    expect(await ajouter(e, date, 'income', name, amount, '--fin', '2027-03-31')).toBe(false);
    expect((await enregistres(e, date)).map(bornes)).toEqual([[null, '2027-03-31']]);
  });
});
