// Harnais d'audit de #798 : niveaux 0 et 2, hors registre. Tests du codeur retenus.
/**
 * #798 : une commande qui écrit refuse la catégorie, la tirelire, le compte ou le flux qui n'existe pas, ou qui
 * est supprimé, seul ou dans des parts : le refus nomme l'argument et la valeur, et rien ne se propose. La table
 * entière est parcourue : un argument qui prend un identifiant ou un document JSON et que ce test ne connaît pas
 * se nomme avec sa commande.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LedgerStore, exampleLedger } from '../src/index.js';
import { COMMANDES, ecriture, executer, type Argument, type Commande } from '../bin/commandes.js';

const SQL = await initSqlJs();
type Genre = 'categorie' | 'tirelire' | 'compte' | 'flux';

const INCONNUE = 'Inconnue';
const supprimee = (g: Genre) => `essai-${g}-supprime`;
const vivante = (g: Genre) => `essai-${g}-vivant`;
const nomVivant = (g: Genre) => `Nom ${g} 798`;

/** Ce que désigne chaque option qui prend un identifiant ; nul, ni catégorie, ni tirelire, ni compte, ni flux. */
const OPTIONS: Record<string, Genre | null> = {
  '--categorie': 'categorie', '--categories': 'categorie', '--parente': 'categorie',
  '--tirelire': 'tirelire', '--tirelires': 'tirelire',
  '--compte': 'compte', '--comptes': 'compte', '--sur-compte': 'compte', '--compte-cible': 'compte', '--contrepartie': 'compte', '--attend-sur': 'compte',
  '--flux': 'flux', '--charges': 'flux', '--ordre': 'flux',
  '--operation': null, '--operations': null, '--autre': null, '--garder': null, '--niveau': null, '--saisie': null, '--debit': null, '--credit': null, '--reprendre': null, '--retours': null,
  '--besoin': null, '--patron': null, '--profil': null, '--suit': null, '--depuis': null, '--automatisme': null, '--llm': null, '--retirer': null,
};
const CHAMPS: Record<string, Genre> = { categoryId: 'categorie', tirelireId: 'tirelire', accountId: 'compte' };
/** Les documents JSON qui ne désignent aucune ligne du projet ; `--budget` et `--lecture` portent les leurs, que le cœur vérifie. */
const SANS_LIGNE = ['importer --profil', 'importer --memoriser', 'importer --doublons', 'lisser --parts', 'appliquer-budget --budget', 'appliquer-budget --lecture', 'creer-patron-rapport --composition', 'modifier-patron-rapport --composition', 'recevoir-paquet --paquet'];

/** Les valeurs à refuser : un identifiant inconnu, une ligne supprimée et, là où seul l'identifiant se donne, un nom. */
const refusees = (g: Genre, parNom: boolean) => [INCONNUE, supprimee(g), ...(parNom ? [] : [nomVivant(g)])];

/** Les appels à refuser pour un argument : la valeur de l'option, et ce que le refus nomme ; nul si l'argument n'est pas connu. */
function essais(c: Commande, a: Argument): Array<{ valeur: string; nomme: string }> | null {
  const option = a.forme.split(' ')[0]!;
  if (SANS_LIGNE.includes(`${c.nom} ${option}`)) return [];
  if (option === '--placements') return refusees('compte', false).map((v) => ({ valeur: `${vivante('tirelire')}=${v}`, nomme: v })).concat(refusees('tirelire', false).map((v) => ({ valeur: `${v}=`, nomme: v })));
  if (c.nom === 'importer' && option === '--comptes') return refusees('compte', false).map((v) => ({ valeur: JSON.stringify({ 'CARTE ESSAI': v }), nomme: v }));
  // Un ordre désigne ses tirelires, et l'ordre enregistré, par leur identifiant ou leur nom (#25).
  if (`${c.nom} ${option}` === 'diviser-ordre --ordres')
    return refusees('tirelire', true).map((v) => ({ valeur: JSON.stringify([{ tirelires: [v] }]), nomme: v })).concat(refusees('flux', true).map((v) => ({ valeur: JSON.stringify([{ flowId: v }]), nomme: v })));
  // De l'identifiant d'un retour à celui de sa tirelire (#514).
  if (`${c.nom} ${option}` === 'reprendre-compte --tirelires-des-retours') return refusees('tirelire', false).map((v) => ({ valeur: JSON.stringify({ retour: v }), nomme: v }));
  if (/<json>|\.json>/.test(a.forme)) {
    const champs = Object.keys(CHAMPS).filter((k) => a.dit.includes(`« ${k} »`));
    if (!champs.length) return null;
    return champs.flatMap((k) => [...refusees(CHAMPS[k]!, false), 12].map((v) => ({ valeur: JSON.stringify([{ kind: 'variable', amount: 0, [k]: v }]), nomme: String(v) })));
  }
  if (!/<[^>]*\b(id|compte|tirelire|flux|cat[ée]gorie)\b[^>]*>/.test(a.forme)) return [];
  const genre = OPTIONS[option];
  if (genre === undefined) return null;
  return genre === null ? [] : refusees(genre, a.forme.includes('nom')).map((v) => ({ valeur: v, nomme: v }));
}

