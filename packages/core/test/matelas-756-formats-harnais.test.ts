/**
 * Harnais d'audit de #756, composé des tests du codeur et complété : les points 1 et 2, et le point 10 de #633 — le matelas dans le fichier, la
 * réception, le budget JSON et la ligne de commande. Le calcul : `matelas-756-harnais.test.ts`. Foyer inventé (D84).
 *
 * Niveaux (D83) : 1 pour ce qui s'échange et s'ouvre (I8, C8) et la ligne de commande (I12) ; 2 pour les règles de D98.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION, LedgerStore, TirelireSection, appliquerBudget, ecrireBudgetJson, exportBundle, importBundle, importerBudgetJson, lireBudgetJson, readBuffers, saveFlowPanel, flowPanelFields, needPanelFields, saveNeedPanel, type Need, type PlannedFlow, type TirelireTarget } from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { relie, relier } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const MATELAS: Need = { id: 'mat', tirelireId: 'ch', kind: 'buffer', amount: 18000, periodicity: M(12, '2026-01-01'), priority: 15 };
const ASSURANCE: PlannedFlow = { id: 'f-ass', name: 'Assurance', kind: 'fixedCharge', amount: -4000, accountId: P, periodicity: M(1, '2026-01-08'), dateWindowDays: 5, bufferTirelireId: 'ch' };

async function depot(sans = false): Promise<LedgerStore> {
  const s = await relie({ sqlJs: SQL, siteId: 'a' });
  s.upsert('accounts', { id: P, name: 'Courant', kind: 'principal', openingBalance: 500000, openingDate: '2025-12-31' });
  s.upsert('tirelires', { id: 'ch', name: 'Charges', placement: [], openingBalances: [{ accountId: P, amount: 30000 }], openingDate: '2026-01-01' });
  s.upsert('needs', { id: 'eau', tirelireId: 'ch', kind: 'dueDate', name: 'Eau', amount: 60000, periodicity: M(12, '2026-09-10'), priority: 10 });
  s.upsert('plannedFlows', { id: 'f-rev', name: 'Salaire', kind: 'income', amount: 300000, accountId: P, periodicity: M(1, '2026-01-01'), dateWindowDays: 5 });
  if (sans) {
    const { bufferTirelireId: _b, ...nue } = ASSURANCE;
    s.upsert('plannedFlows', nue);
  } else {
    s.upsert('needs', MATELAS);
    s.upsert('plannedFlows', ASSURANCE);
  }
  return s;
}
const rouvrir = (bytes: Uint8Array) => LedgerStore.create({ sqlJs: SQL, bytes, verifier: true, siteId: 'b' });
/** Le fichier du dépôt, sans ses contraintes : ce qu'une main ou un autre outil aurait écrit. */
function forge(s: LedgerStore, sql: string): Uint8Array {
  const db = new SQL.Database(s.export());
  for (const table of ['needs', 'planned_flows', 'adjustment_answers']) {
    db.run(`CREATE TABLE x AS SELECT * FROM ${table}; DROP TABLE ${table}; ALTER TABLE x RENAME TO ${table};`);
  }
  db.run(sql);
  return db.export();
}

const FAUTES: Array<[string, Partial<Need>, string]> = [
  ['sans montant', { amount: undefined as never }, 'amount = NULL'],
  ['au montant nul', { amount: 0 }, 'amount = 0'],
  ['à la part choisie', { monthlyAmount: 1500 }, 'monthly_amount = 1500'],
  ['sans rythme', { periodicity: undefined as never }, 'periodicity = NULL'],
  ['sur six mois', { periodicity: M(6, '2026-01-01') }, `periodicity = '${JSON.stringify(M(6, '2026-01-01'))}'`],
];

