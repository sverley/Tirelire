/**
 * Harnais d'audit de #1026, composé parmi les tests du codeur : le libellé que l'utilisateur donne à une opération importée, à côté de
 * celui de la banque. Chaque suite dit le point du « Fait quand » qu'elle tranche ; la reprise du format 17 et la synchronisation sont dans `reprise-format-17-1026-harnais.test.ts`.
 * Sur l'exemple de l'application (D108) ; inventés (D84), les seuls fichiers fabriqués à refuser et les saisies désignées.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { COMMANDES, executer } from '../bin/commandes.js';
import {
  exampleLedger, exportBundle, FormatRefused, importBundle, JOUR_DE_L_EXEMPLE, labelOperations, LEDGER_KEYS, LedgerStore, normalizeLabel, readOperationChoices, reportCatalogue,
  type Ledger, type Operation,
} from '../src/index.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const BANQUE = 'CARTE EPICERIE DU QUARTIER';
const NOUVEAU = 'Zinzolin des mardis';
const LE = JOUR_DE_L_EXEMPLE;

async function magasin(plus: Operation[] = []): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL });
  const l = exampleLedger();
  for (const key of LEDGER_KEYS) for (const row of l[key]) s.upsert(key, row as never);
  for (const [key, v] of Object.entries(l.settings)) if (key !== 'siteId') s.setSetting(key as never, v as never);
  for (const o of plus) s.upsert('operations', o);
  return s;
}
const EXEMPLE = (await magasin()).export();
const op = (l: Ledger, label = BANQUE) => l.operations.find((o) => o.label === label && !o.deletedAt)!;
const ID = op(exampleLedger()).id;
const SAISIE: Operation = { id: 'op-saisie', accountId: 'acc-principal', origin: 'manual', date: '2026-09-04', label: 'Marché', normalizedLabel: normalizeLabel('Marché'), amount: -1000, state: 'locked' };

/** Un dossier et son fichier ; `faire` propose puis valide. */
function atelier(octets: Uint8Array = EXEMPLE) {
  const cwd = mkdtempSync(join(tmpdir(), 'libelle-1026-'));
  const fichier = join(cwd, 'budget.sqlite');
  writeFileSync(fichier, octets);
  const jouer = async (commande: string, ...args: string[]) => {
    let [sortie, erreur] = ['', ''];
    const code = await executer([commande, 'budget.sqlite', ...args], { cwd, sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
    return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  const faire = async (commande: string, ...args: string[]) => {
    const p = await jouer(commande, ...args);
    expect(p.code, `${commande} : ${p.erreur}`).toBe(0);
    const r = await jouer(commande, ...args, '--valider', p.json()['proposal'] as string);
    expect(r.code, `${commande} : ${r.erreur}`).toBe(0);
    return r.json();
  };
  const lignes = () => {
    const db = new SQL.Database(readFileSync(fichier));
    const rendu: Record<string, Array<Record<string, unknown>>> = {};
    for (const [t] of db.exec("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")[0]!.values) {
      const r = db.exec(`SELECT * FROM "${String(t)}"`)[0];
      rendu[String(t)] = (r?.values ?? []).map((v) => Object.fromEntries(r!.columns.map((c, i) => [c, v[i]]))).sort((a, b) => (String(a['id'] ?? a['key']) < String(b['id'] ?? b['key']) ? -1 : 1));
    }
    db.close();
    return rendu;
  };
  const operation = (id = ID) => lignes()['operations']!.find((o) => o['id'] === id)!;
  return { cwd, fichier, jouer, faire, lignes, operation, octets: () => readFileSync(fichier, 'base64') };
}
const renommer = (a: ReturnType<typeof atelier>, id = ID, texte = NOUVEAU) => a.faire('libeller', '--operations', id, '--libelle', texte);

describe('[niveau 2] #1026 · 1. le format', () => {
  const forge = (sql: string, octets = EXEMPLE) => {
    const db = new SQL.Database(octets);
    db.run(`PRAGMA ignore_check_constraints = 1; ${sql}`);
    const o = db.export();
    db.close();
    return o;
  };
  it('un libellé valide s’ouvre, et se lit', async () => {
    const a = atelier(forge(`UPDATE operations SET user_label = 'Courses' WHERE id = '${ID}'`));
    expect((await a.jouer('verifier-fichier')).code).toBe(0);
    expect((await a.jouer('operation', '--operation', ID)).json()['operation']).toMatchObject({ label: 'Courses', bankLabel: BANQUE });
  });

  it.each([
    ['vide', '', ID], ['fait d’espaces', '  ', ID], ['un espace en tête', ' Courses', ID], ['un espace en fin', 'Courses ', ID], ['un retour à la ligne', 'Cou\nrses', ID],
    ['une tabulation', 'Cou\trses', ID], ['celui de la banque', BANQUE, ID], ['sur une saisie', 'Courses', SAISIE.id],
  ])('refusé en nommant la table, la ligne et la colonne : %s', async (_, texte, id) => {
    const avecSaisie = (await magasin([SAISIE])).export();
    const octets = forge(`UPDATE operations SET user_label = '${texte}' WHERE id = '${id}'`, avecSaisie);
    const e = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true }).then(() => undefined, (x: unknown) => x as FormatRefused);
    expect(e).toBeInstanceOf(FormatRefused);
    const a = atelier(octets);
    const v = await a.jouer('verifier-fichier');
    expect(v.code).toBe(1);
    for (const dit of [e!.message, v.sortie + v.erreur]) for (const nom of ['operations', id, 'user_label']) expect(dit).toContain(nom);

    // À la réception d'un paquet : la même ligne, d'une horloge plus récente, et rien ne s'écrit.
    const [de, vers] = [await relie({ sqlJs: SQL }), await relie({ sqlJs: SQL })];
    for (const [t, l] of [['accounts', exampleLedger().accounts], ['operations', [op(exampleLedger()), SAISIE]]] as const) for (const row of l) de.upsert(t, row as never);
    const paquet = JSON.parse(JSON.stringify(exportBundle(de))) as { rows: Array<{ t: string; id: string; v: Record<string, unknown> }> };
    paquet.rows.find((r) => r.t === 'operations' && r.id === id)!.v['user_label'] = texte;
    expect(() => importBundle(vers, paquet as never)).toThrow(new RegExp(`operations\\.user_label [^]*« ${id} »`));
    expect(vers.isBlank()).toBe(true);
  });
});

describe('[niveau 2] #1026 · 3. renommer, par la ligne de commande', () => {
  it('[niveau 0] propose sans écrire, puis écrit le seul libellé et l’horloge ; --retirer rend celui de la banque', async () => {
    const a = atelier();
    const avant = a.octets();
    const p = await a.jouer('libeller', '--operations', ID, '--libelle', `  ${NOUVEAU} `);
    expect(p.json()['operations']).toMatchObject([{ operationId: ID, date: '2026-09-03', amount: -18735, bankLabel: BANQUE, before: BANQUE, after: NOUVEAU, changes: true }]);
    expect(a.octets()).toBe(avant);
    const lignes = a.lignes();
    await renommer(a, ID, `  ${NOUVEAU} `);
    const apres = a.lignes();
    const o = apres['operations']!.find((x) => x['id'] === ID)!;
    expect(o).toMatchObject({ label: BANQUE, user_label: NOUVEAU });
    const attendu = lignes['operations']!.find((x) => x['id'] === ID)!;
    expect(o['hlc']).not.toBe(attendu['hlc']);
    Object.assign(attendu, { user_label: NOUVEAU, hlc: o['hlc'] });
    expect(apres).toEqual(lignes);
    const r = await a.faire('libeller', '--operations', ID, '--retirer');
    expect(r['operations']).toMatchObject([{ before: NOUVEAU, after: BANQUE, changes: true }]);
    expect(a.operation()['user_label']).toBeNull();
  });

  it('plusieurs opérations, dans l’ordre de la liste ; celle qui porte déjà ce libellé reste ; le libellé de la banque retire', async () => {
    const a = atelier();
    const pharmacies = (await a.jouer('operations', '--filtre', 'all', '--libelle', 'CARTE PHARMACIE')).json()['operations'].map((o: any) => o.operationId) as string[];
    expect(pharmacies.length).toBeGreaterThan(1);
    const tous = (await a.jouer('operations', '--filtre', 'all')).json()['operations'].map((o: any) => o.operationId) as string[];
    await renommer(a, pharmacies[0]!, 'Pharmacie');
    const r = await a.faire('libeller', '--operations', [...pharmacies, ID].reverse().join(','), '--libelle', 'Pharmacie');
    expect(r['operations'].map((o: any) => o.operationId)).toEqual(tous.filter((id) => id === ID || pharmacies.includes(id)));
    expect(r['operations'].filter((o: any) => !o.changes).map((o: any) => o.operationId)).toEqual([pharmacies[0]]);
    expect(r['message']).toMatch(/^1 des \d opérations désignées porte déjà ce libellé\.$/);
    await a.faire('libeller', '--operations', ID, '--libelle', BANQUE);
    expect(a.operation()['user_label']).toBeNull();
  });

  it('refuse en le disant, sans rien écrire', async () => {
    const a = atelier((await magasin([SAISIE])).export());
    const avant = a.octets();
    for (const [args, dit, code] of [
      [['--operations', 'inconnue', '--libelle', 'x'], /inconnue/, 1],
      [['--operations', `${ID},${SAISIE.id}`, '--libelle', 'x'], /libellé d’une saisie se modifie à l’écran Saisie manuelle : 1 des 2 opérations désignées en est une/, 1],
      [['--operations', ID], /--retirer/, 2],
      [['--operations', ID, '--libelle', 'x', '--retirer'], /--retirer/, 2],
      [['--operations', ID, '--libelle', '   '], /vide/, 1],
      [['--operations', ID, '--libelle', 'a\nb'], /retour à la ligne/, 1],
      [['--operations', ID, '--libelle', 'a\tb'], /tabulation/, 1],
      [['--operations', ID, '--retirer'], /n’a pas de libellé à retirer/, 1],
      [['--operations', ID, '--libelle', BANQUE], /déjà ce libellé/, 1],
    ] as const) {
      const r = await a.jouer('libeller', ...args);
      expect([r.code, r.erreur], args.join(' ')).toEqual([code, expect.stringMatching(dit)]);
      expect(a.octets(), args.join(' ')).toBe(avant);
    }
    await a.faire('supprimer', '--operations', ID);
    expect((await a.jouer('libeller', '--operations', ID, '--libelle', 'x')).code).toBe(1);
  });
});

describe('[niveau 2] #1026 · 4. choix-operations', () => {
  it('le choix « label » : offert sur des importées, écarté pour des saisies, et un automatisme peut le poser (#1052)', async () => {
    const l = (await magasin([SAISIE])).load();
    expect(readOperationChoices(l, [ID])).toMatchObject({ label: { offered: true, automatable: true } });
    expect(readOperationChoices(l, [ID, SAISIE.id])).toMatchObject({ label: { offered: false, automatable: true, refusal: 'manualEntry', count: 1, message: expect.stringMatching(/Saisie manuelle.*1 des 2/) } });
    expect(COMMANDES.find((c) => c.nom === 'choix-operations')!.rend).toContain('libeller');
    // Une paire en doute : la même dépense, écrite autrement par une autre source.
    const autre = { ...op(exampleLedger()), id: 'op-jumelle', date: '2026-09-04', label: 'CARTE EPICERIE QUARTIER', normalizedLabel: normalizeLabel('CARTE EPICERIE QUARTIER') };
    const a = atelier((await magasin([autre])).export());
    await renommer(a);
    const lu = await a.jouer('choix-operations', '--operations', `${ID},${autre.id}`);
    expect((lu.json()['choices'] ?? lu.json())['samePair']).toMatchObject({ offered: true });
    expect(lu.sortie).toContain(`"bankLabel": "${BANQUE}"`);
    expect(lu.sortie).toContain(NOUVEAU);
  });
});

/** Chaque lecture du catalogue, avec ce qu'il lui faut ; `operation` et ses voisines, sur toutes les opérations encore à traiter. */
async function lireTout(a: ReturnType<typeof atelier>): Promise<Record<string, string>> {
  const date = ['--date', LE];
  const nonTraitees = (await a.jouer('operations', ...date)).json()['operations'].map((o: any) => o.operationId) as string[];
  expect(nonTraitees).toContain(ID);
  const flux = exampleLedger().plannedFlows[0]!.id;
  const variantes: Record<string, string[][]> = {
    plan: [[], ['--periode', '2026-08-15'], ['--periodes', '12']],
    alertes: [[], ['--depuis', '2026-03-01', '--periodes', '7']],
    operations: [[], ['--filtre', 'all'], ['--filtre', 'all', '--libelle', 'epicerie'], ['--non-classees', 'sorties']],
    operation: nonTraitees.map((id) => ['--operation', id]),
    semblables: nonTraitees.map((id) => ['--operation', id]),
    'propositions-groupe': [[], ['--operations', ID]],
    'choix-operations': [['--operations', ID], ['--operations', nonTraitees.join(',')]],
    'attendu-non-recu': [['--flux', flux, '--occurrence', '2026-09-05']],
    bilan: [[], ['--tout', '--revenus']],
    rapport: reportCatalogue().patterns.map((t) => ['--patron', t.id]),
  };
  const lectures = COMMANDES.filter((c) => !c.ecrit && c.portee && 'dit' in c.portee);
  expect(lectures.length).toBeGreaterThan(25);
  const rendus: Record<string, string> = {};
  for (const c of lectures)
    for (const args of variantes[c.nom] ?? [[]]) {
      const plus = c.arguments.some((x) => x.forme.startsWith('--date')) ? date : [];
      const deSource = c.arguments.some((x) => x.forme.includes('<fichier.sqlite>'));
      if (!deSource) continue;
      const r = await a.jouer(c.nom, ...args, ...plus);
      rendus[[c.nom, ...args].join(' ')] = `${r.code}\n${r.sortie}\n${r.erreur}`;
    }
  return rendus;
}

describe('[niveau 2] #1026 · 5, 6 et 8. ce qui se lit, et rien d’autre qui change', () => {
  it('chaque lecture du catalogue rend ce qu’elle rendait, au libellé montré et à bankLabel près', async () => {
    const [avant, apres] = [atelier(), atelier()];
    await renommer(apres);
    const [un, deux] = [await lireTout(avant), await lireTout(apres)];
    const nommees: string[] = [];
    for (const [nom, rendu] of Object.entries(deux)) {
      if (rendu.includes(NOUVEAU)) nommees.push(nom.split(' ')[0]!);
      const banqueRestee = rendu.replace(new RegExp(`,?\\s*"bankLabel": ?"${BANQUE}"`, 'g'), '');
      expect(banqueRestee.replaceAll(NOUVEAU, BANQUE), nom).toBe(un[nom]);
      if (!nom.startsWith('choix-operations') && !/^(operation|operations)\b/.test(nom)) expect(rendu, nom).not.toContain('"bankLabel"');
      // Là où cette opération est nommée, c'est par son libellé montré.
      if (!rendu.startsWith('0\n{')) continue;
      const voir = (v: unknown): void => {
        if (!v || typeof v !== 'object') return;
        // Ce qui compare, ou dit ce qu'il compare, n'en porte jamais le nouveau (point 5).
        for (const [cle, x] of Object.entries(v)) if (/^(says|details|normalizedLabel|bankLabel|selection|counterpart)$|pattern/i.test(cle)) expect(JSON.stringify(x) ?? '', `${nom} · ${cle}`).not.toContain(NOUVEAU);
        const o = v as Record<string, unknown>;
        if ((o['operationId'] === ID || o['id'] === ID) && typeof o['label'] === 'string') expect(o['label'], nom).toBe(NOUVEAU);
        for (const [cle, x] of Object.entries(o)) {
          if (cle.endsWith('Label') && cle !== 'bankLabel' && o[`${cle.slice(0, -5)}Id`] === ID) expect(x, `${nom} · ${cle}`).toBe(NOUVEAU);
          voir(x);
        }
      };
      voir(JSON.parse(rendu.slice(2, rendu.lastIndexOf('}') + 1)));
    }
    expect([...new Set(nommees)].sort()).toEqual(expect.arrayContaining(['alertes', 'choix-operations', 'operation', 'operations']));
    expect(readFileSync(apres.fichier).equals(readFileSync(avant.fichier))).toBe(false);
  }, 120_000);

  it('la recherche lit le libellé de la banque', async () => {
    const a = atelier();
    await renommer(a);
    const trouve = async (texte: string) => (await a.jouer('operations', '--filtre', 'all', '--libelle', texte)).json()['operations'].map((o: any) => o.operationId);
    expect(await trouve('zinzolin')).toEqual([]);
    expect(await trouve('epicerie')).toEqual([ID]);
  });

  it('[niveau 0] réimporter le relevé ne change ni n’ajoute rien ; supprimée, l’opération part avec son libellé', async () => {
    const a = atelier();
    writeFileSync(join(a.cwd, 'releve.csv'), `Date;Libellé;Montant\n10/09/2026;${BANQUE};-41,20\n11/09/2026;${BANQUE};-12,00\n`);
    const importer = () => a.faire('importer', '--releve', 'releve.csv', '--compte-cible', 'acc-principal');
    await importer();
    const id = (await a.jouer('operations', '--filtre', 'all', '--du', '2026-09-10', '--au', '2026-09-10')).json()['operations'][0].operationId as string;
    await renommer(a, id);
    const avant = a.lignes()['operations'];
    // Le même relevé, une ligne neuve en plus : elle seule entre.
    writeFileSync(join(a.cwd, 'releve.csv'), `Date;Libellé;Montant\n10/09/2026;${BANQUE};-41,20\n11/09/2026;${BANQUE};-12,00\n12/09/2026;CARTE LIBRAIRIE;-9,00\n`);
    await importer();
    const apres = a.lignes()['operations']!;
    expect(apres.filter((o) => o['label'] !== 'CARTE LIBRAIRIE')).toEqual(avant);
    expect(apres.length).toBe(avant!.length + 1);
    await a.faire('supprimer', '--operations', id);
    const lue = await a.jouer('operations', '--filtre', 'all');
    expect(lue.sortie).not.toContain(NOUVEAU);
    expect(a.lignes()['operations']!.some((o) => o['id'] === id && !o['deleted_at'])).toBe(false);
  });

  /** Ce que porte un fichier, sans les identifiants et les horloges que chaque passage tire, ni le libellé de l'utilisateur. */
  const nu = (a: ReturnType<typeof atelier>) =>
    Object.fromEntries(Object.entries(a.lignes()).filter(([t]) => t !== 'meta').map(([t, ls]) => [t, ls.map(({ hlc: _h, user_label: _u, id, deleted_at: d, ...m }) => ({ id, ...m, supprimee: d !== null })).map(({ id, ...l }) => JSON.stringify(t === 'operations' ? { id, ...l } : l)).sort()]));
  const CATEGORIE = exampleLedger().categories.find((c) => c.name === 'Alimentation')!.id;
  const LIVRET = 'acc-livret';
  it.each<[string, string[][]]>([
    ['enregistrer un automatisme', [['automatisme', '--libelle', 'EPICERIE DU QUARTIER', '--categorie', CATEGORIE]]],
    ['classer par action groupée, puis déverrouiller', [['action-groupee', '--operations', ID, '--categorie', CATEGORIE], ['deverrouiller', '--operation', ID]]],
    ['ventiler, puis tout remettre à zéro', [['ventiler', '--operation', ID, '--parts', JSON.stringify([{ kind: 'fixed', amount: -10000, categoryId: CATEGORIE }, { kind: 'variable' }])], ['remettre-a-zero', '--operation', ID]]],
    ['désigner un virement', [['designer-virement', '--operation', ID, '--compte', LIVRET, '--laisser-non-affecte']]],
  ])('[niveau 0] %s : le même résultat que sans le renommage, et le libellé reste', async (_, gestes) => {
    const [sans, avec] = [atelier(), atelier()];
    await renommer(avec);
    for (const g of gestes) {
      const plus = COMMANDES.find((c) => c.nom === g[0])!.arguments.some((x) => x.forme.startsWith('--date')) ? ['--date', LE] : [];
      for (const a of [sans, avec]) await a.faire(g[0]!, ...g.slice(1), ...plus);
      expect(nu(avec), g[0]).toEqual(nu(sans));
      expect(avec.operation(), g[0]).toMatchObject({ user_label: NOUVEAU, label: BANQUE });
    }
  });

  it('[niveau 0] rapprocher d’une opération prévue, puis défaire', async () => {
    const [sans, avec] = [atelier(), atelier()];
    const loyer = exampleLedger().operations.find((o) => o.label === 'VIR LOYER DU LOCATAIRE' && o.state === 'untreated')!.id;
    await renommer(avec, loyer);
    for (const g of [['accepter-reprise', '--operation', loyer, '--flux', 'flow-loyer', '--occurrence', '2026-09-05', '--date', '2026-09-05'], ['defaire-reprise', '--operation', loyer, '--occurrence']]) {
      for (const a of [sans, avec]) await a.faire(g[0]!, ...g.slice(1));
      expect(nu(avec), g[0]).toEqual(nu(sans));
      expect(avec.operation(loyer)['user_label']).toBe(NOUVEAU);
    }
  });

  it('[niveau 0] dire deux opérations la même : chacune garde son libellé', async () => {
    const autre = { ...op(exampleLedger()), id: 'op-jumelle', date: '2026-09-04', label: 'CARTE EPICERIE QUARTIER', normalizedLabel: normalizeLabel('CARTE EPICERIE QUARTIER') };
    const octets = (await magasin([autre])).export();
    const [sans, avec] = [atelier(octets), atelier(octets)];
    await renommer(avec);
    for (const a of [sans, avec]) await a.faire('accepter-paire', '--operation', ID, '--autre', autre.id, '--garder', ID);
    expect(nu(avec)).toEqual(nu(sans));
    expect([avec.operation()['user_label'], avec.operation(autre.id)['user_label']]).toEqual([NOUVEAU, null]);
  });
});

describe('[niveau 2] #1026 · 7. l’état ne change pas', () => {
  it('non traitée, classée ou verrouillée, elle le reste ; un automatisme la classe ensuite', async () => {
    const a = atelier();
    const l = exampleLedger();
    for (const state of ['untreated', 'reconciled', 'locked'] as const) {
      const id = l.operations.find((o) => o.state === state && o.origin === 'imported')!.id;
      await renommer(a, id, `Libellé ${state}`);
      expect(a.operation(id)).toMatchObject({ state, user_label: `Libellé ${state}` });
      await a.faire('libeller', '--operations', id, '--retirer');
      expect(a.operation(id)).toMatchObject({ state, user_label: null });
    }
    await renommer(a);
    expect((await a.jouer('operations')).json()['operations'].map((o: any) => o.operationId)).toContain(ID);
    await a.faire('automatisme', '--libelle', 'EPICERIE', '--categorie', l.categories.find((c) => c.name === 'Alimentation')!.id, '--etat', 'reconcile');
    expect(a.operation()).toMatchObject({ state: 'reconciled', user_label: NOUVEAU });
  });

  it('au cœur, une demande refusée ne rend aucune écriture', async () => {
    const l = (await magasin([SAISIE])).load();
    for (const label of ['', ' ', 'a\nb', BANQUE, null]) expect(labelOperations(l, { operationIds: [ID], label })).toMatchObject({ ok: false });
    expect(labelOperations(l, { operationIds: [SAISIE.id], label: 'x' })).toMatchObject({ ok: false });
  });
});
