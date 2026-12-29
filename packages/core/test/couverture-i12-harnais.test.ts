/**
 * Harnais d'audit de #530, Harnais d'audit de #564 : I12, chaque fonction que le cœur exporte est faite
 * par une commande de la table, ou déclarée interne avec sa raison, à un seul endroit (`INTERNES`) ; une fonction qu'un fichier
 * de l'interface appelle n'est déclarée interne que pour afficher ou saisir, ou pour la dette ou
 * l'exception d'I12 (#530, points 7 et 8 du « Fait quand ») ; l'exception est réservée aux quatre fonctions de la
 * synchronisation directe (#564, point 3), à celles qui protègent et ouvrent ce que l'appareil garde (#909), à celle
 * qui ferme un fichier enregistré (#940), et à celles qui font entrer par une passkey (#927).
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. Le registre cite ce fichier en
 * entier : tout y est de niveau 1, témoins compris (I12 ne serait plus tenu). Les lectures et les gestes
 * du Bilan par la ligne de commande (points 1 à 5) sont dans `bilan-cli-530-harnais.test.ts`.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import { COMMANDES, INTERNES, type Commande, type Interne } from '../bin/commandes.js';
import * as copilote from '../bin/copilote.js';

const RACINE = resolve(import.meta.dirname, '../../..');
const RAISONS_DE_L_INTERFACE = new Set(['afficher', 'saisir', 'dette', 'exception']);
/** Les seules fonctions que l'exception d'I12 admet : la synchronisation directe (#564, point 3), la protection de l'appareil (D107, #909), enregistrer un fichier chiffré (D107, #940), entrer par une passkey (#927), et lire la banque à l'ouverture (D109, #1011). */
const SYNCHRONISATION_DIRECTE = ['createEntryAnswer', 'enterDirect', 'memoryTransportPair', 'readEntryAnswer', 'runSync', 'welcomeDirect'];
const PROTECTION_DE_L_APPAREIL = [
  'ProfileRefused', 'closeProfileKey', 'fileKeyFromSecret', 'newProfileKey', 'newRescueCode', 'openProfileData', 'openProfileDataSync', 'openProfileKey', 'profileOpeners', 'sealProfileData', 'sealProfileDataSync',
];
const FICHIER_CHIFFRE = ['datasetFileKeys', 'sealFile'];
const ENTREE_PAR_PASSKEY = ['addPasskey', 'enterByPasskey', 'findByPasskey', 'keyringStatus', 'updateKeyring'];
const BANQUE_A_L_OUVERTURE = [
  'acceptBankOpening', 'bankOpeningPlan', 'bankOpeningView', 'dismissBankArrivals', 'importBankOpening', 'noteBankImported', 'noteBankOpeningFailure', 'noteBankReading', 'noteBankReadingStart', 'stopBankOpening',
];
const FONCTIONS_DE_L_EXCEPTION = [...SYNCHRONISATION_DIRECTE, ...PROTECTION_DE_L_APPAREIL, ...FICHIER_CHIFFRE, ...ENTREE_PAR_PASSKEY, ...BANQUE_A_L_OUVERTURE];

/**
 * Les noms que les fichiers de l'interface importent ou réexportent de `@tirelire/core`, types exclus ;
 * sous `''`, les fichiers qui nomment le cœur sous une autre forme (import d'espace de noms, dynamique,
 * chemin sous le paquet), que cette lecture ne sait pas lire : la couverture les dit, au lieu de les taire.
 * Un seul chemin sous le paquet se lit : `@tirelire/core/copilote`, par lequel l'interface joue la table des
 * commandes elle-même (#615). Un nom qu'il n'exporte pas, ou le même chemin sous une autre forme, est dit aussi.
 */