describe('[niveau 1] #756 · 1 — le format', () => {
  it('un matelas, une charge rattachée et les deux réponses s’écrivent, se rouvrent et se reçoivent tels quels', async () => {
    const s = await depot();
    for (const kind of ['bufferFull', 'bufferSpent'] as const) s.upsert('adjustmentAnswers', { id: `ajustement:${kind}:mat`, kind, needId: 'mat', response: 'refused', magnitude: 1500, date: '2026-02-10' });
    const verifier = (l: ReturnType<LedgerStore['load']>) => {
      expect(l.needs.find((n) => n.id === 'mat')).toEqual(MATELAS);
      expect(l.plannedFlows.find((f) => f.id === 'f-ass')).toEqual(ASSURANCE);
      expect(l.adjustmentAnswers.map((a) => a.kind).sort()).toEqual(['bufferFull', 'bufferSpent']);
    };
    verifier((await rouvrir(s.export())).load());
    const b = await relie({ sqlJs: SQL, siteId: 'b' });
    importBundle(b, exportBundle(s));
    verifier(b.load());
  });
  it('deux instances qui en créent un chacune gardent les deux, et le suivi ne compte pas deux fois le solde (ajouté par l’auditeur)', async () => {
    const a = await depot();
    a.upsert('needs', { ...MATELAS, amount: 60000 });
    const b = relier(await rouvrir(a.export()));
    b.upsert('needs', { ...MATELAS, id: 'mat-b', amount: 60000 });
    importBundle(a, exportBundle(b));
    const lu = readBuffers(a.load(), '2026-01-15');
    expect(lu.buffers.map((x) => x.needId).sort()).toEqual(['mat', 'mat-b']);
    // 300 € d'ouverture, 50 € pour l'eau et deux parts de 50 € ; l'eau devrait avoir 200 € en janvier.
    expect(lu.held).toBe(25000);
  });
  it.each(FAUTES)('un matelas %s est refusé à l’écriture, à la réception, à l’ouverture et au budget JSON', async (_quoi, faute, sql) => {
    const s = await depot();
    expect(() => s.upsert('needs', { ...MATELAS, ...faute })).toThrow(/needs|matelas/);
    const paquet = exportBundle(s);
    const [colonne, valeur] = sql.split(' = ') as [string, string];
    const recue = paquet.rows.find((r) => r.t === 'needs' && r.id === 'mat')!;
    recue.v = { ...recue.v, [colonne]: valeur === 'NULL' ? null : valeur.startsWith("'") ? valeur.slice(1, -1) : Number(valeur) };
    const b = await relie({ sqlJs: SQL, siteId: 'b' });
    expect(() => importBundle(b, paquet)).toThrow(/matelas/);
    await expect(rouvrir(forge(s, `UPDATE needs SET ${sql} WHERE id = 'mat'`))).rejects.toThrow(/matelas/);
    const json = ecrireBudgetJson(s.load()) as { needs: Array<Record<string, unknown>> };
    const n = json.needs.find((x) => x['id'] === 'mat')!;
    if ('amount' in faute) faute.amount === undefined ? delete n['amount'] : (n['amount'] = faute.amount);
    if ('monthlyAmount' in faute) n['monthly_amount'] = faute.monthlyAmount;
    if ('periodicity' in faute) faute.periodicity === undefined ? delete n['periodicity'] : (n['periodicity'] = faute.periodicity);
    const r = importerBudgetJson(json, (await depot(true)).load());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/matelas/);
  });
  it('une charge rattachée qui n’est pas une charge fixe est refusée partout', async () => {
    const s = await depot();
    expect(() => s.upsert('plannedFlows', { ...ASSURANCE, kind: 'income', amount: 4000 })).toThrow(/buffer_tirelire_id|charge fixe/);
    await expect(rouvrir(forge(s, `UPDATE planned_flows SET kind = 'income' WHERE id = 'f-ass'`))).rejects.toThrow(/charge fixe/);
    await expect(rouvrir(forge(s, `UPDATE planned_flows SET buffer_tirelire_id = 'inconnue' WHERE id = 'f-ass'`))).rejects.toThrow(/inconnue/);
  });
  it('une version d’avant qui ne se reprend pas est refusée, pour le fichier et le budget JSON', async () => {
    const s = await depot();
    const db = new SQL.Database(s.export());
    db.run(`UPDATE meta SET value = '16' WHERE key = 'format_version'`);
    await expect(rouvrir(db.export())).rejects.toMatchObject({ reason: 'ancien' });
    const json = ecrireBudgetJson(s.load());
    expect(lireBudgetJson({ ...json, version: (json['version'] as number) - 1 }).ok).toBe(false);
  });
  it('le budget JSON porte le matelas et le rattachement, aller et retour ; un second matelas y est refusé', async () => {
    const s = await depot();
    const json = ecrireBudgetJson(s.load());
    const vierge = await LedgerStore.create({ sqlJs: SQL, siteId: 'v' });
    const r = importerBudgetJson(json, vierge.load());
    if (!r.ok) throw new Error(r.message);
    appliquerBudget(vierge, r.application);
    expect(vierge.load().needs.find((n) => n.id === 'mat')).toEqual(MATELAS);
    expect(vierge.load().plannedFlows.find((f) => f.id === 'f-ass')).toEqual(ASSURANCE);
    const deux = structuredClone(json) as { needs: Array<Record<string, unknown>> };
    deux.needs.push({ ...deux.needs.find((n) => n['id'] === 'mat')!, id: 'mat-bis' });
    const refus = importerBudgetJson(deux, vierge.load());
    expect(refus.ok).toBe(false);
    if (!refus.ok) expect(refus.message).toMatch(/porte déjà un matelas/);
  });
});

