/**
 * Harnais d'audit de #546 : l'assistant par la ligne de commande — lire le budget en JSON, lire ce que
 * l'exemple propose, appliquer un budget JSON par sa différence —, par le code même de l'assistant
 * (principe 13, I11), sur l'exemple et sur un fichier fabriqué de données inventées (D84).
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés ; hors registre. De niveau 1, comme
 * aux harnais de #526, #527, #544 et #545 (principe 13, D89, D93, D94, I10, I11) : les lectures des
 * points 1 et 2, la commande qui écrit des points 3 à 5, le même brouillon par l'assistant et par la
 * commande (point 7) et chaque fonction faite (point 9, avec son témoin). De niveau 0 : l'état lu
 * (point 6) — ce que le projet a changé ailleurs et que le budget ne change pas, écrasé sans le dire,
 * serait perdu — et « rien ne sort, rien d'autre ne s'écrit » (point 10, I7). De niveau 1 aussi, les
 * tests du codeur (tour 2) sur « Où dort chaque tirelire ? » (points 3 à 5) et sur la commande qui la
 * déclare faite l'appelant (point 9), déplacés ici par l'auditeur.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';

import {
  ETAPES_SEMEES,
  ETAPES_SEMEES_DES_SECTIONS,
  LEDGER_KEYS,
  LedgerStore,
  PARTIES_DES_SECTIONS,
  alive,
  avantDeValider,
  brouillonDUnBudget,
  budgetDefiniEnJson,
  cibleDuBrouillon,
  comptesOuDort,
  ecrireDansLeBrouillon,
  exampleLedger,
  makeBundleFile,
  fichierAEnregistrer,
  importerBudgetJson,
  lireBudgetJson,
  montrerLeBrouillon,
  nomDuBrouillon,
  nouveauBrouillon,
  placementsDemandes,
  resumeDeLAssistant,
  sectionsDuBrouillon,
  semerEtape,
  tirelirePlaceeSur,
  uuidv7,
  validerLeBrouillon,
  type Ledger,
  type RowState,
  type SectionAssistant,
} from '../src/index.js';
import { COMMANDES, executer } from '../bin/commandes.js';
import { TEMOINS_ROUGES, lancerSansSortie } from './sans-sortie-cli.js';
import { relie, relierLeFichier } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const RACINE = resolve(import.meta.dirname, '../../..');
const DATE = '2026-09-06';

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}

/** Un fichier fabriqué de données inventées (D84) : les lignes et les réglages de l'exemple, écrits comme l'application les écrit. */
async function fichierInvente(vierge = false): Promise<{ dossier: string; fichier: string }> {
  const store = await relie({ sqlJs: SQL });
  if (!vierge) {
    const ex = exampleLedger();
    for (const k of LEDGER_KEYS) for (const r of ex[k] as unknown[]) store.upsert(k, r as never);
    for (const [k, v] of Object.entries(ex.settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
  }
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-546-'));
  const fichier = join(dossier, 'budget.sqlite');
  writeFileSync(fichier, store.export());
  store.close();
  return { dossier, fichier };
}

async function charger(fichier: string): Promise<{ store: LedgerStore; ledger: Ledger }> {
  const store = await relie({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true });
  return { store, ledger: store.load() };
}

/** Les lignes d'un fichier, par table et identifiant, sans horloge ni date de suppression (seulement si elle est posée). */
function lignes(store: LedgerStore): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const r of store.rowsNewerThan({}) as RowState[]) {
    const { deleted_at, ...v } = r.v;
    out[`${r.t}/${r.id}`] = { ...v, retiree: !!deleted_at };
  }
  return out;
}

/** Un budget JSON aux identifiants près : chaque identifiant neuf remplacé par son rang d'apparition. */
function auxIdentifiantsPres(json: unknown): string {
  const texte = JSON.stringify(json);
  const vus = new Map<string, string>();
  return texte.replace(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => {
    if (!vus.has(id)) vus.set(id, `id-${vus.size}`);
    return vus.get(id)!;
  });
}

/** Des lignes aux identifiants neufs près : chacune sans eux, dans un ordre qui n'en dépend pas. */
function sansIdentifiants(l: Record<string, Record<string, unknown>>): string[] {
  return Object.entries(l)
    .map(([cle, v]) => JSON.stringify({ table: cle.split('/')[0], ...v }).replace(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'id'))
    .sort();
}

/** L'assistant parcouru de sa première étape à son résumé, sans autre geste : ce que « Enregistrer ce brouillon (JSON) » enregistre. */
function parcourir(ledger: Ledger, section?: SectionAssistant): Record<string, unknown> {
  const b = nouveauBrouillon(ledger, section);
  const cible = cibleDuBrouillon(ledger, b, DATE, () => uuidv7());
  const s = sectionsDuBrouillon(cible);
  for (const e of section ? ETAPES_SEMEES_DES_SECTIONS[section] : ETAPES_SEMEES) semerEtape(b, e, s, cible);
  return budgetDefiniEnJson(fichierAEnregistrer(ledger, b));
}