function appeleesParLInterface(): Map<string, string[]> {
  const fichiers = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'apps/web/src'], { cwd: RACINE, encoding: 'utf8' })
    .stdout.split('\n')
    .filter((f) => /\.(ts|svelte)$/.test(f));
  const appelees = new Map<string, string[]>();
  const ajouter = (nom: string, f: string) => appelees.set(nom, [...(appelees.get(nom) ?? []), f]);
  for (const f of fichiers) {
    const texte = readFileSync(join(RACINE, f), 'utf8');
    const lus = [...texte.matchAll(/(?:import|export)\s+(type\s+)?\{([^}]*)\}\s*from\s*['"]@tirelire\/core['"]/g)];
    const deLaTable = [...texte.matchAll(/(?:import|export)\s+(type\s+)?\{([^}]*)\}\s*from\s*['"]@tirelire\/core\/copilote['"]/g)];
    const nomsDeLaTable = deLaTable.flatMap((m) => (m[1] ? [] : m[2]!.split(','))).map((n) => n.trim().replace(/\s+as\s+\w+$/, '')).filter((n) => n && !n.startsWith('type '));
    if (nomsDeLaTable.some((n) => !(n in copilote))) ajouter('', f);
    else if (lus.length + deLaTable.length !== (texte.match(/['"`]@tirelire\/core/g) ?? []).length) ajouter('', f);
    for (const m of lus) {
      if (m[1]) continue;
      for (const n of m[2]!.split(',')) {
        const nom = n.trim().replace(/\s+as\s+\w+$/, '');
        if (nom && !nom.startsWith('type ')) ajouter(nom, f);
      }
    }
  }
  return appelees;
}

/** Ce qui manque à la couverture : chaque fonction exportée, faite ou déclarée, jamais les deux ; l'interface. */
function manques(exportees: Record<string, unknown>, table: readonly Commande[], internes: readonly Interne[], interface_: Map<string, string[]>): string[] {
  const fonctions = new Map(Object.entries(exportees).filter(([, v]) => typeof v === 'function') as Array<[string, unknown]>);
  const nomDe = new Map([...fonctions].map(([n, v]) => [v, n]));
  const faites = new Set<unknown>(table.flatMap((c) => c.fait));
  const declarees = new Map<unknown, Interne[]>();
  const out: string[] = [];
  for (const d of internes) {
    if (!d.dit.trim()) out.push(`une déclaration « ${d.raison} » sans raison dite`);
    if (d.raison !== 'autre' && !RAISONS_DE_L_INTERFACE.has(d.raison)) out.push(`raison inconnue : ${d.raison}`);
    for (const f of d.fonctions) {
      declarees.set(f, [...(declarees.get(f) ?? []), d]);
      if (!nomDe.has(f)) out.push(`${(f as { name?: string }).name} : déclarée sans que le cœur l’exporte`);
      else if (d.raison === 'exception' && !FONCTIONS_DE_L_EXCEPTION.includes(nomDe.get(f)!)) out.push(`${nomDe.get(f)} : déclarée pour l’exception d’I12, réservée à la synchronisation directe, à la protection de l’appareil, aux fichiers chiffrés, à l’entrée par une passkey et à la lecture de la banque à l’ouverture`);
    }
  }
  for (const [n, f] of fonctions) {
    const d = declarees.get(f) ?? [];
    if (!faites.has(f) && d.length === 0) out.push(`${n} : ni faite par une commande, ni déclarée interne`);
    if (faites.has(f) && d.length) out.push(`${n} : faite par une commande et déclarée interne`);
    if (d.length > 1) out.push(`${n} : déclarée plusieurs fois`);
  }
  for (const [n, fichiers] of interface_) {
    if (n === '') out.push(`${fichiers.join(', ')} : le cœur nommé sous une forme que la couverture ne lit pas`);
    const f = fonctions.get(n);
    if (f === undefined || faites.has(f)) continue;
    const d = declarees.get(f) ?? [];
    if (d.some((x) => !RAISONS_DE_L_INTERFACE.has(x.raison))) out.push(`${n} : appelée par ${fichiers.join(', ')}, déclarée interne pour une raison autre qu’afficher, saisir, la dette ou l’exception d’I12`);
  }
  return out;
}

describe('[niveau 1] #530 · I12 : chaque fonction du cœur, faite par une commande ou déclarée interne', () => {
  const interface_ = appeleesParLInterface();

  it('le cœur, la table et l’interface tels qu’ils sont : rien ne manque', () => {
    expect(interface_.size).toBeGreaterThan(50);
    expect(manques(coeur, COMMANDES, INTERNES, interface_)).toEqual([]);
  });

  it.fails('témoin rouge · une fonction exportée sans décision', () => {
    expect(manques({ ...coeur, fonctionTemoin: () => 0 }, COMMANDES, INTERNES, interface_)).toEqual([]);
  });

  it('8. une fonction exportée sans décision ; à la fois faite et déclarée ; déclarée sans être exportée, ou deux fois ; une déclaration sans raison dite : chacune nommée', () => {
    expect(manques({ ...coeur, fonctionTemoin: () => 0 }, COMMANDES, INTERNES, interface_)).toEqual(['fonctionTemoin : ni faite par une commande, ni déclarée interne']);
    expect(manques(coeur, COMMANDES, [...INTERNES, { raison: 'autre', dit: 'témoin', fonctions: [coeur.readAlerts] }], interface_)).toEqual(['readAlerts : faite par une commande et déclarée interne']);
    function horsDuCoeur() {}
    expect(manques(coeur, COMMANDES, [...INTERNES, { raison: 'autre', dit: 'témoin', fonctions: [horsDuCoeur] }], interface_)).toEqual(['horsDuCoeur : déclarée sans que le cœur l’exporte']);
    expect(manques(coeur, COMMANDES, [...INTERNES, { raison: 'autre', dit: 'témoin', fonctions: [coeur.addDays] }], interface_)).toEqual(['addDays : déclarée plusieurs fois']);
    expect(manques(coeur, COMMANDES, [...INTERNES.slice(0, -1), { ...INTERNES.at(-1)!, dit: ' ' }], interface_)).toEqual(['une déclaration « autre » sans raison dite']);
  });

  it('7. une fonction que l’interface appelle, déclarée pour une autre raison qu’afficher, saisir, la dette ou l’exception, est nommée ; une commande qui ne la fait plus, aussi', () => {
    const interne = INTERNES.map((d) => (d.fonctions.includes(coeur.enterDirect) ? { ...d, fonctions: d.fonctions.filter((f) => f !== coeur.enterDirect) } : d));
    expect(manques(coeur, COMMANDES, [...interne, { raison: 'autre', dit: 'témoin', fonctions: [coeur.enterDirect] }], interface_)).toEqual([
      'enterDirect : appelée par apps/web/src/views/Sync.svelte, déclarée interne pour une raison autre qu’afficher, saisir, la dette ou l’exception d’I12',
    ]);
    const sansBilan = COMMANDES.filter((c) => c.nom !== 'adopter-suggestion');
    expect(manques(coeur, sansBilan, INTERNES, interface_)).toEqual(['adoptSuggestion : ni faite par une commande, ni déclarée interne']);
  });

  it('#564 · 3, #909, #940, #927, #1011. l’exception d’I12 : les fonctions de la synchronisation directe, celles de la protection de l’appareil, celle qui ferme un fichier enregistré, celles de l’entrée par une passkey et celles de la lecture de la banque à l’ouverture la portent, sans rester en dette ; une autre, appelée ou non par l’interface, est nommée', () => {
    const exceptions = INTERNES.filter((d) => d.raison === 'exception');
    const nomDe = new Map(Object.entries(coeur).map(([n, f]) => [f as unknown, n]));
    expect(exceptions.map((d) => [d.dit, d.fonctions.map((f) => nomDe.get(f)).sort()])).toEqual([
      [expect.stringMatching(/synchronisation directe.*I12/), SYNCHRONISATION_DIRECTE],
      [expect.stringMatching(/protéger et ouvrir ce que l’appareil garde.*I12 : la ligne de commande ne l’ouvre pas/), PROTECTION_DE_L_APPAREIL],
      [expect.stringMatching(/enregistrer un fichier chiffré.*I12 : la ligne de commande enregistre en clair/), FICHIER_CHIFFRE],
      [expect.stringMatching(/entrer dans un groupe par une passkey.*I12 : aucune commande ne demande ni n’accepte une passkey/), ENTREE_PAR_PASSKEY],
      [expect.stringMatching(/lecture de la banque à l’ouverture.*I12 : la ligne de commande ne lit rien d’elle-même/), BANQUE_A_L_OUVERTURE],
    ]);
    for (const cinquieme of [coeur.enterGroup, coeur.addDays]) {
      const table = COMMANDES.map((c) => ({ ...c, fait: c.fait.filter((f) => f !== cinquieme) }));
      const internes = INTERNES.map((d) => ({ ...d, fonctions: d.fonctions.filter((f) => f !== cinquieme) }));
      expect(manques(coeur, table, [...internes, { raison: 'exception', dit: 'témoin', fonctions: [cinquieme] }], interface_)).toEqual([
        `${cinquieme.name} : déclarée pour l’exception d’I12, réservée à la synchronisation directe, à la protection de l’appareil, aux fichiers chiffrés, à l’entrée par une passkey et à la lecture de la banque à l’ouverture`,
      ]);
    }
  });

  it('7. l’interface lue : un appel du cœur sur plusieurs lignes, renommé, ou réexporté, compte ; un import de types seuls, non', () => {
    const lus = appeleesParLInterface();
    expect(lus.get('adoptSuggestion')).toEqual(['apps/web/src/views/Review.svelte']);
    expect(lus.get('enterDirect')).toContain('apps/web/src/views/Sync.svelte');
    expect([...lus.keys()].some((n) => n.startsWith('type ') || /\s/.test(n))).toBe(false);
    const autreForme = new Map([...interface_, ['', ['apps/web/src/lib/temoin.ts']]]);
    expect(manques(coeur, COMMANDES, INTERNES, autreForme)).toEqual(['apps/web/src/lib/temoin.ts : le cœur nommé sous une forme que la couverture ne lit pas']);
  }, 60_000);
});