describe('[niveau 2] #756 · 2 — le rattachement suit le flux et la tirelire', () => {
  const section = (s: LedgerStore) => new TirelireSection({ get ledger() { return s.load(); }, upsert: (k: never, r: never) => s.upsert(k, r), remove: (k: never, id: string) => s.remove(k, id), newId: () => 'neuf', asOf: '2026-03-10', periodStart: () => '2026-03-01', mainAccountId: () => P } as unknown as TirelireTarget);
  it('supprimer la tirelire détache ses charges fixes', async () => {
    const s = await depot();
    const r = section(s).removeTirelire(s.load().tirelires[0]!, 'supprimer');
    const fait = r.ok ? r : section(s).removeTirelire(s.load().tirelires[0]!);
    expect(fait.ok).toBe(true);
    const f = s.load().plannedFlows.find((x) => x.id === 'f-ass')!;
    expect(f.deletedAt).toBeUndefined();
    expect('bufferTirelireId' in f).toBe(false);
  });
  it('une nouvelle version du flux garde le rattachement (ajouté par l’auditeur)', async () => {
    const p = await poste();
    await p.ecrire('corriger-flux', '--date', '2026-03-10', '--flux', 'f-ass', '--montant', '4600', '--vaut', 'suivante');
    expect((await p.etat()).plannedFlows.filter((f) => f.kind === 'fixedCharge').map((f) => [f.amount, f.activeFrom, f.bufferTirelireId])).toEqual(expect.arrayContaining([[-4000, undefined, 'ch'], [-4600, '2026-04-01', 'ch']]));
  });
  it('le panneau du flux garde le rattachement d’une charge fixe, et le retire à ce qui n’en est plus une', async () => {
    const l = (await depot()).load();
    const f = l.plannedFlows.find((x) => x.id === 'f-ass')!;
    const champs = flowPanelFields(f);
    const garde = saveFlowPanel(l, '2026-03-10', f, { ...champs, name: 'Assurance habitation' });
    expect(garde).toMatchObject({ ok: true, row: { bufferTirelireId: 'ch' } });
    const revenu = saveFlowPanel(l, '2026-03-10', f, { ...champs, kind: 'income' });
    expect(revenu.ok && 'bufferTirelireId' in revenu.row).toBe(false);
  });
});

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
async function poste(sans = false) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-756-'));
  const fichier = join(dossier, 'b.sqlite');
  writeFileSync(fichier, (await depot(sans)).export());
  const lire = async (...args: string[]) => {
    const r = await jouer([args[0]!, fichier, ...args.slice(1)], dossier);
    expect(r.code, r.erreur).toBe(0);
    return r.json();
  };
  const ecrire = async (...args: string[]) => {
    const p = await lire(...args);
    return lire(...args, '--valider', p['proposal']);
  };
  const refuse = async (...args: string[]) => {
    const r = await jouer([args[0]!, fichier, ...args.slice(1)], dossier);
    expect(r.code).toBe(1);
    return r.erreur;
  };
  const etat = async () => (await rouvrir(new Uint8Array(readFileSync(fichier)))).load();
  return { lire, ecrire, refuse, etat };
}

