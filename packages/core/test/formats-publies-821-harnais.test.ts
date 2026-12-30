/**
 * Harnais d'audit de #821 (C8, D30, D91) : les formats publiés se relisent. La référence de chacun — un fichier, un paquet et un budget JSON
 * écrits par la version qui l'a publié, et ce qu'elle en rendait — s'ouvre avec les mêmes chiffres, et aucun changement de
 * format ne passe sans la sienne. Du registre : niveaux 0 et 1 ; ce que le navigateur tenait est dans
 * `apps/web/test`, du même nom. Tout est inventé (D84).
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import * as commandes from '../bin/commandes.js';
import * as formes from '../src/formes.js';
import * as coeur from '../src/index.js';
import * as schema from '../src/schema.js';
import { dansSonJeu, rejoint, relierLeFichier } from './jeu-d-essai.js';
import { nonPortes, tables } from './formats-publies/decrire.js';
import { ECARTS, type Ecart } from './formats-publies/ecarts.js';
import { differences, type Lectures } from './formats-publies/lectures.js';
import { PUBLIES, type Publies } from './formats-publies/publies.js';
import { simuler } from './formats-publies/simuler.js';
import { recevoirLePaquet } from './formats-publies/paquet.js';
import { FICHIERS, fichierDe, jsonDe, relire, surLeDisque, verifierLesReferences, type Code, type Lecteur } from './formats-publies/verifier.js';

const { FORMAT_VERSION, BUDGET_JSON_VERSION, LedgerStore } = coeur;
const ICI: Code = { coeur, schema, formes, executer: commandes.executer, recevoirLePaquet };
let sqlJs: SqlJsStatic;
beforeAll(async () => void (sqlJs = await initSqlJs()));

const octetsDe = (v: unknown) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));
/** Les références, dont quelques fichiers sont remplacés, ou retirés (`undefined`). */
const avec = (changes: Record<string, Uint8Array | undefined>): Lecteur => (nom) => (nom in changes ? changes[nom] : surLeDisque(nom));
/** La référence d'un format se fait passer pour celle d'un autre numéro. */
const sousLeNumero = (de: string, vers: string): Lecteur => (nom) => surLeDisque(nom.startsWith(`${vers}/`) ? nom.replace(vers, de) : nom);
/** Les versions qui ont publié cette référence, dans leur ordre. */
const parQui = (reference: string): string[] => {
  const [, genre, numero] = /^(\w+)-(\d+)/.exec(reference)!;
  return PUBLIES.versions.filter((v) => v[genre as 'fichier' | 'budget' | 'enveloppe'] === Number(numero)).map((v) => v.nom);
};
const ICI_REFERENCE = `fichier-${FORMAT_VERSION}`;
/** Le format suivant, que rien n'a publié, et une version qui publierait celui du code. */
const SUIVANT = FORMAT_VERSION + 1;
const avecV07: Publies = { ...PUBLIES, versions: [...PUBLIES.versions, { nom: 'v0.7', fichier: FORMAT_VERSION, budget: coeur.BUDGET_JSON_VERSION }] };
const apresV1: Publies = { ...PUBLIES, versions: [...PUBLIES.versions, { nom: 'v1', fichier: 17, budget: 11 }] };

/** Ce qu'une version de ce format ne peut pas écrire, avec sa raison ; le reste, son fichier le porte. */
const NE_S_ECRIT_PAS: Record<number, Record<string, string>> = {
  [FORMAT_VERSION]: Object.fromEntries(['oneOff = true', 'oneOff = false', 'userLabel', 'state = "none"', 'state = "unlock"'].map((x) => [`planned_flows.action.${x}`, 'la contrainte planned_flows.action le refuse (D22, D23, D26)'])),
};

