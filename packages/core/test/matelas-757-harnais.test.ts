/** Harnais d'audit de #757, composé des tests du codeur et complété : le matelas proposé, ses refus, l'exemple qui l'offre, la ligne de commande. Les écrans : `apps/web/test/matelas-757-ecran-harnais.test.ts`. Foyer inventé (D84). Niveau 2 (D83) : des règles de D98 et D43 ; 1 : la ligne de commande (I12). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { bufferCharges, bufferReach, budgetSuggestions, computePlan, emptyLedger, exampleLedger, LedgerStore, readAlerts, readBufferProposal, readBuffers, readChargeBuffer, TirelireSection, type Ledger } from '../src/index.js';

const JOUR = '2026-04-10';
const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });

/** 2 520 € de charges par an : l'eau (600 €, échéance), l'assurance (40 € par mois) et l'énergie (120 € par mois) ; et l'impôt de `autre`, une échéance d'une autre tirelire. */
function foyer(autre = false): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'p', name: 'Compte', kind: 'principal', openingBalance: 300000, openingDate: '2026-01-01' });
  l.tirelires.push({ id: 'ch', name: 'Charges', placement: [], openingBalances: [], openingDate: '2026-01-01' });
  l.needs.push({ id: 'eau', tirelireId: 'ch', kind: 'dueDate', name: 'Eau', amount: 60000, periodicity: M(12, '2026-09-10'), priority: 10 });
  const charge = (id: string, name: string, amount: number) => l.plannedFlows.push({ id, name, kind: 'fixedCharge', amount, accountId: 'p', periodicity: M(1, '2026-01-08'), dateWindowDays: 5 });
  charge('ass', 'Assurance', -4000);
  charge('ene', 'Énergie', -12000);
  if (autre) {
    l.tirelires.push({ id: 'im', name: 'Impôt', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: 'tf', tirelireId: 'im', kind: 'dueDate', name: 'Taxe', amount: 30000, periodicity: M(12, '2026-10-15'), priority: 10 });
  }
  return l;
}

/** La section Tirelires sur un grand livre en mémoire. */
function section(l: Ledger) {
  let n = 0;
  const upsert = (cle: string, row: { id: string }) => {
    const t = (l as unknown as Record<string, Array<{ id: string }>>)[cle]!;
    const i = t.findIndex((x) => x.id === row.id);
    if (i < 0) t.push(row);
    else t[i] = row;
  };
  const d = { get ledger() { return l; }, asOf: JOUR, upsert, newId: () => `neuf-${++n}`, periodStart: () => '2026-04-01', mainAccountId: () => 'p' };
  return new TirelireSection(d as never);
}

describe('[niveau 2] #757 · 5 — le matelas proposé', () => {
  it('l’exemple chiffré de #633 : 2 520 € de charges par an, 130 € proposés, dans la tirelire de l’échéance', () => {
    const p = readBufferProposal(foyer(), JOUR)!;
    expect(p).toMatchObject({ annualTotal: 252000, ratePct: 5, amount: 13000, tirelireId: 'ch' });
    expect(p.charges.map((c) => [c.name, c.annualTotal])).toEqual([['Eau', 60000], ['Assurance', 48000], ['Énergie', 144000]]);
  });

  it('l’échéance d’une autre tirelire se liste sans se retenir, avec sa raison, et ne compte pas dans le montant (hypothèse, D98)', () => {
    const p = readBufferProposal(foyer(true), JOUR)!;
    expect(p).toMatchObject({ annualTotal: 282000, coveredTotal: 252000, amount: 13000 });
    const portees = bufferReach(p, 'ch');
    expect(portees.map((x) => [x.charge.name, x.reach])).toEqual([['Eau', 'own'], ['Taxe', 'other'], ['Assurance', 'attach'], ['Énergie', 'attach']]);
    expect(portees[1]!.reason).toMatch(/réuni/);
  });

  it('accepter crée le matelas et rattache les seules charges retenues ; les autres restent sans matelas', () => {
    const l = foyer();
    const r = section(l).prevoirMatelas({ amount: 13000, tirelireId: 'ch', flowIds: ['ass'] });
    expect(r.ok).toBe(true);
    expect(l.needs.find((n) => n.kind === 'buffer')).toMatchObject({ tirelireId: 'ch', amount: 13000 });
    const [lu] = readBuffers(l, JOUR).buffers;
    expect(lu!.charges.map((c) => c.name)).toEqual(['Eau', 'Assurance']);
    expect(lu!.year).toEqual({ charges: 108000, buffer: 13000, total: 121000 });
    expect(readBufferProposal(l, JOUR)!.charges.map((c) => c.name)).toEqual(['Énergie']);
  });

  it('un refus n’écrit rien : montant absent, nouvelle tirelire sans charge, second matelas', () => {
    const l = foyer();
    const s = section(l);
    const avant = structuredClone(l);
    expect(s.prevoirMatelas({ amount: undefined, tirelireId: 'ch', flowIds: ['ass'] }).ok).toBe(false);
    expect(s.prevoirMatelas({ amount: 5000, name: 'Neuve', flowIds: [] }).ok).toBe(false);
    expect(l).toEqual(avant);
    expect(s.prevoirMatelas({ amount: 5000, tirelireId: 'ch', flowIds: [] }).ok).toBe(true);
    const un = structuredClone(l);
    expect(s.prevoirMatelas({ amount: 5000, tirelireId: 'ch', flowIds: ['ass'] })).toMatchObject({ ok: false, message: expect.stringMatching(/matelas/) });
    expect(l).toEqual(un);
  });

  it('une nouvelle tirelire porte un matelas commun aux charges fixes retenues', () => {
    const l = foyer();
    const r = section(l).prevoirMatelas({ amount: 10000, name: 'Aléas', flowIds: ['ass', 'ene'] });
    expect(r.ok && l.tirelires.find((t) => t.id === r.tirelireId)!.name).toBe('Aléas');
    expect(readBufferProposal(l, JOUR)!.charges.map((c) => c.name)).toEqual(['Eau']);
  });

  it('point 6 : des charges sans matelas ne produisent aucune alerte', () => {
    const l = foyer();
    const avant = readAlerts(l, { today: JOUR });
    expect(avant.some((a) => /matelas/i.test(a.message))).toBe(false);
  });

  it('sans charge, rien ne se propose (U5)', () => {
    expect(readBufferProposal(emptyLedger({ periodStartDay: 1 }), JOUR)).toBeUndefined();
  });
});