describe('[niveau 1] #633 · 10 — la ligne de commande', () => {
  it('déclare un matelas, refuse le second, rattache et détache une charge, et lit le suivi', async () => {
    const p = await poste(true);
    const date = ['--date', '2026-03-10'];
    await p.ecrire('ajouter-besoin', ...date, '--panneau', '--tirelire', 'Charges', '--genre', 'buffer', '--montant', '18000', '--debut', 'aucune', '--ancrage', '2026-01-01');
    const mat = (await p.etat()).needs.find((n) => n.kind === 'buffer')!;
    expect(mat).toMatchObject({ amount: 18000, periodicity: M(12, '2026-01-01'), priority: 15 });
    expect(await p.refuse('ajouter-besoin', ...date, '--panneau', '--tirelire', 'Charges', '--genre', 'buffer', '--montant', '5000')).toMatch(/porte déjà un matelas/);
    expect(await p.refuse('rattacher-charge', ...date, '--flux', 'Salaire', '--tirelire', 'Charges')).toMatch(/pas une charge fixe/);
    expect(await p.ecrire('rattacher-charge', ...date, '--flux', 'Assurance', '--tirelire', 'Charges')).toMatchObject({ bufferTirelireId: 'ch', bufferTirelireName: 'Charges' });
    const lu = await p.lire('matelas', ...date);
    // 300 € d'ouverture et trois dotations de 65 € ; l'eau devrait avoir 300 € en mars.
    expect(lu).toMatchObject({ held: 18000, year: { charges: 108000, buffer: 18000, total: 126000 } });
    expect(lu['buffers'][0]).toMatchObject({ needName: 'Matelas', tirelireName: 'Charges', cap: 18000, part: 1500, stopped: false });
    expect(lu['buffers'][0].charges.map((c: { name: string }) => c.name)).toEqual(['Eau', 'Assurance']);
    await p.ecrire('rattacher-charge', ...date, '--flux', 'Assurance', '--detacher');
    expect('bufferTirelireId' in (await p.etat()).plannedFlows.find((f) => f.id === 'f-ass')!).toBe(false);
  });
  it('révise le matelas, arrête sa part et la reprend', async () => {
    const p = await poste();
    const date = ['--date', '2026-03-10'];
    await p.ecrire('reviser-besoin', ...date, '--besoin', 'mat', '--montant', '24000');
    expect((await p.etat()).needs.filter((n) => n.kind === 'buffer').map((n) => [n.amount, n.activeFrom, n.activeTo])).toEqual(expect.arrayContaining([[18000, undefined, '2026-03-31'], [24000, '2026-04-01', undefined]]));
    const q = await poste();
    await q.ecrire('panneau-besoin', ...date, '--besoin', 'mat', '--mensualite', '0', '--vaut', 'aussi-le-passe');
    expect((await q.etat()).needs.find((n) => n.id === 'mat')!.monthlyAmount).toBe(0);
    await q.ecrire('panneau-besoin', ...date, '--besoin', 'mat', '--mensualite', 'aucune', '--vaut', 'aussi-le-passe');
    expect((await q.etat()).needs.find((n) => n.id === 'mat')!.monthlyAmount).toBeUndefined();
    expect(await q.refuse('panneau-besoin', ...date, '--besoin', 'mat', '--mensualite', '2000')).toMatch(/ne se choisit pas/);
  });
  it('« À ajuster » porte le matelas plein, qui s’accepte par repondre-proposition', async () => {
    const p = await poste();
    const s = await p.lire('a-ajuster', '--date', '2026-04-10');
    const x = s['proposals'].find((y: { code: string }) => y.code === 'bufferFull');
    expect(x).toBeDefined();
    await p.ecrire('repondre-proposition', '--date', '2026-04-10', '--proposition', x.key, '--reponse', 'accepter');
    expect((await p.etat()).needs.filter((n) => n.kind === 'buffer').map((n) => n.monthlyAmount)).toContain(0);
  });
});