describe('[niveau 1] #821 · 1. La référence porte tout son format', () => {
  it('chaque table, colonne, valeur, champ JSON et réglage du format du code est dans son fichier, des lignes supprimées et des noms inconnus compris', async () => {
    const db = new sqlJs.Database(fichierDe(sqlJs, FORMAT_VERSION));
    expect(await nonPortes(db, ICI), 'ce que le fichier de la référence ne porte pas').toEqual(Object.keys(NE_S_ECRIT_PAS[FORMAT_VERSION] ?? {}));
    for (const t of tables(db)) if (!['meta', 'settings', 'extra_rows'].includes(t)) expect(db.exec(`SELECT 1 FROM ${t} WHERE deleted_at IS NOT NULL`), t).toHaveLength(1);
    db.close();
  });

  it('un champ que le fichier ne porterait pas est nommé', async () => {
    const db = new sqlJs.Database(fichierDe(sqlJs, FORMAT_VERSION, (d) => void d.run(`UPDATE planned_flows SET kept = NULL; UPDATE needs SET kind = 'recurring' WHERE kind = 'payout'; DELETE FROM settings WHERE key = 'orderRounding'`)));
    expect(await nonPortes(db, ICI)).toEqual(expect.arrayContaining(['planned_flows.kept.parts[].tirelireId', 'needs.kind = "payout"', 'settings « orderRounding » autre que son défaut']));
    db.close();
  });
});