describe('[niveau 1] #546 · 1. Le budget du projet en JSON', () => {
  it('sur l’exemple et sur un fichier inventé : la version du format, les parties de l’assistant ou d’une section, le nom du brouillon', async () => {
    const ex = await jouer(['budget', '--exemple', '--date', DATE], RACINE);
    expect(ex.code, ex.erreur).toBe(0);
    const d = ex.json();
    expect(d.budget.format).toBe('tirelire-budget');
    expect(d.fileName).toBe(nomDuBrouillon(DATE));
    expect(Object.keys(d.budget).sort()).toEqual(['accounts', 'automations', 'categories', 'format', 'needs', 'planned_flows', 'settings', 'tirelires', 'version'].sort());
    expect(Object.keys(d.budget.settings).sort()).toEqual(['periodStartDay', 'principalCushion']);
    const { dossier, fichier } = await fichierInvente();
    for (const section of ['comptes', 'revenus', 'tirelires', 'categories'] as const) {
      const r = await jouer(['budget', fichier, '--section', section, '--date', DATE], dossier);
      expect(r.code, r.erreur).toBe(0);
      const lu = lireBudgetJson(r.json().budget);
      expect(lu.ok).toBe(true);
      if (lu.ok) expect([...Object.keys(lu.budget.tables), ...Object.keys(lu.budget.settings)].sort()).toEqual([...PARTIES_DES_SECTIONS[section]].sort());
    }
  });

  it('enregistré tel quel, il s’importe sans refus ; appliqué au même projet, avec ou sans lui-même pour lecture, il ne donne aucune différence', async () => {
    const { dossier, fichier } = await fichierInvente();
    const r = await jouer(['budget', fichier, '--date', DATE], dossier);
    writeFileSync(join(dossier, 'lecture.json'), r.sortie);
    writeFileSync(join(dossier, 'budget.json'), JSON.stringify(r.json().budget));
    const { store, ledger } = await charger(fichier);
    expect(importerBudgetJson(readFileSync(join(dossier, 'budget.json'), 'utf8'), ledger).ok).toBe(true);
    store.close();
    for (const lecture of [[], ['--lecture', join(dossier, 'lecture.json')]]) {
      const p = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'budget.json'), ...lecture, '--date', DATE], dossier);
      expect(p.code, p.erreur).toBe(0);
      expect(p.json().changes).toEqual([]);
      expect(p.json().summary.difference.empty).toBe(true);
      expect(p.json().summary.difference.conflicts).toEqual([]);
    }
  });
});

describe('[niveau 1] #546 · 2. Ce que l’exemple propose', () => {
  it('sur un projet vierge : les réglages et le compte principal, tous les raccourcis, et, avec --tous, le brouillon de l’assistant parcouru sans autre geste', async () => {
    const { dossier, fichier } = await fichierInvente(true);
    const r = await jouer(['propositions-budget', fichier, '--date', DATE], dossier);
    expect(r.code, r.erreur).toBe(0);
    const d = r.json();
    expect(d.blankProject).toBe(true);
    expect(Object.keys(d.settings).sort()).toEqual(['periodStartDay', 'principalCushion']);
    expect(d.mainAccount.toFill).toEqual({ name: true, balance: true });
    expect(d.shortcuts.accounts.length).toBeGreaterThan(0);
    expect(d.shortcuts.orders).toEqual([]); // leurs comptes ne sont pas dans le budget proposé
    const tous = await jouer(['propositions-budget', fichier, '--tous', '--date', DATE], dossier);
    expect(tous.code, tous.erreur).toBe(0);
    const { store, ledger } = await charger(fichier);
    expect(auxIdentifiantsPres(tous.json().budget)).toBe(auxIdentifiantsPres(parcourir(ledger)));
    for (const section of ['comptes', 'revenus', 'tirelires', 'categories'] as const) {
      const t = await jouer(['propositions-budget', fichier, '--section', section, '--tous', '--date', DATE], dossier);
      expect(t.code, t.erreur).toBe(0);
      expect(t.json().shortcuts.orders).toEqual([]);
      expect(auxIdentifiantsPres(t.json().budget)).toBe(auxIdentifiantsPres(parcourir(ledger, section)));
    }
    store.close();
  });

  it('seuls les raccourcis nommés sont posés ; un raccourci qui ne reste plus est refusé, code 1', async () => {
    const { dossier, fichier } = await fichierInvente(true);
    const d = (await jouer(['propositions-budget', fichier, '--date', DATE], dossier)).json();
    const compte = d.shortcuts.accounts[0].name as string;
    const r = await jouer(['propositions-budget', fichier, '--comptes', compte, '--date', DATE], dossier);
    expect(r.code, r.erreur).toBe(0);
    const comptes = r.json().budget.accounts.map((a: { name: string }) => a.name);
    expect(comptes).toContain(compte);
    expect(comptes).toHaveLength(2); // le compte principal, renseigné, et celui-là
    expect(r.json().budget.tirelires ?? []).toEqual([]);
    expect(r.json().shortcuts.accounts.map((a: { name: string }) => a.name)).not.toContain(compte);
    const ex = await jouer(['propositions-budget', '--exemple', '--comptes', compte, '--date', DATE], RACINE);
    expect(ex.code).toBe(1);
    expect(ex.erreur).toMatch(/ne reste plus/);
  });
});