describe('[niveau 2] #633 · 1 — deux matelas nés de deux instances se réparent par l’écran', () => {
  const section = async () => {
    const s = await relie({ sqlJs: SQL, siteId: 'a' });
    s.upsert('accounts', { id: P, name: 'Courant', kind: 'principal', openingBalance: 500000, openingDate: '2025-12-31' });
    s.upsert('tirelires', { id: 'ch', name: 'Charges', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    s.upsert('needs', MATELAS);
    s.upsert('needs', { ...MATELAS, id: 'bis' });
    let i = 0;
    const cible = {
      get ledger() { return s.load(); }, asOf: '2026-03-10', newId: () => `neuf-${++i}`, mainAccountId: () => P,
      upsert: s.upsert.bind(s), remove: s.remove.bind(s),
    } as unknown as TirelireTarget;
    return { s, sec: new TirelireSection(cible), besoin: (id: string) => s.load().needs.find((n) => n.id === id)! };
  };
  it('tant que le second dure, la correction du premier est refusée ; clos par le panneau, elle vaut à partir de la période suivante, pas pour le passé', async () => {
    const { s, sec, besoin } = await section();
    expect(sec.correctNeed(besoin('mat'), { amount: 24000 }, 'suivante')).toMatchObject({ ok: false, message: expect.stringMatching(/porte déjà un matelas/) });
    const clos = saveNeedPanel(besoin('bis'), { ...needPanelFields(besoin('bis'), '2026-03-10'), activeTo: '2026-03-31' }, { ledger: s.load(), asOf: '2026-03-10' });
    expect(clos.ok).toBe(true);
    if (!clos.ok) return;
    expect(sec.saveNeedRow(besoin('bis'), clos.row)).toEqual({ ok: true });
    // La validité qui s'allonge à nouveau, elle, est refusée.
    expect(sec.saveNeedRow(besoin('bis'), { ...clos.row, activeTo: '2026-06-30' }).ok).toBe(false);
    const panneau = saveNeedPanel(besoin('mat'), { ...needPanelFields(besoin('mat'), '2026-03-10'), amount: 24000 }, { ledger: s.load(), asOf: '2026-03-10' });
    expect(panneau.ok).toBe(true);
    if (!panneau.ok) return;
    expect(sec.saveNeedRow(besoin('mat'), panneau.row)).toMatchObject({ ok: false, question: { from: '2026-04-01' } });
    expect(sec.saveNeedRow(besoin('mat'), panneau.row, 'aussi-le-passe')).toMatchObject({ ok: false, message: expect.stringMatching(/porte déjà un matelas/) });
    const suite = sec.saveNeedRow(besoin('mat'), panneau.row, 'suivante');
    expect(suite).toEqual({ ok: true, openedId: expect.stringMatching(/^need_/) });
    const ouvert = besoin((suite as { openedId: string }).openedId);
    expect([besoin('mat').activeTo, ouvert.activeFrom, ouvert.amount]).toEqual(['2026-03-31', '2026-04-01', 24000]);
  });
});