describe('[niveau 0] #821 · 2 à 5. Chaque référence due se relit', () => {
  it('les lectures gardées : soldes, plan, opérations, alertes, bilan, budget, et le rapport de chaque patron, ceux du projet compris', () => {
    const { lectures } = jsonDe<Lectures>(surLeDisque, 'fichier-17/lectures.json');
    const patrons = coeur.reportCatalogue().patterns.map((p) => `rapport ${p.id}`);
    expect(Object.keys(lectures)).toEqual(expect.arrayContaining(['soldes', 'plan', 'operations', 'alertes', 'bilan', 'budget', ...patrons, 'rapport r-lie', 'rapport r-perso']));
  });

  it('le fichier, le paquet et le budget JSON rendent les mêmes lignes et les mêmes chiffres, et lire n’écrit rien', async () => {
    expect(await relire(ICI, sqlJs)).toEqual([]);
  }, 60_000);

  const change = (n: number) => {
    const l = jsonDe<Lectures>(surLeDisque, `${ICI_REFERENCE}/lectures.json`);
    const compte = (l.lectures['soldes']!.rendu['accounts'] as Array<{ balance: number }>)[0]!;
    const avant = compte.balance + n;
    compte.balance = avant;
    return { lecteur: avec({ [`${ICI_REFERENCE}/lectures.json`]: octetsDe(l) }), avant, apres: avant - n };
  };

  it('un écart d’un centime rougit : la version, la lecture et l’endroit sont nommés ; inscrit avec son issue, il passe', async () => {
    const { lecteur, avant, apres } = change(1);
    const dit = await relire(ICI, sqlJs, { lecteur });
    expect(dit).toHaveLength(2); // par le fichier, et par le paquet
    expect(dit[0]).toContain(`${parQui(ICI_REFERENCE).join(', ') || 'le code du moment'} (${ICI_REFERENCE}), le fichier · soldes · accounts[0].balance : ${avant} alors, ${apres} ici.`);
    const voulu: Ecart = { reference: ICI_REFERENCE, lecture: 'soldes', ou: 'accounts[0].balance', avant, apres, issue: '#0' };
    // Inscrit, il passe ; un autre qui ne se constate pas se retire.
    expect(await relire(ICI, sqlJs, { lecteur, ecarts: [...ECARTS, voulu, { ...voulu, avant: avant + 1 }] })).toEqual([expect.stringContaining('ne se constate plus')]);
  }, 60_000);

  it('une ligne perdue, une valeur ou une horloge changée se nomment', async () => {
    const sql = new TextDecoder().decode(surLeDisque(`${ICI_REFERENCE}/projet.sql`));
    const change = `${sql}\nUPDATE report_templates SET name = 'Autre', description = 'Une autre phrase' WHERE id = 'r-perso'; DELETE FROM distinct_pairs WHERE deleted_at IS NOT NULL;`;
    // Le paquet, lui, porte encore les lignes d'avant.
    const dit = (await relire(ICI, sqlJs, { lecteur: avec({ [`${ICI_REFERENCE}/projet.sql`]: octetsDe(change) }) })).join('\n');
    for (const ou of ['name', 'description']) expect(dit).toContain(`le paquet · lignes · report_templates.r-perso.${ou}`);
  }, 60_000);

  it('une liste qui change de longueur dit son nombre, et chaque élément perdu ou changé', () => {
    expect(differences({ l: [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 3 }] }, { l: [{ id: 'b', n: 2 }, { id: 'c', n: 4 }] })).toEqual([
      { ou: 'l (nombre)', avant: 3, apres: 2 },
      { ou: 'l[0]', avant: { id: 'a', n: 1 }, apres: undefined },
      { ou: 'l[2].n', avant: 3, apres: 4 },
    ]);
    expect(differences([1, 2], [1, 3, 4]).map((d) => d.ou)).toEqual([' (nombre)', '[1]']);
  });

  it('le rang d’une ligne n’est pas un écart ; une ligne perdue, ajoutée, doublée ou changée, une suite de dates ou un ordre du format défaits en sont', () => {
    const l = [{ accountId: 'a', n: 1, parts: [{ x: 1 }, { x: 2 }] }, { accountId: 'b', n: 2, parts: [] }, { accountId: 'c', n: 3, parts: [] }];
    const [a, b, c] = l as [object, object, object];
    const ou = (avant: unknown, apres: unknown) => differences(avant, apres).map((d) => d.ou);
    expect(ou({ l }, { l: [c, { ...a, parts: [{ x: 2 }, { x: 1 }], plus: true }, b] })).toEqual([]);
    expect(ou({ l }, { l: [c, a] })).toEqual(['l (nombre)', 'l[1]']);
    expect(ou({ l }, { l: [c, a, b, { accountId: 'd', n: 4, parts: [] }] })).toEqual(['l (nombre)']);
    expect(ou({ l }, { l: [c, a, b, b] })).toEqual(['l (nombre)']);
    expect(ou({ l }, { l: [c, a, a] })).toContain('l[1].accountId'); // doublée à la place d'une autre
    expect(ou({ l }, { l: [c, { ...b, n: 5 }, a] })).toEqual(['l[1].n']);
    // Rangée par date, dans un sens ou dans l'autre, elle le reste ; à la même date, le rang est libre.
    const jours = [{ date: '2026-03-01', n: 1 }, { date: '2026-03-02', n: 2 }, { date: '2026-03-02', n: 3 }];
    const [j1, j2, j3] = jours;
    expect(ou({ jours }, { jours: [j1, j3, j2] })).toEqual([]);
    for (const dit of [[j2, j1, j3], [j3, j2, j1]]) expect(ou({ jours }, { jours: dit })).toEqual(['jours (ordre de date)']);
    expect(ou({ jours: [j3, j2, j1] }, { jours })).toEqual(['jours (ordre de date)']);
    expect(ou(['2026-03', '2026-04'], ['2026-04', '2026-03'])).toEqual([' (ordre)']);
    // L'alerte des opérations à traiter ne les range pas ; Opérations, si.
    expect(ou({ code: 'untreatedOperations', operations: jours }, { code: 'untreatedOperations', operations: [j3, j1, j2] })).toEqual([]);
    expect(ou({ operations: jours }, { operations: [j3, j1, j2] })).toEqual(['operations (ordre de date)']);
    // Ce que le format ordonne : les blocs d'un patron, les lignes d'une action, les reports, les automatismes.
    for (const cle of ['blocks', 'allocation', 'rollover', 'automations']) expect(ou({ [cle]: [{ x: 1 }, { x: 2 }] }, { [cle]: [{ x: 2 }, { x: 1 }] })).toEqual([`${cle}[0].x`, `${cle}[1].x`]);
  });
});