describe('[niveau 2] #757 · 2 — ce qu’une charge fixe dit de son matelas', () => {
  it('aucun matelas : aucun geste ; un matelas : la tirelire qui le porte ; une charge payée par une tirelire : aucun geste', () => {
    const l = foyer();
    expect(readChargeBuffer(l, l.plannedFlows[0]!, JOUR)).toBeUndefined();
    section(l).prevoirMatelas({ amount: 13000, tirelireId: 'ch', flowIds: ['ass'] });
    expect(readChargeBuffer(l, l.plannedFlows.find((f) => f.id === 'ass')!, JOUR)).toMatchObject({ tirelireId: 'ch', covered: true });
    const ene = l.plannedFlows.find((f) => f.id === 'ene')!;
    expect(readChargeBuffer(l, ene, JOUR)).toEqual({ covered: false, tirelires: [{ tirelireId: 'ch', tirelireName: 'Charges' }] });
    expect(readChargeBuffer(l, { ...ene, action: { tirelireId: 'ch' } }, JOUR)).toBeUndefined();
  });
});

describe('[niveau 2] #757 · 7 — l’exemple', () => {
  it('son matelas couvre une échéance et une charge mensuelle, et ajoute 5 € par période', () => {
    const l = exampleLedger();
    const [m] = readBuffers(l, '2026-09-06').buffers;
    expect(m!.charges.map((c) => [c.kind, c.name, c.annualTotal])).toEqual([['dueDate', 'Assurance auto', 60000], ['fixedCharge', 'Assurance habitation', 54000]]);
    const sans = { ...l, needs: l.needs.filter((n) => n.kind !== 'buffer') };
    const [a, b] = [computePlan(l, '2026-09-06').totals, computePlan(sans, '2026-09-06').totals];
    expect([a.funded - b.funded, a.margin - b.margin]).toEqual([500, -500]);
  });

  it('les raccourcis portent le matelas sous sa tirelire et la charge qui s’y rattache', () => {
    const s = budgetSuggestions('2026-09-06');
    const t = s.tirelires.find((x) => x.needs.some((n) => n.kind === 'buffer'))!;
    expect([t.name, t.bufferCharges]).toEqual(['Assurance auto', ['Assurance habitation']]);
    expect(s.charges.filter((c) => c.bufferTirelireName).map((c) => c.name)).toEqual(['Assurance habitation']);
  });
});

/** Le compte principal d'un fichier est unique : le foyer prend son identité. */
const enFichier = (l: Ledger) => JSON.parse(JSON.stringify(l).replaceAll('"p"', '"acc-principal"')) as Ledger;

/** Le foyer dans un fichier : `jouer` y lance une commande au jour dit, `etat` le relit. */
async function fichierDe(l: Ledger) {
  const depot = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'a' });
  for (const cle of ['accounts', 'tirelires', 'needs', 'plannedFlows'] as const) for (const row of l[cle]) depot.upsert(cle, row as never);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-757-'));
  const fichier = join(dossier, 'b.sqlite');
  writeFileSync(fichier, depot.export());
  const jouer = async (commande: string, ...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([commande, fichier, '--date', JOUR, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    expect(code, erreur).toBe(0);
    return JSON.parse(sortie) as Record<string, any>;
  };
  const etat = async () => (await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: new Uint8Array(readFileSync(fichier)), siteId: 'b' })).load();
  return { jouer, etat };
}