/** Ce que l'appel d'essai doit porter d'autre pour que l'argument s'y donne ; `sans`, ce qu'il ne porte plus. */
const AUTREMENT: Record<string, { avec?: string[]; sans?: string[] }> = {
  // La colonne compte du relevé d'essai : son libellé.
  'importer --comptes': { avec: ['--profil', '{"columns":{"account":"Libellé"}}'], sans: ['--compte-cible'] },
  // Le panneau d'un revenu ou d'une charge fixe ne porte pas ces champs : un virement.
  ...Object.fromEntries(['--compte', '--tirelire', '--contrepartie'].map((o) => [`panneau-flux ${o}`, { avec: ['--flux', 'essai-virement'], sans: ['--flux'] }])),
  ...Object.fromEntries(['--compte', '--flux', '--tirelire'].map((o) => [`supprimer-ligne ${o}`, { sans: ['--categorie'] }])),
  'adopter-suggestion --tirelire': { sans: ['--categorie'] },
};

async function jouer(args: string[], cwd: string, commandes: readonly Commande[] = COMMANDES) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) }, commandes);
  return { code, sortie, erreur };
}

/** Un fichier d'essai, de données inventées (D84), et l'appel d'essai de la commande ; il porte de chaque genre une ligne vivante et une supprimée. */
async function preparer(c: Commande): Promise<{ dossier: string; fichier: string; args: string[] }> {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-798-'));
  const fichier = join(dossier, 'budget.sqlite');
  const app = await LedgerStore.create({ sqlJs: SQL });
  for (const a of exampleLedger().accounts) app.upsert('accounts', a);
  writeFileSync(fichier, app.export());
  app.close();
  const args = [...(await c.ecrit!.essai(dossier))];
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
  for (const [id, plus] of [[vivante, false], [supprimee, true]] as const) {
    const ex = exampleLedger();
    s.upsert('categories', { id: id('categorie'), name: nomVivant('categorie'), nature: 'expense' });
    s.upsert('tirelires', { ...ex.tirelires[0]!, id: id('tirelire'), name: nomVivant('tirelire') });
    s.upsert('accounts', { ...ex.accounts.find((a) => a.kind !== 'principal' && !a.tracksSettlement)!, id: id('compte'), name: nomVivant('compte') });
    s.upsert('plannedFlows', { id: id('flux'), name: nomVivant('flux'), kind: 'fixedCharge', amount: -1000, accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, dateWindowDays: 5 });
    if (plus) for (const [k, g] of [['categories', 'categorie'], ['tirelires', 'tirelire'], ['accounts', 'compte'], ['plannedFlows', 'flux']] as const) s.remove(k, id(g));
  }
  s.upsert('plannedFlows', { id: 'essai-virement', name: 'Virement 798', kind: 'transfer', amount: -1000, accountId: 'acc-principal', counterpartAccountId: vivante('compte'), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, dateWindowDays: 5 });
  writeFileSync(fichier, s.export());
  s.close();
  return { dossier, fichier, args };
}

/** L'appel d'essai, avec cette option. */
function avec(args: readonly string[], option: string, valeur: string, { avec: plus = [], sans = [] }: { avec?: string[]; sans?: string[] } = {}): string[] {
  const garde: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === option || sans.includes(a)) {
      if (args[i + 1] !== undefined && !args[i + 1]!.startsWith('--')) i++;
    } else garde.push(a);
  }
  return [...garde, ...plus, option, valeur];
}