describe('[niveau 1] #546 · 3 à 7. Appliquer un budget JSON', () => {
  it('un budget que l’assistant refuserait l’est avec le même message, code 1 ; un chemin dans le clone, code 2', async () => {
    const { dossier, fichier } = await fichierInvente();
    writeFileSync(join(dossier, 'faux.json'), '{"format":"tirelire-budget","version":5,"accounts":[{"id":"x"}]}');
    const r = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'faux.json')], dossier);
    expect(r.code).toBe(1);
    const { store, ledger } = await charger(fichier);
    const attendu = brouillonDUnBudget(ledger, readFileSync(join(dossier, 'faux.json'), 'utf8'));
    store.close();
    expect(attendu.ok).toBe(false);
    if (!attendu.ok) expect(r.erreur.trim()).toBe(`--budget : ${attendu.message} Rien n’a été écrit.`);
    const clone = await jouer(['appliquer-budget', fichier, '--budget', join(RACINE, 'package.json')], dossier);
    expect(clone.code).toBe(2);
  });

  it('le budget d’une section ne change qu’elle ; la proposition rend le résumé de l’assistant, la validation écrit ce qu’écrit « Valider mon budget »', async () => {
    const { dossier, fichier } = await fichierInvente();
    const lecture = (await jouer(['budget', fichier, '--section', 'tirelires', '--date', DATE], dossier)).json();
    const budget = lecture.budget;
    budget.tirelires[0].name = 'Tirelire renommée';
    // Une tirelire retirée, avec ses besoins : l'ordre qui la désigne reste tel quel.
    const [retiree] = budget.tirelires.splice(1, 1);
    budget.needs = budget.needs.filter((n: { tirelire_id: string }) => n.tirelire_id !== retiree.id);
    writeFileSync(join(dossier, 'b.json'), JSON.stringify(budget));
    const p = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'b.json'), '--date', DATE], dossier);
    expect(p.code, p.erreur).toBe(0);
    const prop = p.json();
    expect(new Set(prop.changes.map((c: { table: string }) => c.table))).toEqual(new Set(['tirelires', 'needs']));
    // Le même geste par les fonctions du cœur que l'assistant appelle pour un budget importé.
    const { store, ledger } = await charger(fichier);
    const lu = brouillonDUnBudget(ledger, readFileSync(join(dossier, 'b.json'), 'utf8'));
    expect(lu.ok).toBe(true);
    if (!lu.ok) return;
    const resume = resumeDeLAssistant(ledger, lu.brouillon, DATE);
    const s = prop.summary;
    expect(s.difference.parts.map((x: { part: string }) => x.part)).toEqual(resume.difference.parties.map((x) => x.cle));
    expect(s.difference.registeredOrdersTouched.map((o: { flowId: string }) => o.flowId)).toEqual(resume.difference.ordres.map((o) => o.ordre.id));
    expect(s.plan.margin).toBe(resume.plan.plan.totals.margin);
    expect(s.plan.announcements).toBe(resume.plan.annonces);
    expect(s.standingOrders.map((o: { flowId: string }) => o.flowId)).toEqual(resume.ordres.map((o) => o.ordre.id));
    expect(s.ordersToPlace.map((o: { amount: number }) => o.amount)).toEqual(resume.aPoser.map((o) => o.proposal.amount));
    avantDeValider(ledger, lu.brouillon, DATE);
    validerLeBrouillon(store, ledger, lu.brouillon);
    const parLAssistant = lignes(store);
    store.close();
    const e = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'b.json'), '--date', DATE, '--valider', prop.proposal], dossier);
    expect(e.code, e.erreur).toBe(0);
    const apres = await charger(fichier);
    expect(lignes(apres.store)).toEqual(parLAssistant);
    apres.store.close();
  });

  it('sur un projet vierge, le budget de --tous appliqué écrit, aux identifiants près, ce qu’écrit l’assistant parcouru jusqu’à « Valider mon budget »', async () => {
    const { dossier, fichier } = await fichierInvente(true);
    writeFileSync(join(dossier, 'tous.json'), (await jouer(['propositions-budget', fichier, '--tous', '--date', DATE], dossier)).sortie);
    const p = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'tous.json'), '--date', DATE], dossier);
    expect(p.code, p.erreur).toBe(0);
    expect(p.json().summary.standingOrders.some((o: { registered: boolean }) => !o.registered)).toBe(true); // l'ordre de l'exemple ne s'enregistre qu'à la validation
    const { store, ledger } = await charger(fichier);
    const b = nouveauBrouillon(ledger);
    const cible = cibleDuBrouillon(ledger, b, DATE, () => uuidv7());
    const s = sectionsDuBrouillon(cible);
    for (const etape of ETAPES_SEMEES) semerEtape(b, etape, s, cible);
    avantDeValider(ledger, b, DATE);
    validerLeBrouillon(store, ledger, b);
    const parLAssistant = sansIdentifiants(lignes(store));
    store.close();
    const e = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'tous.json'), '--date', DATE, '--valider', p.json().proposal], dossier);
    expect(e.code, e.erreur).toBe(0);
    const apres = await charger(fichier);
    const parLaCommande = sansIdentifiants(lignes(apres.store));
    apres.store.close();
    expect(parLaCommande).toEqual(parLAssistant);
  });

  it('[niveau 0] 6. l’état lu : la lecture gardée garde ce que le projet a changé depuis, et dit les conflits ; sans elle, la différence le montre', async () => {
    const { dossier, fichier } = await fichierInvente();
    const lecture = await jouer(['budget', fichier, '--date', DATE], dossier);
    writeFileSync(join(dossier, 'lecture.json'), lecture.sortie);
    const budget = lecture.json().budget;
    const [t0, t1, t2] = budget.tirelires as Array<{ id: string; name: string }>;
    t0!.name = 'Changée par le budget';
    t1!.name = 'Changée des deux côtés';
    writeFileSync(join(dossier, 'b.json'), JSON.stringify(budget));
    // Le projet change entre-temps : par une autre commande qui écrit, et par un paquet reçu.
    const ajout = await jouer(['ajouter-compte', fichier, '--nom', 'Compte venu d’ailleurs', '--solde', '100'], dossier);
    expect(ajout.code, ajout.erreur).toBe(0);
    expect((await jouer(['ajouter-compte', fichier, '--nom', 'Compte venu d’ailleurs', '--solde', '100', '--valider', ajout.json().proposal], dossier)).code).toBe(0);
    const autre = await relie({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
    await relierLeFichier(fichier, [autre]);
    const tl = autre.load().tirelires.find((t) => t.id === t1!.id)!;
    autre.upsert('tirelires', { ...tl, name: 'Changée ailleurs' });
    // Une ligne que le projet change et que le budget ne change pas (ajouté par l'auditeur).
    const tl2 = autre.load().tirelires.find((t) => t.id === t2!.id)!;
    autre.upsert('tirelires', { ...tl2, name: 'Seulement ailleurs' });
    const cat = autre.load().categories.find((c) => !c.deletedAt)!;
    autre.remove('categories', cat.id);
    writeFileSync(join(dossier, 'paquet.json'), (await makeBundleFile(autre, undefined, 'Ailleurs')).text);
    autre.close();
    const pq = await jouer(['recevoir-paquet', fichier, '--paquet', join(dossier, 'paquet.json')], dossier);
    expect((await jouer(['recevoir-paquet', fichier, '--paquet', join(dossier, 'paquet.json'), '--valider', pq.json().proposal], dossier)).code).toBe(0);

    const sans = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'b.json'), '--date', DATE], dossier);
    expect(sans.code, sans.erreur).toBe(0);
    const partsSans = sans.json().summary.difference.parts as Array<{ part: string; removed: Array<{ id: string; name: string }>; added: Array<{ id: string }> }>;
    // Sans la lecture, ce que le projet a changé depuis et que le budget porte autrement se montre comme différence.
    expect(partsSans.find((x) => x.part === 'accounts')!.removed.map((r) => r.name)).toContain('Compte venu d’ailleurs');
    expect(partsSans.find((x) => x.part === 'categories')!.added.map((r) => r.id)).toContain(cat.id);
    // Rien ne s'écrit qu'elle ne montre : chaque ligne que la validation écrirait est dans la différence (ajouté par l'auditeur).
    const montrees = new Set(
      (sans.json().summary.difference.parts as Array<{ added: Array<{ id: string }>; modified: Array<{ id: string }>; removed: Array<{ id: string }>; enteringRemoved: Array<{ id: string }> }>).flatMap((x) =>
        [...x.added, ...x.modified, ...x.removed, ...x.enteringRemoved].map((r) => r.id),
      ),
    );
    const ecrites = (sans.json().changes as Array<{ table: string; id: string }>).filter((c) => c.table !== 'settings').map((c) => c.id);
    expect(ecrites.length).toBeGreaterThan(0);
    expect(ecrites.filter((id) => !montrees.has(id))).toEqual([]);
    expect(montrees.has(t2!.id)).toBe(true);

    const avec = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'b.json'), '--lecture', join(dossier, 'lecture.json'), '--date', DATE], dossier);
    expect(avec.code, avec.erreur).toBe(0);
    const s = avec.json().summary;
    expect(s.difference.conflicts.map((c: { id: string }) => c.id)).toEqual([t1!.id]);
    expect(s.difference.conflicts[0].kept.name).toBe('Changée des deux côtés');
    expect(s.difference.conflicts[0].discarded.name).toBe('Changée ailleurs');
    expect(s.difference.conflicts[0].differences.columns.map((c: { column: string }) => c.column)).toEqual(['name']);
    const e = await jouer(['appliquer-budget', fichier, '--budget', join(dossier, 'b.json'), '--lecture', join(dossier, 'lecture.json'), '--date', DATE, '--valider', avec.json().proposal], dossier);
    expect(e.code, e.erreur).toBe(0);
    const { store, ledger } = await charger(fichier);
    store.close();
    expect(ledger.accounts.some((a) => a.name === 'Compte venu d’ailleurs' && !a.deletedAt)).toBe(true);
    expect(ledger.categories.find((c) => c.id === cat.id)!.deletedAt).toBeDefined();
    expect(ledger.tirelires.find((t) => t.id === t0!.id)!.name).toBe('Changée par le budget');
    expect(ledger.tirelires.find((t) => t.id === t1!.id)!.name).toBe('Changée des deux côtés');
    expect(ledger.tirelires.find((t) => t.id === t2!.id)!.name).toBe('Seulement ailleurs');
  });
});