describe('[niveau 1] #757 · 5, I12 — la ligne de commande lit et accepte la proposition que l’écran montre', () => {
  it('charges-sans-matelas rend la lecture du cœur sans rien écrire ; prevoir-matelas écrit, par une proposition à valider, ce qu’écrit l’écran', async () => {
    const l = enFichier(foyer(true));
    const { jouer, etat } = await fichierDe(l);

    const p = readBufferProposal(l, JOUR)!;
    const lu = await jouer('charges-sans-matelas');
    expect(lu).toMatchObject({ annualTotal: p.annualTotal, proposal: { amount: p.amount, ratePct: 5, tirelireId: 'ch' } });
    expect(lu['charges'].map((c: { id: string; reach: string }) => [c.id, c.reach])).toEqual(bufferReach(p, 'ch').map((x) => [x.charge.id, x.reach]));

    // Sans --montant, le montant suit la tirelire et les charges choisies : 5 % de 780 € (hypothèse, D98).
    const choisie = await jouer('prevoir-matelas', '--tirelire', 'im', '--charges', 'ass');
    expect(choisie['changes'].find((c: { table: string }) => c.table === 'needs').columns).toContainEqual({ column: 'amount', before: null, after: 4000 });
    const proposee = await jouer('prevoir-matelas');
    expect((await etat()).needs.some((n) => n.kind === 'buffer')).toBe(false);
    await jouer('prevoir-matelas', '--valider', proposee['proposal']);
    const ecrit = await etat();
    section(l).prevoirMatelas({ amount: p.amount, tirelireId: 'ch', flowIds: ['ass', 'ene'] });
    const lire = (x: Ledger) => [x.needs.filter((n) => n.kind === 'buffer').map(({ id: _i, ...n }) => n), x.plannedFlows.map((f) => [f.id, f.bufferTirelireId]).sort()];
    expect(lire(ecrit)).toEqual(lire(l));
  });
});

describe('[niveau 2] #757 · 5 — un nouveau matelas ne couvre que les charges retenues', () => {
  /** Le matelas de « Charges » a pris fin en mars : l'assurance et l'énergie y sont encore rattachées, comme le bail, terminé ; l'alarme est couverte par le matelas d'« Impôt ». */
  function apresUnMatelas(): Ledger {
    const l = enFichier(foyer(true));
    const buffer = (id: string, tirelireId: string) => ({ id, tirelireId, kind: 'buffer' as const, amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15 });
    l.needs.push({ ...buffer('vieux', 'ch'), activeTo: '2026-03-31' }, buffer('autre', 'im'));
    l.plannedFlows = l.plannedFlows.map((x) => ({ ...x, bufferTirelireId: 'ch' }));
    l.plannedFlows.push({ ...l.plannedFlows[0]!, id: 'bail', name: 'Bail', activeTo: '2026-02-28' }, { ...l.plannedFlows[0]!, id: 'ala', name: 'Alarme', bufferTirelireId: 'im' });
    return l;
  }

  it.each([
    { args: ['--charges', 'ass'], detached: ['ene'], couvert: ['Assurance', 'Eau'] },
    { args: ['--charges', 'aucune'], detached: ['ass', 'ene'], couvert: ['Eau'] },
    { args: [], detached: [], couvert: ['Assurance', 'Eau', 'Énergie'] },
    { args: ['--nouvelle', 'Neuve', '--charges', 'ass'], detached: [], couvert: ['Assurance'] },
  ])('prevoir-matelas $args : ce qui n’est pas retenu se détache, le reste ne bouge pas', async ({ args, detached, couvert }) => {
    const { jouer, etat } = await fichierDe(apresUnMatelas());
    const p = await jouer('prevoir-matelas', ...args, '--montant', '5000');
    expect(p['detached'].map((x: { flowId: string }) => x.flowId).sort()).toEqual(detached);
    await jouer('prevoir-matelas', ...args, '--montant', '5000', '--valider', p['proposal']);
    const l = await etat();
    const neuf = l.needs.find((n) => n.kind === 'buffer' && !['vieux', 'autre'].includes(n.id))!;
    expect(bufferCharges(l, neuf, JOUR).map((c) => c.name).sort()).toEqual(couvert);
    const attache = (id: string) => l.plannedFlows.find((x) => x.id === id)!.bufferTirelireId;
    expect([attache('ala'), attache('bail')]).toEqual(['im', 'ch']);
  });
});