/** Ce qui manque à une commande qui écrit : l'argument que le test ne connaît pas, ou la valeur qu'elle ne refuse pas en clair. */
async function manques(c: Commande, commandes: readonly Commande[] = COMMANDES): Promise<string[]> {
  const out: string[] = [];
  const aJouer = c.arguments.flatMap((a) => {
    const e = essais(c, a);
    if (e === null) out.push(`${c.nom} ${a.forme} : ce que cet argument désigne n’est pas dit au test`);
    return (e ?? []).map((x) => ({ ...x, option: a.forme.split(' ')[0]! }));
  });
  if (!aJouer.length) return out;
  const { dossier, fichier, args } = await preparer(c);
  const avant = readFileSync(fichier);
  for (const { option, valeur, nomme } of aJouer) {
    const r = await jouer([c.nom, fichier, ...avec(args, option, valeur, AUTREMENT[`${c.nom} ${option}`])], dossier, commandes);
    if (r.code !== 1 || r.sortie || !r.erreur.includes(option) || !r.erreur.includes(nomme) || !r.erreur.includes('Rien n’a été écrit.')) out.push(`${c.nom} ${option} ${valeur} : code ${r.code}, ${(r.erreur || r.sortie).slice(0, 200)}`);
  }
  if (!readFileSync(fichier).equals(avant)) out.push(`${c.nom} : le fichier a changé`);
  return out;
}

describe('#798 · une désignation inconnue', () => {
  it('[niveau 0] chaque commande qui écrit la refuse en clair, et rien ne se propose', async () => {
    const out: string[] = [];
    for (const c of COMMANDES.filter((c) => c.ecrit)) out.push(...(await manques(c)));
    expect(out).toEqual([]);
  }, 120_000);

  it('[niveau 0] témoins : la commande qui laisse passer, ou dont un argument n’est pas connu, se nomme', async () => {
    const temoin = (forme: string): Commande => ({
      nom: 'temoin',
      rend: 'rien, pour le test.',
      arguments: [{ forme, dit: 'pour le test' }],
      sorties: {},
      fait: [exampleLedger],
      ecrit: { essai: async () => [] },
      lancer: ecriture([forme.split(' ')[0]!], () => ({})),
    });
    const passe = temoin('--categorie <id>');
    expect((await manques(passe, [passe])).map((m) => m.split(' : ')[0])).toEqual([INCONNUE, supprimee('categorie'), nomVivant('categorie')].map((v) => `temoin --categorie ${v}`));
    for (const forme of ['--rayon <id>', '--rayon <id|nom>', '--rayon <json>']) expect(await manques(temoin(forme))).toEqual([`temoin ${forme} : ce que cet argument désigne n’est pas dit au test`]);
  });

  it('[niveau 2] ce qui existe se propose', async () => {
    const [categorie, tirelire] = [vivante('categorie'), vivante('tirelire')];
    const cas: Array<[string, string, string]> = [
      ['action-groupee', '--categorie', categorie],
      ['action-groupee', '--tirelire', tirelire],
      ['automatisme', '--categorie', categorie],
      ['automatisme', '--compte', vivante('compte')],
      ['saisir', '--categorie', categorie],
      ['ventiler', '--parts', JSON.stringify([{ kind: 'variable', categoryId: categorie, tirelireId: tirelire }])],
      ['panneau-flux', '--categorie', categorie],
      ['creer-patron-rapport', '--categories', categorie],
      ['panneau-tirelire', '--placement', JSON.stringify([{ kind: 'variable', accountId: vivante('compte') }])],
    ];
    for (const [nom, option, valeur] of cas) {
      const { dossier, fichier, args } = await preparer(COMMANDES.find((c) => c.nom === nom)!);
      const r = await jouer([nom, fichier, ...avec(args, option, valeur)], dossier);
      expect(r.code, `${nom} ${option} : ${r.erreur}`).toBe(0);
      expect(JSON.stringify(JSON.parse(r.sortie)['changes']), `${nom} ${option}`).toContain(/essai-\w+-vivant/.exec(valeur)![0]);
    }
  }, 60_000);
});