/** Une valeur telle que la commande la rend en JSON, sans les noms que la lecture pose à côté des identifiants. */
function nommerCommeLaCommande(v: unknown): unknown {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

/** Le même brouillon par les fonctions du cœur que l'assistant appelle pour un budget importé, et par la commande, sur la même base, au même instant (point 7). */
async function memeGeste(dossier: string, fichier: string, budget: string, lecture?: string) {
  const copieDuFichier = join(dossier, 'meme-base.sqlite');
  writeFileSync(copieDuFichier, readFileSync(fichier));
  const args = ['appliquer-budget', fichier, '--budget', budget, ...(lecture ? ['--lecture', lecture] : []), '--date', DATE];
  const p = await jouer(args, dossier);
  expect(p.code, p.erreur).toBe(0);
  const s = p.json().summary;
  const { store, ledger } = await charger(copieDuFichier);
  const lectureLue = lecture ? (JSON.parse(readFileSync(lecture, 'utf8')) as { budget: unknown }).budget : undefined;
  const doc = JSON.parse(readFileSync(budget, 'utf8')) as Record<string, unknown>;
  // Le document que rend une lecture se prend par son budget, comme la commande le prend.
  const lu = brouillonDUnBudget(ledger, 'format' in doc ? readFileSync(budget, 'utf8') : doc['budget'], lectureLue);
  expect(lu.ok).toBe(true);
  if (!lu.ok) throw new Error(lu.message);
  const resume = resumeDeLAssistant(ledger, lu.brouillon, DATE);
  expect(s.difference.parts.map((x: { part: string }) => x.part)).toEqual(resume.difference.parties.map((x) => x.cle));
  expect(s.difference.conflicts.map((c: { id: string }) => c.id)).toEqual(resume.difference.conflits.map((c) => c.id));
  expect(s.difference.registeredOrdersTouched.map((o: { flowId: string }) => o.flowId)).toEqual(resume.difference.ordres.map((o) => o.ordre.id));
  expect(s.plan.margin).toBe(resume.plan.plan.totals.margin);
  expect(s.plan.announcements).toBe(resume.plan.annonces);
  expect(s.standingOrders.map((o: { flowId: string }) => o.flowId)).toEqual(resume.ordres.map((o) => o.ordre.id));
  expect(s.ordersToPlace.map((o: { amount: number }) => o.amount)).toEqual(resume.aPoser.map((o) => o.proposal.amount));
  // Chaque autre valeur du résumé, de la fonction du cœur qui la donne (ajouté par l'auditeur, point 4).
  expect(s.difference.empty).toBe(resume.difference.vide);
  for (const [i, partie] of resume.difference.parties.entries()) {
    const x = s.difference.parts[i];
    expect(x.added.map((r: { id: string }) => r.id)).toEqual(partie.ajouts.map((r) => r.id));
    expect(x.removed.map((r: { id: string }) => r.id)).toEqual(partie.retraits.map((r) => r.id));
    expect(x.enteringRemoved.map((r: { id: string }) => r.id)).toEqual(partie.entreesRetirees.map((r) => r.id));
    expect(x.modified.map((m: { id: string; columns: Array<{ column: string }> }) => [m.id, m.columns.map((c) => c.column)])).toEqual(partie.modifications.map((m) => [m.id, m.colonnes.map((c) => c.prop)]));
  }
  expect(s.difference.settings.map((r: { setting: string; after: unknown }) => [r.setting, r.after])).toEqual(resume.difference.reglages.map((r) => [r.cle, r.apres ?? null]));
  expect(s.difference.registeredOrdersTouched.map((o: { unallocatedOnAccountId: string | null }) => o.unallocatedOnAccountId)).toEqual(resume.difference.ordres.map((o) => o.compte ?? null));
  // Les versions d'un conflit portent, à côté de chaque identifiant, le nom que la lecture pose.
  expect(s.difference.conflicts).toMatchObject(
    resume.difference.conflits.map((c) => ({ table: c.table, id: c.id, kept: nommerCommeLaCommande(c.retenue), discarded: nommerCommeLaCommande(c.ecartee), differences: nommerCommeLaCommande(c.differences) })),
  );
  expect([s.plan.period, s.plan.incomes, s.plan.fixedCharges, s.plan.requested, s.plan.needsInForce, s.plan.funded, s.plan.cushion]).toEqual([
    nommerCommeLaCommande(resume.plan.period),
    resume.plan.plan.totals.incomes,
    resume.plan.plan.totals.fixedCharges,
    resume.plan.plan.totals.requested,
    resume.plan.besoinsEnVigueur,
    resume.plan.plan.totals.funded,
    resume.plan.plan.totals.cushion,
  ]);
  expect('principalUnallocated' in s.plan).toBe(resume.plan.nonAffecteSignale);
  expect(s.plan.shortfalls.length).toBe(resume.plan.manques.length);
  expect(s.placements.map((p: { tirelireId: string }) => p.tirelireId)).toEqual(resume.placements.map((t) => t.id));
  expect(s.standingOrders.map((o: { registered: boolean; requested: number; partsRecorded: unknown[] }) => [o.registered, o.requested, o.partsRecorded.length])).toEqual(
    resume.ordres.map((o) => [o.estEnregistre, o.demande, o.carte.ventilation.allocation?.length ?? 0]),
  );
  avantDeValider(ledger, lu.brouillon, DATE);
  validerLeBrouillon(store, ledger, lu.brouillon);
  const parLAssistant = lignes(store);
  store.close();
  const e = await jouer([...args, '--valider', p.json().proposal], dossier);
  expect(e.code, e.erreur).toBe(0);
  const apres = await charger(fichier);
  expect(lignes(apres.store)).toEqual(parLAssistant);
  apres.store.close();
  return p.json();
}

/** Les lignes portées d'une table, sans les retirées, dans un ordre qui ne dépend pas de leur rang. */
function portees(lignesDeLaTable: Array<{ id: string; deleted_at?: string | null }>): string[] {
  return lignesDeLaTable.filter((r) => !r.deleted_at).map((r) => JSON.stringify(r)).sort();
}

describe('[niveau 1] #546 · 6 et 7. Un budget tenu ailleurs ; le même brouillon par l’assistant et par la commande', () => {
  it('[niveau 0] 6 et 7. un budget tenu ailleurs, appliqué sans lecture : pour chaque partie qu’il définit, le projet porte ensuite exactement ses lignes', async () => {
    const { dossier, fichier } = await fichierInvente();
    const budget = (await jouer(['budget', fichier, '--date', DATE], dossier)).json().budget;
    budget.accounts[0].name = 'Compte renommé ailleurs';
    // Une tirelire que seuls ses besoins désignent, retirée avec eux, une fois qu'aucune catégorie ne l'a pour défaut.
    for (const c of budget.categories) if (c.tirelire_id === 'env-divers') delete c.tirelire_id;
    const sansSesBesoins = (id: string) => JSON.stringify({ ...budget, tirelires: [], needs: budget.needs.filter((n: { tirelire_id: string }) => n.tirelire_id !== id) });
    const rang = budget.tirelires.findIndex((t: { id: string }) => !sansSesBesoins(t.id).includes(t.id));
    expect(rang).toBeGreaterThanOrEqual(0);
    const [retiree] = budget.tirelires.splice(rang, 1);
    budget.needs = budget.needs.filter((n: { tirelire_id: string }) => n.tirelire_id !== retiree.id);
    budget.categories.push({ id: uuidv7(), name: 'Catégorie tenue ailleurs', nature: 'expense' });
    budget.settings.periodStartDay = (budget.settings.periodStartDay % 28) + 1;
    writeFileSync(join(dossier, 'ailleurs.json'), JSON.stringify(budget));
    await memeGeste(dossier, fichier, join(dossier, 'ailleurs.json'));
    const relu = (await jouer(['budget', fichier, '--date', DATE], dossier)).json().budget;
    for (const t of ['accounts', 'tirelires', 'needs', 'categories', 'planned_flows']) expect(portees(relu[t]), t).toEqual(portees(budget[t]));
    expect(relu.settings).toEqual(budget.settings);
  });

  it('un budget lu puis modifié, avec et sans sa lecture, après que le projet a changé : la commande rend ce que le résumé montre et écrit ce qu’écrit l’assistant', async () => {
    for (const avecLecture of [true, false]) {
      const { dossier, fichier } = await fichierInvente();
      const lecture = await jouer(['budget', fichier, '--date', DATE], dossier);
      writeFileSync(join(dossier, 'lecture.json'), lecture.sortie);
      const budget = lecture.json().budget;
      budget.tirelires[0].name = 'Changée par le budget';
      budget.tirelires[1].name = 'Changée des deux côtés';
      writeFileSync(join(dossier, 'b.json'), JSON.stringify(budget));
      const ajout = await jouer(['ajouter-compte', fichier, '--nom', 'Compte venu d’ailleurs', '--solde', '100'], dossier);
      expect((await jouer(['ajouter-compte', fichier, '--nom', 'Compte venu d’ailleurs', '--solde', '100', '--valider', ajout.json().proposal], dossier)).code).toBe(0);
      const autre = await relie({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
      await relierLeFichier(fichier, [autre]);
      const tl = autre.load().tirelires.find((t) => t.id === budget.tirelires[1].id)!;
      autre.upsert('tirelires', { ...tl, name: 'Changée ailleurs' });
      writeFileSync(join(dossier, 'paquet.json'), (await makeBundleFile(autre, undefined, 'Ailleurs')).text);
      autre.close();
      const pq = await jouer(['recevoir-paquet', fichier, '--paquet', join(dossier, 'paquet.json')], dossier);
      expect((await jouer(['recevoir-paquet', fichier, '--paquet', join(dossier, 'paquet.json'), '--valider', pq.json().proposal], dossier)).code).toBe(0);
      const rendu = await memeGeste(dossier, fichier, join(dossier, 'b.json'), avecLecture ? join(dossier, 'lecture.json') : undefined);
      expect(rendu.summary.difference.conflicts.length, String(avecLecture)).toBe(avecLecture ? 1 : 0);
    }
  });

  it('pour une section, et pour le budget de --tous sur un projet vierge : la même proposition et les mêmes lignes', async () => {
    const section = await fichierInvente();
    const b = (await jouer(['budget', section.fichier, '--section', 'comptes', '--date', DATE], section.dossier)).json().budget;
    b.accounts[0].name = 'Compte renommé';
    b.settings.principalCushion = (b.settings.principalCushion ?? 0) + 10000;
    writeFileSync(join(section.dossier, 'b.json'), JSON.stringify(b));
    const p = await memeGeste(section.dossier, section.fichier, join(section.dossier, 'b.json'));
    expect(new Set(p.changes.map((c: { table: string }) => c.table))).toEqual(new Set(['accounts', 'settings']));
    const vierge = await fichierInvente(true);
    writeFileSync(join(vierge.dossier, 'tous.json'), (await jouer(['propositions-budget', vierge.fichier, '--tous', '--date', DATE], vierge.dossier)).sortie);
    await memeGeste(vierge.dossier, vierge.fichier, join(vierge.dossier, 'tous.json'));
  });
});

describe('[niveau 1] #546 · 4, 5 et 7. Une ligne qui entre retirée', () => {
  it('une tirelire que le budget porte retirée, qu’un ordre de l’exemple désigne : la proposition la dit entrer retirée, et l’ordre garde sa part (#409), comme par l’assistant (ajouté par l’auditeur)', async () => {
    const { dossier, fichier } = await fichierInvente(true);
    const budget = (await jouer(['propositions-budget', fichier, '--tous', '--date', DATE], dossier)).json().budget;
    type Action = { allocation?: Array<{ tirelireId?: string }> } | null | undefined;
    const ordre = (budget.planned_flows as Array<{ name: string; action?: Action }>).find((f) => f.action?.allocation?.some((x) => x.tirelireId));
    expect(ordre, 'un ordre de l’exemple ventilé sur une tirelire').toBeDefined();
    const part = ordre!.action!.allocation!.find((x) => x.tirelireId)!;
    for (const t of budget.tirelires as Array<{ id: string; deleted_at?: string | null }>) if (t.id === part.tirelireId) t.deleted_at = `${DATE}T00:00:00.000Z`;
    writeFileSync(join(dossier, 'retiree.json'), JSON.stringify(budget));
    const rendu = await memeGeste(dossier, fichier, join(dossier, 'retiree.json'));
    const tirelires = (rendu.summary.difference.parts as Array<{ part: string; enteringRemoved: Array<{ id: string }> }>).find((x) => x.part === 'tirelires')!;
    expect(tirelires.enteringRemoved.map((r) => r.id)).toContain(part.tirelireId);
    const { store, ledger } = await charger(fichier);
    store.close();
    expect(ledger.plannedFlows.find((f) => f.name === ordre!.name)!.action?.allocation?.some((x) => x.tirelireId === part.tirelireId)).toBe(true);
  });
});

describe('[niveau 0] #546 · 10. Rien ne sort, rien d’autre ne s’écrit', () => {
  it('les deux lectures n’écrivent rien et ne créent pas l’instance de la session', async () => {
    const { dossier, fichier } = await fichierInvente();
    const avant = readdirSync(dossier).sort();
    expect((await jouer(['budget', fichier], dossier)).code).toBe(0);
    expect((await jouer(['propositions-budget', fichier, '--tous'], dossier)).code).toBe(0);
    expect(readdirSync(dossier).sort()).toEqual(avant);
    expect(existsSync(`${fichier}.instance.json`)).toBe(false);
  });

  it('les deux lectures, la première par le point d’entrée, et la commande qui écrit, avec toute connexion hors de la machine refusée : leur résultat, et seulement le fichier et son instance écrits (ajouté par l’auditeur)', async () => {
    const { dossier, fichier } = await fichierInvente(true);
    const octets = readFileSync(fichier);
    const rejeu = await lancerSansSortie(['budget', 'budget.sqlite', '--date', DATE], dossier, [
      { nom: 'propositions-budget', args: ['budget.sqlite', '--tous', '--date', DATE], cwd: dossier, vers: 'tous.json' },
      { nom: 'appliquer-budget', args: ['budget.sqlite', '--budget', 'tous.json', '--date', DATE], cwd: dossier, valide: true },
    ]);
    expect(rejeu.manques, rejeu.stderr).toEqual([]);
    const [budget, lecture, proposition, validation] = rejeu.etapes;
    expect(rejeu.etapes.map((e) => [e.nom, e.etape, e.code, e.sortie.length > 0])).toEqual([
      ["point d'entrée", 'commande', 0, true],
      ['propositions-budget', 'commande', 0, true],
      ['appliquer-budget', 'proposition', 0, true],
      ['appliquer-budget', 'validation', 0, true],
    ]);
    const avant = createHash('sha1').update(octets).digest('hex');
    for (const l of [budget, lecture]) expect(l!.dossier).toEqual({ 'budget.sqlite': avant });
    expect(Object.keys(proposition!.dossier)).toEqual(['budget.sqlite', 'tous.json']);
    expect(proposition!.dossier['budget.sqlite']).toBe(avant);
    expect(Object.keys(validation!.dossier)).toEqual(['budget.sqlite', 'budget.sqlite.instance.json', 'tous.json']);
    expect(validation!.dossier['budget.sqlite']).not.toBe(avant);
    // Témoins : une connexion tentée fait rougir en nommant la commande, erreur interceptée ou non.
    expect(rejeu.temoins, rejeu.stderr).toEqual(TEMOINS_ROUGES);
  }, 120_000);
});

describe('[niveau 1] #546 · 9. Chaque fonction faite', () => {
  it('chaque fonction du cœur que l’assistant, son brouillon, la différence qu’il dit et « Importer un budget » appellent est faite par une commande', async () => {
    const coeur = await import('../src/index.js');
    const faites = new Set<unknown>(COMMANDES.flatMap((c) => c.fait));
    const fichiers = ['apps/web/src/views/Wizard.svelte', 'apps/web/src/views/ImportBudget.svelte', 'apps/web/src/lib/brouillon.ts', 'apps/web/src/lib/differenceAssistant.ts'];
    const appelees = new Set<string>();
    for (const f of fichiers) {
      const texte = readFileSync(join(RACINE, f), 'utf8');
      for (const m of texte.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@tirelire\/core'/g))
        for (const n of m[1]!.split(',')) {
          const nom = n.trim().replace(/\s+as\s+\w+$/, '');
          if (nom && !nom.startsWith('type ')) appelees.add(nom);
        }
      for (const m of texte.matchAll(/export\s*\{([^}]*)\}\s*from\s*'@tirelire\/core'/g))
        for (const n of m[1]!.split(',')) {
          const nom = n.trim().replace(/\s+as\s+\w+$/, '');
          if (nom && !nom.startsWith('type ')) appelees.add(nom);
        }
    }
    // L'écriture du brouillon par l'état de l'application, et la lecture d'un budget pour l'assistant.
    for (const n of ['brouillonDUnBudget', 'ecrireDansLeBrouillon', 'retirerDuBrouillon', 'reglerDansLeBrouillon', 'validerLeBrouillon', 'montrerLeBrouillon', 'nouveauBrouillon', 'fichierInchange']) appelees.add(n);
    // Écarté nommément (« Tranché », #546) : le retrait d'une ligne du brouillon n'est appelé que par le
    // retrait d'une ligne pendant une étape de l'assistant, un geste des sections dans le brouillon que la
    // ligne de commande ne reprend pas ; le budget JSON sans cette ligne donne le même brouillon (point 7).
    appelees.delete('retirerDuBrouillon');
    const manquentDans = (table: typeof COMMANDES) => {
      const f = new Set<unknown>(table.flatMap((c) => c.fait));
      return [...appelees].filter((n) => typeof (coeur as Record<string, unknown>)[n] === 'function' && !f.has((coeur as Record<string, unknown>)[n]));
    };
    expect(faites.size).toBeGreaterThan(0);
    expect(manquentDans(COMMANDES)).toEqual([]);
    // Témoin (ajouté par l'auditeur) : une table sans « appliquer-budget » laisse sans commande ce que l'assistant appelle pour valider.
    expect(manquentDans(COMMANDES.filter((c) => c.nom !== 'appliquer-budget'))).toEqual(expect.arrayContaining(['validerLeBrouillon', 'avantDeValider']));
  });

  it('la commande qui déclare la réponse à « Où dort chaque tirelire ? » l’appelle ; aucune ne déclare fait le retrait d’une ligne du brouillon, qu’aucune n’exécute (test du codeur)', async () => {
    const coeur = await import('../src/index.js');
    const declarent = (f: unknown) => COMMANDES.filter((c) => c.fait.includes(f as never)).map((c) => c.nom);
    expect(declarent(coeur.tirelirePlaceeSur)).toEqual(['appliquer-budget']);
    expect(declarent(coeur.retirerDuBrouillon)).toEqual([]);
    const { dossier, fichier, budget, ledger } = await preparerPlacements();
    const t = alive(ledger.tirelires)[0]!;
    // Espionnée sans rien changer à ce qu'elle fait, sur des modules rechargés pour ce seul test : sous
    // « --no-isolate », un fichier joué avant a déjà chargé le cœur, et l'espion n'y prendrait pas.
    const espion = vi.fn(coeur.tirelirePlaceeSur);
    vi.resetModules();
    vi.doMock('../src/ecran-tirelires.js', async (original) => ({ ...(await original<typeof import('../src/ecran-tirelires.js')>()), tirelirePlaceeSur: espion }));
    try {
      const { executer: executerEspionne } = await import('../bin/commandes.js');
      const args = ['appliquer-budget', fichier, '--budget', budget, '--placements', `${t.id}=`, '--date', DATE];
      expect(await executerEspionne(args, { cwd: dossier, sortie: () => {}, erreur: () => {} })).toBe(0);
      expect(espion).toHaveBeenCalled();
    } finally {
      vi.doUnmock('../src/ecran-tirelires.js');
      vi.resetModules();
    }
  });
});

/** Le budget du projet, gardé comme la lecture que rend la commande, pour y répondre à « Où dort chaque tirelire ? ». */
async function preparerPlacements() {
  const { dossier, fichier } = await fichierInvente();
  const lecture = await jouer(['budget', fichier, '--date', DATE], dossier);
  expect(lecture.code, lecture.erreur).toBe(0);
  const budget = join(dossier, 'b.json');
  writeFileSync(budget, lecture.sortie);
  const { store, ledger } = await charger(fichier);
  store.close();
  return { dossier, fichier, budget, ledger };
}

describe('[niveau 1] #546 · 3, 4 et 5. Où dort chaque tirelire, par la commande qui applique un budget JSON (tests du codeur)', () => {
  it('la réponse se pose comme l’assistant la pose : elle se lit dans la proposition, et la validation écrit ce qu’écrit « Valider mon budget »', async () => {
    const { dossier, fichier, budget, ledger } = await preparerPlacements();
    const sans = await jouer(['appliquer-budget', fichier, '--budget', budget, '--date', DATE], dossier);
    expect(sans.code, sans.erreur).toBe(0);
    expect((sans.json().summary.placements as unknown[]).length).toBeGreaterThan(1);
    // Une tirelire placée sur un autre compte offert que le sien, une autre sur « Peu importe ».
    const lu0 = brouillonDUnBudget(ledger, JSON.parse(readFileSync(budget, 'utf8')).budget);
    if (!lu0.ok) throw new Error(lu0.message);
    const montre = montrerLeBrouillon(ledger, lu0.brouillon);
    const [t1, t2] = placementsDemandes(montre, DATE);
    const compte = comptesOuDort(montre, t1!, DATE).find((a) => a.id !== t1!.placement[0]?.accountId)!;
    expect(compte).toBeDefined();
    expect(t2!.placement.length).toBeGreaterThan(0);
    const args = ['appliquer-budget', fichier, '--budget', budget, '--placements', `${t1!.id}=${compte.id},${t2!.id}=`, '--date', DATE];
    const p = await jouer(args, dossier);
    expect(p.code, p.erreur).toBe(0);
    const placements = p.json().summary.placements as Array<{ tirelireId: string; placement: unknown[] }>;
    expect(placements.find((x) => x.tirelireId === t1!.id)!.placement).toEqual([{ accountId: compte.id, accountName: compte.name, share: { kind: 'variable' } }]);
    expect(placements.find((x) => x.tirelireId === t2!.id)!.placement).toEqual([]);
    // Par l'assistant : les mêmes réponses posées par sa fonction, puis « Valider mon budget ».
    const copie = join(dossier, 'copie.sqlite');
    writeFileSync(copie, readFileSync(fichier));
    const { store, ledger: projet } = await charger(copie);
    const lu = brouillonDUnBudget(projet, JSON.parse(readFileSync(budget, 'utf8')).budget);
    if (!lu.ok) throw new Error(lu.message);
    ecrireDansLeBrouillon(lu.brouillon, 'tirelires', tirelirePlaceeSur(t1!, compte.id));
    ecrireDansLeBrouillon(lu.brouillon, 'tirelires', tirelirePlaceeSur(t2!, ''));
    avantDeValider(projet, lu.brouillon, DATE);
    validerLeBrouillon(store, projet, lu.brouillon);
    const parLAssistant = lignes(store);
    store.close();
    const e = await jouer([...args, '--valider', p.json().proposal], dossier);
    expect(e.code, e.erreur).toBe(0);
    const apres = await charger(fichier);
    expect(lignes(apres.store)).toEqual(parLAssistant);
    expect(alive(apres.ledger.tirelires).find((t) => t.id === t1!.id)!.placement).toEqual([{ accountId: compte.id, share: { kind: 'variable' } }]);
    expect(alive(apres.ledger.tirelires).find((t) => t.id === t2!.id)!.placement).toEqual([]);
    apres.store.close();
  });

  it('le « Déjà de côté » d’une tirelire que le budget crée suit le compte de la réponse, comme dans l’assistant (#483, point 5) ; celui d’une tirelire enregistrée reste sur ses comptes', async () => {
    const { dossier, fichier, budget, ledger } = await preparerPlacements();
    const json = JSON.parse(readFileSync(budget, 'utf8'));
    const modele = json.budget.tirelires.find((t: { opening_balances: unknown[] }) => t.opening_balances.length === 1)!;
    const surLeCompte = modele.opening_balances[0].accountId as string;
    const neuve = { ...modele, id: uuidv7(), name: 'Tirelire neuve 546', placement: [{ accountId: surLeCompte, share: { kind: 'variable' } }] };
    json.budget.tirelires.push(neuve);
    writeFileSync(budget, JSON.stringify(json));
    const lu = brouillonDUnBudget(ledger, json.budget);
    if (!lu.ok) throw new Error(lu.message);
    const montre = montrerLeBrouillon(ledger, lu.brouillon);
    const demandees = placementsDemandes(montre, DATE);
    const t = demandees.find((x) => x.id === neuve.id)!;
    const enregistree = demandees.find((x) => x.id === modele.id)!;
    const compte = comptesOuDort(montre, t, DATE).find((a) => a.id !== surLeCompte)!;
    expect(compte).toBeDefined();
    const args = ['appliquer-budget', fichier, '--budget', budget, '--placements', `${t.id}=${compte.id},${enregistree.id}=${compte.id}`, '--date', DATE];
    const p = await jouer(args, dossier);
    expect(p.code, p.erreur).toBe(0);
    const e = await jouer([...args, '--valider', p.json().proposal], dossier);
    expect(e.code, e.erreur).toBe(0);
    const apres = await charger(fichier);
    const vivantes = alive(apres.ledger.tirelires);
    expect(vivantes.find((x) => x.id === t.id)!.openingBalances).toEqual([{ accountId: compte.id, amount: t.openingBalances[0]!.amount }]);
    expect(vivantes.find((x) => x.id === enregistree.id)!.openingBalances).toEqual(alive(ledger.tirelires).find((x) => x.id === enregistree.id)!.openingBalances);
    apres.store.close();
  });

  it('une tirelire dont le résumé ne demande pas où elle dort, ou un compte qu’il n’offre pas, est refusé en le disant, code 1, rien n’étant écrit', async () => {
    const { dossier, fichier, budget, ledger } = await preparerPlacements();
    const avant = readFileSync(fichier);
    const t = alive(ledger.tirelires)[0]!;
    const compteInconnu = await jouer(['appliquer-budget', fichier, '--budget', budget, '--placements', `${t.id}=inconnu`, '--date', DATE], dossier);
    expect([compteInconnu.code, compteInconnu.erreur]).toEqual([1, expect.stringContaining('n’offre pas le compte inconnu')]);
    const inconnue = await jouer(['appliquer-budget', fichier, '--budget', budget, '--placements', 'inconnue=', '--date', DATE], dossier);
    expect([inconnue.code, inconnue.erreur]).toEqual([1, expect.stringContaining('ne demande pas où dort la tirelire inconnue')]);
    const malFormee = await jouer(['appliquer-budget', fichier, '--budget', budget, '--placements', t.id, '--date', DATE], dossier);
    expect(malFormee.code).toBe(2);
    expect(readFileSync(fichier).equals(avant)).toBe(true);
  });
});
