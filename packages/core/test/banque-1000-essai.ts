/**
 * Ce que partagent les harnais de #1000 : un terminal sur l'exemple, dont aucune sortie ne passe sans qu'on y cherche les
 * secrets (point 21), et deux instances du même jeu devant la banque simulée. Tout y est inventé (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { cheminInstance, executer } from '../bin/commandes.js';
import {
  JOUR_DE_L_EXEMPLE,
  LedgerStore,
  accountBalance,
  addDays,
  bankFileAccounts,
  bankReadingPlan,
  ecrireImport,
  ecrireLeProjet,
  ecritureImport,
  exampleLedger,
  exportBundleFor,
  importBundle,
  lireReleve,
  openBankSession,
  preparerReleve,
  profilDuReleve,
  readBankAccounts,
  readBankFile,
  readBankKey,
  relireReleve,
  requestBankAccess,
  saveBankApp,
  type Ledger,
} from '../src/index.js';
import { APP, BanqueSimulee, CODE, op, PEM, RETOUR } from './banque-simulee-1000.js';
import { relie } from './jeu-d-essai.js';

export const SQL = await initSqlJs();
export const P = 'acc-principal';
export const NOM = 'Banque inventée';
export const J = (n: number) => addDays(JOUR_DE_L_EXEMPLE, -n);
export const CORPS_DE_LA_CLE = PEM.split('\n').slice(1, -2);

export let banque: BanqueSimulee;
/** À appeler une fois par fichier : une banque neuve et l'heure de l'exemple, à chaque test. */
export function banqueNeuve() {
  beforeEach(() => {
    banque = new BanqueSimulee();
    vi.stubGlobal('fetch', banque.fetch);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${JOUR_DE_L_EXEMPLE}T12:00:00Z`) });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
}

export async function terminal() {
  const cwd = mkdtempSync(join(tmpdir(), 'banque-1000-'));
  const fichier = join(cwd, 'budget.sqlite');
  const app = await LedgerStore.create({ sqlJs: SQL });
  ecrireLeProjet(app, exampleLedger());
  writeFileSync(fichier, app.export());
  app.close();
  writeFileSync(join(cwd, `${APP}.pem`), PEM);
  const jouer = async (nom: string, ...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([nom, 'budget.sqlite', ...args], { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    const dit = sortie + erreur;
    for (const secret of [...CORPS_DE_LA_CLE, CODE, ...banque.sessions.keys(), ...banque.appels.flatMap((a) => [a.jeton, a.jeton.split('.')[2]!])]) expect(dit, nom).not.toContain(secret);
    return { code, sortie, erreur, dit, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  /** Propose, sans que rien parte, puis valide. */
  const valider = async (nom: string, ...args: string[]) => {
    const n = banque.appels.length;
    const p = await jouer(nom, ...args);
    expect(p.code, p.erreur).toBe(0);
    expect(banque.appels.length).toBe(n);
    return jouer(nom, ...args, '--valider', p.json()['proposal'] as string);
  };
  const instance = () => JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')).instance as { local: Record<string, string> };
  const t = {
    cwd, fichier, jouer, valider, instance,
    renseigner: () => jouer('renseigner-banque', '--fichier-cle', `${APP}.pem`, '--adresse-retour', RETOUR),
    accorder: async (nom = NOM) => {
      const d = await valider('demander-accord', '--banque', nom, '--pays', 'FR');
      expect(d.code, d.erreur).toBe(0);
      return valider('terminer-accord', '--adresse', banque.retour());
    },
    etat: async () => (await jouer('banque')).json(),
  };
  return t;
}
/** Renseigné, l'accord donné, et le compte de la banque rattaché au compte principal. */
export async function pret() {
  banque.comptes = [{ hash: 'h-courant', iban: 'FR7600000000000000000000001', operations: [op(J(2), '-41.20', 'CARTE LIBRAIRIE INVENTEE'), op(J(1), '15.00', 'REMBOURSEMENT INVENTE'), op(J(1), '-3.00', 'A VENIR', { status: 'PDNG' }), op(J(1), '-1.00', 'ILLISIBLE', { transaction_date: '2026-02-31' })] }];
  const t = await terminal();
  expect((await t.renseigner()).code).toBe(0);
  expect((await t.accorder()).code).toBe(0);
  const r = await t.jouer('rattacher-compte', '--banque', NOM, '--compte-banque', 'h-courant', '--compte', P);
  expect(r.code, r.erreur).toBe(0);
  return t;
}


// ── Au cœur ──

export const BANQUE = { name: 'Banque inventée', country: 'FR' };
export const MAINTENANT = Date.parse(`${JOUR_DE_L_EXEMPLE}T12:00:00Z`);

export async function deuxInstances(): Promise<[LedgerStore, LedgerStore]> {
  const origine = await relie({ sqlJs: SQL, siteId: 'origine' });
  ecrireLeProjet(origine, exampleLedger());
  const octets = origine.export();
  const ouvrir = (siteId: string) => relie({ sqlJs: SQL, bytes: octets, instance: { siteId } });
  return [await ouvrir('aaaa'), await ouvrir('bbbb')];
}
export const vers = (de: LedgerStore, a: LedgerStore) => importBundle(a, JSON.parse(JSON.stringify(exportBundleFor(de, undefined, 'X')))).conflicts;
export const synchroniser = (a: LedgerStore, b: LedgerStore) => [...vers(a, b), ...vers(b, a), ...vers(a, b)];

/** Renseigne l'application, donne l'accord, et rattache le premier compte au compte principal. */
export async function accorder(store: LedgerStore, banque: BanqueSimulee) {
  const cle = await readBankKey(PEM);
  if (!cle.ok) throw new Error(cle.message);
  expect(saveBankApp(store, { appId: APP, key: cle.key, redirectUrl: RETOUR })).toEqual({ ok: true });
  const sending = { fetch: banque.fetch, now: () => MAINTENANT };
  await requestBankAccess(store, BANQUE, sending);
  await openBankSession(store, store.load(), banque.retour(), sending);
}
export const plan = (store: LedgerStore, since?: string) => bankReadingPlan(store, store.load(), JOUR_DE_L_EXEMPLE, MAINTENANT, since);
export const lire = (store: LedgerStore, banque: BanqueSimulee, since?: string) => readBankAccounts(store, plan(store, since), { fetch: banque.fetch, now: () => MAINTENANT });
/** L'utilisateur dit « même opération » de chaque doublon probable. */
export const oui = (d: Record<number, boolean>) => Object.fromEntries(Object.keys(d).map((k) => [k, true]));
/** Lit, puis importe comme un relevé ; rend l'aperçu et le nombre d'opérations importées. */
export async function lireEtImporter(store: LedgerStore, banque: BanqueSimulee, since?: string) {
  const { reading } = await lire(store, banque, since);
  const { lecture, accounts } = readBankFile(new TextEncoder().encode(JSON.stringify(reading)))!;
  const ledger = store.load();
  const comptes = bankFileAccounts(store, ledger, accounts);
  const p = preparerReleve(ledger, { ofx: lecture, comptes });
  if (!p.ok) throw new Error(p.message);
  const e = ecritureImport(ledger, { prep: p.prep, decisions: oui(p.decisions), comptes, remember: {} });
  if (e.operations.length) ecrireImport(store, e);
  return { counts: p.prep.counts, importees: e.operations.length };
}
export async function importerCsv(store: LedgerStore, lignes: Array<[string, string, string]>) {
  const texte = ['Date;Libellé;Montant', ...lignes.map(([d, l, m]) => `${d.split('-').reverse().join('/')};${l};${m.replace('.', ',')}`)].join('\n');
  const releve = await lireReleve(new TextEncoder().encode(texte), 'r.csv');
  if (releve.format === 'ofx') throw new Error('OFX');
  const ledger = store.load();
  const r = relireReleve(ledger, releve.rows, profilDuReleve(ledger, releve.rows, 'r.csv', 'profil').profile);
  const profile = { ...r.profile, accountId: P };
  const p = preparerReleve(ledger, { parsed: r.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  ecrireImport(store, ecritureImport(ledger, { prep: p.prep, decisions: oui(p.decisions), profile, comptes: {}, remember: {} }));
  return p.prep.counts;
}
export const solde = (l: Ledger) => accountBalance(l.accounts.find((a) => a.id === P)!, l, JOUR_DE_L_EXEMPLE);

/** Une banque dont le premier compte est, par son numéro, le compte principal de l'exemple. */
export async function decor(operations: unknown[]) {
  const banque = new BanqueSimulee();
  const [a, b] = await deuxInstances();
  for (const s of [a, b]) s.upsert('accounts', { ...s.load().accounts.find((x) => x.id === P)!, accountNumber: 'FR7600000000000000000000001' });
  synchroniser(a, b);
  banque.comptes = [{ hash: 'h-courant', iban: 'FR7600000000000000000000001', operations }];
  return { banque, a, b };
}

// ── Pendant l'attente ──

export const AUTRE = { name: 'Autre banque', country: 'FR' };
export const envoi = (banque: BanqueSimulee) => ({ fetch: banque.fetch, now: () => MAINTENANT });
export const LIRE = (c: string) => c.endsWith('/transactions');
export const DEMANDER = (c: string) => c === '/auth';
export const FINIR = (c: string, m: string) => c === '/sessions' && m === 'POST';
export const finie = () => BanqueSimulee.erreur('EXPIRED_SESSION', 401);
/** Pendant la première requête que `quand` désigne, un autre geste ; la requête reçoit ensuite `reponse`, sinon celle du service. */
export function pendant(banque: BanqueSimulee, quand: (chemin: string, method: string) => boolean, geste: () => unknown, reponse?: () => Response) {
  const service = banque.fetch;
  let fait = false;
  banque.fetch = (async (entree: string, init: RequestInit) => {
    const vise = !fait && quand(new URL(entree).pathname, init.method!);
    if (vise) fait = true;
    // Le service a répondu ; la réponse n'est pas encore arrivée.
    const r = await service(entree, init);
    if (!vise) return r;
    await geste();
    return reponse?.() ?? r;
  }) as typeof fetch;
}
/** Deux banques, chacune son accord, par la même application déclarée. */
export async function deuxBanques() {
  const { banque, a } = await decor([op(J(1), '-10.00', 'CARTE INVENTEE')]);
  await accorder(a, banque);
  await requestBankAccess(a, AUTRE, envoi(banque));
  await openBankSession(a, a.load(), banque.retour(), envoi(banque));
  return { banque, a };
}