describe('[niveau 1] #821 · 7 et 8. Ne pas l’oublier', () => {
  const verifier = (code: Code = ICI, publies: Publies = PUBLIES, lecteur: Lecteur = surLeDisque) => verifierLesReferences(code, sqlJs, { publies, lecteur });

  it('les références dues sont là, intactes, et décrivent le format du code', async () => {
    expect(await verifier()).toEqual([]);
    // Le format que la reprise lit est celui que le registre donne à sa version.
    const { release: name, format } = coeur.FORMAT_11;
    expect(PUBLIES.versions.find((v) => v.nom === name)?.fichier).toBe(format);
  });

  it('un numéro changé sans sa référence, du fichier ou du budget JSON : le test dit laquelle, et comment l’écrire', async () => {
    const dit = await verifier(await simuler({ numeros: { FORMAT_VERSION: SUIVANT } }));
    expect(dit).toHaveLength(FICHIERS.fichier.length);
    expect(dit[0]).toMatch(new RegExp(`fichier-${SUIVANT}/projet\\.sql manque : FORMAT_VERSION .* vaut ${SUIVANT}.*ecrire-reference\\.mjs`));
    const budget13 = { ...ICI, coeur: { ...coeur, BUDGET_JSON_VERSION: 13 } } as unknown as Code;
    expect((await verifier(budget13))[0]).toMatch(/budget-13\/budget\.json manque : BUDGET_JSON_VERSION .* vaut 13/);
  });

  it('un format changé sous le même numéro : la table, la colonne, la valeur, le champ et le réglage se nomment', async () => {
    const autre = await simuler({
      changer: (s, f) => {
        const T = s.TABLES;
        (T as Record<string, unknown>)['inventes'] = { name: 'inventes', columns: [{ prop: 'id', col: 'id', type: 'text', required: true }] };
        T['accounts']!.columns.push({ prop: 'teinte', col: 'teinte', type: 'text' });
        T['accounts']!.columns.splice(T['accounts']!.columns.findIndex((c) => c.col === 'bank'), 1);
        const besoin = T['needs']!.columns.find((c) => c.col === 'kind')!;
        besoin.values = [...besoin.values!, 'invente'];
        (f.SELECTION as { champs: Record<string, unknown> }).champs['invente'] = { desc: { genre: 'valeur', test: () => true, attendu: 'tout' } };
        f.CLES_REGLAGES.push('invente' as never);
        f.REGLAGES['invente'] = { genre: 'valeur', test: () => true, attendu: 'tout' };
      },
    });
    const dit = (await verifier(autre, avecV07)).join('\n');
    for (const quoi of [`Format ${FORMAT_VERSION} du fichier : inventes est ajouté`, 'accounts.teinte est ajouté', 'accounts.bank est retiré', 'needs.kind change', 'automations.selection.invente est ajouté', 'settings « invente » est ajouté', `Format ${coeur.BUDGET_JSON_VERSION} du budget JSON : accounts.teinte est ajouté`])
      expect(dit).toContain(quoi);
    expect(dit).toContain('montez FORMAT_VERSION');
  });

  it('un octet changé, ou un fichier retiré, dans une référence publiée', async () => {
    for (const nom of Object.keys(PUBLIES.empreintes)) {
      const octets = surLeDisque(nom)!.slice();
      octets[octets.length - 1]! ^= 1;
      expect(await verifier(ICI, PUBLIES, avec({ [nom]: octets })), nom).toEqual([expect.stringContaining(`${nom} a changé`)]);
      expect(await verifier(ICI, PUBLIES, avec({ [nom]: undefined })), nom).toEqual([expect.stringMatching(new RegExp(`${nom} manque : .*publié par la ${parQui(nom).join(', la ').replaceAll('.', '\\.')},`))]);
    }
  });

  it('depuis la v0.5, toute référence publiée reste ; avant v1, elle ne part que si le code n’ouvre plus ce format, pour une raison ; à partir de v1, aucune', async () => {
    const sansLire17 = await simuler({ sansReprendre: [17] });
    const sans17: Lecteur = (nom) => (nom.startsWith('fichier-17') ? undefined : surLeDisque(nom));
    const suivantes = ['v0.7', 'v0.8'].map((nom) => ({ nom, fichier: 19, budget: 12 }));
    const v1 = { nom: 'v1', fichier: 19, budget: 12 };
    const versions = [...PUBLIES.versions, ...suivantes];
    const retrait = { reference: 'fichier-17', par: 'v0.8', issue: '#1', raison: 'inventée' };
    const du17 = async (code: Code, p: Partial<Publies>, lecteur: Lecteur = sans17) => (await verifier(code, { ...PUBLIES, ...p }, lecteur)).filter((x) => x.includes('fichier-17'));
    const manquent = Array.from({ length: 6 }, () => expect.stringMatching(/fichier-17\/.* manque/));
    // Due tant que rien ne la retire : la v0.6 dernière publiée, suivie de deux versions d'un autre format, ou de v1.
    expect(await du17(ICI, {}, surLeDisque)).toEqual([]);
    for (const v of [PUBLIES.versions, versions, [...versions, v1]]) expect(await du17(sansLire17, { versions: v })).toEqual(manquent);
    // Retirée par une version d'avant v1, publiée ou en préparation, dont le code refuse ce format : elle peut partir, et v1 ne la redemande pas.
    for (const v of [versions, versions.slice(0, -1), [...versions, v1]]) expect(await du17(sansLire17, { versions: v, retirees: [retrait] })).toEqual([]);
    expect(await relire(sansLire17, sqlJs, { publies: { ...PUBLIES, versions, retirees: [retrait] }, lecteur: sans17 })).toEqual([]);
    // Un code qui l'ouvre encore ne la retire pas.
    expect(await du17(ICI, { versions, retirees: [retrait] })).toEqual([expect.stringContaining('le code ouvre encore ce format')]);
    // Sans raison, sans issue, ou à partir de v1 : le retrait ne vaut rien, et la référence reste due.
    for (const [r, v, dit] of [
      [{ ...retrait, raison: ' ' }, versions, 'dit l’issue qui le décide et sa raison'],
      [{ ...retrait, issue: '' }, versions, 'dit l’issue qui le décide et sa raison'],
      [{ ...retrait, par: 'v1' }, versions, 'à partir de la v1, aucune'],
      [{ ...retrait, par: 'v1' }, [...versions, v1], 'à partir de la v1, aucune'],
      [{ ...retrait, par: 'v1.1' }, [...versions, v1], 'à partir de la v1, aucune'],
      [{ ...retrait, par: 'v1.1' }, [...versions, v1, { ...v1, nom: 'v1.1' }], 'à partir de la v1, aucune'],
      // v1 a publié le 17, et une version d'après le refuse : l'attribuer à une version d'avant v1 ne le retire pas.
      [retrait, [...PUBLIES.versions, ...['v0.8', 'v1'].map((nom) => ({ nom, fichier: 17, budget: 11 })), { ...v1, nom: 'v1.1' }], 'publie encore ce format'],
    ] as const) expect(await du17(sansLire17, { versions: v, retirees: [r] }), `${r.par} ${dit}`).toEqual([...manquent, expect.stringContaining(dit)]);
    // Ce qui n'est pas la référence d'un format publié ne se retire pas.
    expect(await verifier(ICI, { ...PUBLIES, retirees: [{ ...retrait, reference: 'fichier-16' }] })).toEqual([expect.stringContaining('publié depuis la v0.5')]);
  }, 60_000);

  it('la référence d’un format que rien n’a publié se réécrit ; publiée, elle demande son empreinte', async () => {
    const suivant = await simuler({ numeros: { FORMAT_VERSION: SUIVANT } });
    // La clé de meta « format_version » ne change pas la description : ce format et le suivant ont ici le même.
    const lecteur = sousLeNumero(ICI_REFERENCE, `fichier-${SUIVANT}`);
    expect(await verifier(suivant, PUBLIES, lecteur)).toEqual([]);
    expect(await verifier(suivant, PUBLIES, (nom) => (nom === `fichier-${SUIVANT}/cle.txt` ? octetsDe('autre') : lecteur(nom)))).toEqual([]);
    const publiee = await verifier(suivant, { ...PUBLIES, versions: [...PUBLIES.versions, { nom: 'v0.7', fichier: SUIVANT, budget: 11 }] }, lecteur);
    expect(publiee).toHaveLength(FICHIERS.fichier.length);
    expect(publiee[0]).toContain('n’a pas d’empreinte : la v0.7 a publié ce format');
  });
});

describe('[niveau 1] #821 · 9. Avec un code dont le format serait le suivant', () => {
  it('qui lit encore le 17 : le fichier de la v0.5 s’ouvre, avec les mêmes chiffres, et son paquet aussi', async () => {
    const suivant = await simuler({ numeros: { FORMAT_VERSION: SUIVANT, FORMAT_MIN: SUIVANT } });
    expect(await relire(suivant, sqlJs, { publies: avecV07 })).toEqual([]);
  }, 60_000);

  it('qui ne le lit plus : le fichier rougit ; le paquet, refusé en le disant, ne rougit qu’à partir de v1', async () => {
    const suivant = await simuler({ numeros: { FORMAT_VERSION: SUIVANT, FORMAT_MIN: SUIVANT, OLDEST_READ: SUIVANT }, sansReprendre: [17] });
    expect(await relire(suivant, sqlJs)).toEqual([expect.stringContaining(`${parQui('fichier-17').join(', ')} (fichier-17), le fichier ne s’ouvre pas`)]);
    expect(await relire(suivant, sqlJs, { publies: apresV1 })).toEqual([expect.stringContaining('le fichier ne s’ouvre pas'), expect.stringContaining('le paquet ne se reçoit pas')]);
  }, 60_000);

  it('un budget JSON d’une version d’avant : refusé en nommant les deux versions avant v1, dû à partir de v1', async () => {
    const versions = [{ nom: 'v0.5', fichier: FORMAT_VERSION, budget: 10 }];
    const lecteur: Lecteur = (nom) => {
      const o = sousLeNumero('budget-11', 'budget-10')(nom);
      return nom === 'budget-10/budget.json' ? octetsDe({ ...jsonDe<object>(surLeDisque, 'budget-11/budget.json'), version: 10 }) : o;
    };
    expect(await relire(ICI, sqlJs, { publies: { ...PUBLIES, versions }, lecteur })).toEqual([]);
    expect(await relire(ICI, sqlJs, { publies: { ...PUBLIES, versions: [{ ...versions[0]!, nom: 'v1' }] }, lecteur })).toEqual([expect.stringContaining('(budget-10), le budget JSON ne se lit pas')]);
  }, 60_000);
});

describe('[niveau 0] #821 · 10. Un format plus récent, que ce code ne sait pas lire', () => {
  const [plus, budgetPlus] = [FORMAT_VERSION + 1, BUDGET_JSON_VERSION + 1];
  const recent = () => fichierDe(sqlJs, FORMAT_VERSION, (db) => void db.run(`UPDATE meta SET value = '${plus}' WHERE key IN ('format_version', 'format_min')`));

  it('le fichier est refusé en disant de mettre à jour, ouvert ou déjà tenu ; aucune commande n’écrit, ni dedans, ni à côté', async () => {
    const octets = recent();
    for (const verifier of [true, false]) await expect(LedgerStore.create({ sqlJs, bytes: octets, verifier })).rejects.toMatchObject({ reason: 'recent', message: expect.stringMatching(/mettez (l’application )?à jour/i) });
    const dossier = await mkdtemp(join(tmpdir(), 'formats-821-'));
    try {
      await writeFile(join(dossier, 'recent.sqlite'), octets);
      await writeFile(join(dossier, 'budget.json'), JSON.stringify({ ...jsonDe<object>(surLeDisque, `budget-${BUDGET_JSON_VERSION}/budget.json`), version: budgetPlus }));
      await writeFile(join(dossier, 'ici.sqlite'), fichierDe(sqlJs, FORMAT_VERSION));
      await writeFile(join(dossier, 'ici.sqlite.instance.json'), JSON.stringify({ format: 'tirelire-instance', version: FORMAT_VERSION, fichier: 'autre', instance: jsonDe(surLeDisque, `fichier-${FORMAT_VERSION}/instance.json`) }));
      // Un membre du même groupe, dont la version est plus récente (#925).
      const autre = dansSonJeu(await LedgerStore.create({ sqlJs, bytes: fichierDe(sqlJs, FORMAT_VERSION) }));
      await relierLeFichier(join(dossier, 'ici.sqlite'), [autre]);
      await writeFile(join(dossier, 'paquet.json'), JSON.stringify(await coeur.sealMessage(autre, { ...coeur.exportBundle(autre), version: plus, min: plus })));
      const contenu = async () => Object.fromEntries(await Promise.all((await readdir(dossier)).sort().map(async (n) => [n, (await readFile(join(dossier, n))).toString('base64')])));
      const avant = await contenu();
      const lancer = async (...args: string[]) => {
        let dit = '';
        const code = await commandes.executer(args, { cwd: dossier, sortie: (t) => void (dit += t), erreur: (t) => void (dit += t) });
        return { code, dit };
      };
      for (const args of [['verifier-fichier'], ['soldes'], ['plan'], ['rapport'], ['regler', '--jour', '12'], ['sauvegarder'], ['faire-paquet'], ['appliquer-budget', '--budget', 'budget.json']]) {
        const { code, dit } = await lancer(args[0]!, 'recent.sqlite', ...args.slice(1));
        expect(code, args[0]).toBe(1);
        expect(dit, args[0]).toMatch(/mettez (l’application )?à jour/i);
      }
      const recu = await lancer('recevoir-paquet', 'ici.sqlite', '--paquet', 'paquet.json');
      expect(recu.code).toBe(1);
      expect(recu.dit).toMatch(/mettez (l’application )?à jour/i);
      const budget = await lancer('appliquer-budget', 'ici.sqlite', '--budget', 'budget.json');
      expect(budget.code).toBe(1);
      for (const v of [BUDGET_JSON_VERSION, budgetPlus]) expect(budget.dit).toMatch(new RegExp(`\\b${v}\\b`));
      expect(await contenu()).toEqual(avant);
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });

  it('le paquet, à la réception : une instance vierge le reste', async () => {
    const hote = dansSonJeu(await LedgerStore.create({ sqlJs, bytes: fichierDe(sqlJs, FORMAT_VERSION) }));
    const store = rejoint(hote, await LedgerStore.create({ sqlJs }));
    const recent = JSON.stringify(await coeur.sealMessage(hote, { ...coeur.exportBundle(hote), version: plus, min: plus }));
    await expect(coeur.receiveBundleFile(store, recent)).rejects.toMatchObject({ reason: 'recent', message: expect.stringMatching(/mettez (l’application )?à jour/i) });
    expect(store.isBlank()).toBe(true);
  });
});

// Version volontairement cassée du besoin : l'ouverture laisse une opération derrière elle.
describe('[niveau 0] #821 · témoin', () => {
  it.fails('témoin rouge · un format publié dont une opération ne se relit plus', async () => {
    const sql = `${new TextDecoder().decode(surLeDisque('fichier-17/projet.sql'))}\nDELETE FROM operations WHERE label = 'REMBOURSEMENT MUTUELLE';`;
    expect(await relire(ICI, sqlJs, { lecteur: avec({ 'fichier-17/projet.sql': octetsDe(sql) }) })).toEqual([]);
  }, 60_000);
});
