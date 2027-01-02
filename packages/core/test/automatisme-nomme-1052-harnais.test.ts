/**
 * Harnais d'audit de #1052, composé parmi les tests du codeur : un automatisme donne aussi leur libellé de l'utilisateur aux opérations
 * qu'il retient. Chaque suite dit le point du « Fait quand » qu'elle tranche ; ce que l'écran en dit est dans
 * `apps/web/test/libelle-d-un-automatisme-1052-harnais.test.ts`. Sur l'exemple (D108) ; inventés (D84), les fichiers et les budgets à refuser,
 * deux automatismes qui nomment la même opération, et un libellé donné égal à celui de la banque.
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  applyAutomations, applyPatchToLedger, applyToOperations, automationsBudget, exampleLedger, exportBundle, FormatRefused, importBundle, LEDGER_KEYS, LedgerStore,
  lireBudgetJson, moveAutomation, normalizeLabel, readAutomations, readOperationChoices, removeAutomation, runPipeline, shownLabel, validateOperationsAction, writeEcriture,
  type Automation, type AutomationAction, type Ledger, type Operation,
} from '../src/index.js';
import { relie } from './jeu-d-essai.js';
import { auFormat17 } from './format-17-essai.js';
import * as coeur from '../src/index.js';
import * as formes from '../src/formes.js';
import * as schema from '../src/schema.js';
import { openFormerDeposits } from '../src/avant-groupe.js';
import { openSigned, sealFormer } from '../src/enveloppe.js';
import { differences, lire, type Lectures } from './formats-publies/lectures.js';
import { lecteur, recevoirLePaquet } from './formats-publies/paquet.js';
import { PUBLIES } from './formats-publies/publies.js';
import { fichierDe, lignesDe as toutesLesLignes, relire, surLeDisque } from './formats-publies/verifier.js';

const SQL = await initSqlJs();
const LE = '2026-09-06';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const PHARMACIE = 'CARTE PHARMACIE';
const EXEMPLE = exampleLedger();
const ID = EXEMPLE.operations.find((o) => o.label === EPICERIE)!.id;
const PHARMACIES = EXEMPLE.operations.filter((o) => o.label === PHARMACIE && o.origin === 'imported' && o.state === 'untreated').map((o) => o.id);
const CATEGORIE = EXEMPLE.categories.find((c) => c.name === 'Courses')!.id;
const SAISIE: Operation = { id: 'op-saisie', accountId: 'acc-principal', origin: 'manual', date: '2026-09-04', label: 'Marché', normalizedLabel: normalizeLabel('Marché'), amount: -1000, state: 'reconciled' };

const regle = (id: string, rank: string, labelPattern: string, action: AutomationAction): Automation => ({ id, rank, selection: { labelPattern }, action });
const nomme = (id: string, rank: string, userLabel: string, motif = 'EPICERIE'): Automation => regle(id, rank, motif, { userLabel, state: 'none' });
/** L'exemple, avec ces automatismes en plus, et des opérations changées. */
const avec = (automations: Automation[], changes: Record<string, Partial<Operation>> = {}): Ledger => {
  const l = exampleLedger();
  return { ...l, automations: [...l.automations, ...automations], operations: l.operations.map((o) => ({ ...o, ...changes[o.id] })) };
};
const passer = (l: Ledger, previous?: Automation[]) => applyPatchToLedger(l, applyAutomations(l, previous));
const op = (l: Ledger, id = ID) => l.operations.find((o) => o.id === id)!;

async function magasin(l: Ledger = exampleLedger(), s?: LedgerStore): Promise<LedgerStore> {
  s ??= await LedgerStore.create({ sqlJs: SQL });
  for (const key of LEDGER_KEYS) for (const row of l[key]) s.upsert(key, row as never);
  for (const [key, v] of Object.entries(l.settings)) if (key !== 'siteId') s.setSetting(key as never, v as never);
  return s;
}
/** Un dossier et son fichier ; `faire` propose puis valide. */
async function atelier(l?: Ledger) {
  const cwd = mkdtempSync(join(tmpdir(), 'nomme-1052-'));
  const fichier = join(cwd, 'budget.sqlite');
  writeFileSync(fichier, (await magasin(l)).export());
  const jouer = async (commande: string, ...args: string[]) => {
    let [sortie, erreur] = ['', ''];
    const code = await executer([commande, 'budget.sqlite', ...args], { cwd, sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
    return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  const proposer = async (commande: string, ...args: string[]) => {
    const p = await jouer(commande, ...args);
    expect(p.code, `${commande} : ${p.erreur}`).toBe(0);
    return p.json();
  };
  const faire = async (commande: string, ...args: string[]) => proposer(commande, ...args, '--valider', (await proposer(commande, ...args))['proposal'] as string);
  const lire = async () => (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true })).load();
  return { cwd, fichier, jouer, proposer, faire, lire, octets: () => readFileSync(fichier, 'base64') };
}
const forge = (octets: Uint8Array, sql: string) => {
  const db = new SQL.Database(octets);
  db.run(`PRAGMA ignore_check_constraints = 1; ${sql}`);
  const o = db.export();
  db.close();
  return o;
};
const FAUX: Array<[string, unknown]> = [['vide', ''], ['pas un texte', 12], ['un espace en tête', ' Courses'], ['un espace en fin', 'Courses '], ['un retour à la ligne', 'Cou\nrses'], ['une tabulation', 'Cou\trses']];

describe('[niveau 2] #1052 · 1 et 2. le format, et la reprise', () => {
  it('un libellé valide s’ouvre, voyage en paquet et se lit', async () => {
    const [de, vers] = [await magasin(avec([nomme('auto-nomme', 'a', 'Épicerie')]), await relie({ sqlJs: SQL })), await relie({ sqlJs: SQL })];
    importBundle(vers, exportBundle(de));
    for (const s of [vers, await LedgerStore.create({ sqlJs: SQL, bytes: de.export(), verifier: true })])
      expect(readAutomations(s.load()).find((r) => r.automation.id === 'auto-nomme')!.effect).toBe('libellé « Épicerie »');
  });

  it.each([...FAUX.map(([dit, v]) => ['automations', dit, v] as const), ['planned_flows', 'sur un flux', 'Courses'] as const])('%s : refusé à l’ouverture et à la réception, %s', async (table, _dit, userLabel) => {
    const id = table === 'automations' ? 'auto-courses' : EXEMPLE.plannedFlows[0]!.id;
    const action = JSON.stringify({ categoryId: CATEGORIE, userLabel });
    const octets = forge((await magasin()).export(), `UPDATE ${table} SET action = '${action}' WHERE id = '${id}'`);
    const e = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true }).then(() => undefined, (x: Error) => x);
    expect(e).toBeInstanceOf(FormatRefused);
    for (const nom of [table, id, 'action', 'userLabel']) expect(e!.message).toContain(nom);
    const [de, vers] = [await magasin(undefined, await relie({ sqlJs: SQL })), await relie({ sqlJs: SQL })];
    const paquet = JSON.parse(JSON.stringify(exportBundle(de))) as { rows: Array<{ t: string; id: string; v: Record<string, unknown> }> };
    paquet.rows.find((r) => r.t === table && r.id === id)!.v['action'] = action;
    const recu = (() => {
      try {
        importBundle(vers, paquet as never);
      } catch (x) {
        return x as Error;
      }
    })();
    for (const nom of ['Ligne reçue refusée', table, id, 'action', 'userLabel']) expect(recu?.message).toContain(nom);
    expect(vers.isBlank()).toBe(true);
  });

  it('[niveau 0] un fichier au format 17 s’ouvre sans y gagner de libellé, et refuse d’en porter un', async () => {
    const s = await magasin(undefined, await relie({ sqlJs: SQL }));
    const au17 = auFormat17(SQL, s);
    const repris = (await LedgerStore.create({ sqlJs: SQL, bytes: au17, verifier: true })).load();
    expect(repris.automations).toEqual(s.load().automations);
    const faux = forge(au17, `UPDATE automations SET action = json_set(action, '$.userLabel', 'Courses') WHERE id = 'auto-courses'`);
    await expect(LedgerStore.create({ sqlJs: SQL, bytes: faux, verifier: true })).rejects.toThrow(/auto-courses|userLabel/);
  });
});

/** Les lignes d'un fichier, sans les colonnes du format 20 (#1098). */
const lignesDe = (...de: Parameters<typeof toutesLesLignes>) =>
  Object.fromEntries(Object.entries(toutesLesLignes(...de)).map(([t, ls]) => [t, Object.fromEntries(Object.entries(ls).map(([id, l]) => { const { suggested_tags: _t, check_number: _c, ...r } = l as Record<string, unknown>; return [id, r]; }))]));

/** Le SHA-256 de la référence du format 18, écrite par `main` : aucune version ne l'ayant publié, `publies.ts` ne peut pas la porter. */
const EMPREINTES_18: Record<string, string> = {
  'projet.sql': 'b4ae5f3d365cf52502ddb7315be1697737c9429be6941a513706f32380b7af93',
  'instance.json': '62ac04ed02d6d2c18522acdd9758182485117a4f421c0e4ef56d51c90bc445eb',
  'paquet.json': 'e5cb11d919eb6aafafd9c885e9b5ad5ed8f8f4087253966205a9ad879fa15d12',
  'cle.txt': 'd5dda2d9af774586246fae8de101181a353871214e82a0511beef92674e2af08',
  'lectures.json': 'c643df3f49e5d74bf43a7fd705176dc1b129783e1a7fdf5a9a053c280a0ab7eb',
  'format.json': '5b3db97e3ab4d242702591e558058a6f8ac1697b149ffabe524f304936fa817d',
};

describe('[niveau 0] #1052 · 2. la reprise du format 18', () => {
  const reference = fichierDe(SQL, 18);
  const texte = (nom: string) => new TextDecoder().decode(surLeDisque(`fichier-18/${nom}`));
  /** Ce qu'en rend la ligne de commande, comme la référence l'a lu. */
  const chiffres = async (octets: Uint8Array) => {
    const { luLe, lectures } = JSON.parse(texte('lectures.json')) as Lectures;
    return (await lire(octets, executer, luLe, Object.fromEntries(Object.entries(lectures).map(([nom, l]) => [nom, l.commande])))).lectures;
  };

  it('la référence ne change pas d’un octet : retouchée, elle laisserait passer une perte', () => {
    for (const [nom, attendue] of Object.entries(EMPREINTES_18)) expect(createHash('sha256').update(surLeDisque(`fichier-18/${nom}`)!).digest('hex'), nom).toBe(attendue);
  });

  it('le fichier : les lignes et les chiffres de la référence, l’identité du jeu et les libellés de l’utilisateur, aucun libellé d’automatisme', async () => {
    const publies = { ...PUBLIES, versions: [...PUBLIES.versions, { nom: 'main', fichier: 18 }] };
    const code = { coeur, schema, formes, executer, recevoirLePaquet };
    expect(await relire(code, SQL, { publies })).toEqual([]);
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: reference, verifier: true });
    expect([s.convertedFrom?.format, s.takeover, s.formatMin]).toEqual([18, undefined, schema.FORMAT_VERSION]);
    expect(lignesDe(SQL, s.export())).toEqual(lignesDe(SQL, reference));
    expect(s.load().operations.some((o) => o.userLabel)).toBe(true);
    expect(s.load().automations.some((a) => a.action.userLabel !== undefined)).toBe(false);
    expect((await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true })).convertedFrom).toBeUndefined();
    // Une ligne perdue se verrait.
    const sans = `${texte('projet.sql')}\nDELETE FROM operations WHERE label = 'REMBOURSEMENT MUTUELLE';`;
    expect(await relire(code, SQL, { publies, lecteur: (nom) => (nom === 'fichier-18/projet.sql' ? new TextEncoder().encode(sans) : surLeDisque(nom)) })).not.toEqual([]);
  }, 60_000);

  it('[niveau 2] un fichier au format 18 dont un automatisme nomme ne respecte pas son format : refusé en le nommant', async () => {
    const faux = forge(reference, `UPDATE automations SET action = json_set(action, '$.userLabel', 'Courses') WHERE id = 'a-cafe'`);
    await expect(LedgerStore.create({ sqlJs: SQL, bytes: faux, verifier: true })).rejects.toThrow(/a-cafe|userLabel/);
  });

  it('le paquet : lu entier à la reprise d’un jeu d’avant le groupe, mêmes lignes et mêmes chiffres ; dans un groupe, refusé en le disant, comme celui du 17', async () => {
    const cle = texte('cle.txt').trim();
    const jeu = String((lignesDe(SQL, reference)['meta']!['dataset_id'] as Record<string, unknown>)['value']);
    const { message } = await openSigned(cle, JSON.parse(texte('paquet.json')));
    const { appareils: _, ...etat } = JSON.parse(message) as Record<string, unknown>;
    expect(etat['version']).toBe(18);
    const vierge = lecteur(await LedgerStore.create({ sqlJs: SQL }), jeu, cle);
    const recu = (await openFormerDeposits(vierge, [{ id: 1, envelope: await sealFormer(cle, etat) }]))({ room: 'https://relais.exemple.invalid/r/essai', latest: 1, generation: 'essai' });
    expect(recu).toMatchObject({ skipped: 0, tooRecent: false });
    expect(lignesDe(SQL, vierge.export(), true)).toEqual(lignesDe(SQL, reference, true));
    expect(differences(await chiffres(reference), await chiffres(vierge.export()))).toEqual([]);

    const membre = await LedgerStore.create({ sqlJs: SQL });
    await expect(recevoirLePaquet(membre, jeu, cle, texte('paquet.json'))).rejects.toMatchObject({ reason: 'ancien', message: expect.stringMatching(/mettez à jour/) });
    expect(membre.isBlank()).toBe(true);
  }, 60_000);

  it('[niveau 1] la ligne de commande le nomme, le lit sans y écrire, et le convertit dans un autre fichier', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'reprise-18-'));
    writeFileSync(join(cwd, 'avant.sqlite'), reference);
    const jouer = async (...args: string[]) => {
      let dit = '';
      const code = await executer(args, { cwd, sortie: (t) => void (dit += t), erreur: (t) => void (dit += t) });
      return { code, dit };
    };
    const nom = 'au format 18, celui de Tirelire v0.7 en développement';
    expect(await jouer('verifier-fichier', 'avant.sqlite')).toMatchObject({ code: 0, dit: expect.stringContaining(`Il est ${nom}`) });
    expect(await jouer('regler', 'avant.sqlite', '--jour', '12')).toMatchObject({ code: 1 });
    const { proposal, converted } = JSON.parse((await jouer('remplacer-donnees', 'neuf.sqlite', '--par-fichier', 'avant.sqlite')).dit) as { proposal: string; converted: object };
    expect(converted).toMatchObject({ from: 18, message: expect.stringContaining(nom) });
    expect((await jouer('remplacer-donnees', 'neuf.sqlite', '--par-fichier', 'avant.sqlite', '--valider', proposal)).code).toBe(0);
    expect(new Uint8Array(readFileSync(join(cwd, 'avant.sqlite')))).toEqual(new Uint8Array(reference));
    expect(lignesDe(SQL, new Uint8Array(readFileSync(join(cwd, 'neuf.sqlite'))))).toEqual(lignesDe(SQL, reference));
  });
});

describe('[niveau 2] #1052 · 3. le budget JSON', () => {
  it('écrit en 12, la clé présente si l’automatisme nomme et absente sinon ; la 11 se lit de même ; la 10 et un flux qui nomme sont refusés', () => {
    const l = avec([nomme('auto-nomme', 'a', 'Épicerie')]);
    const b = automationsBudget(l) as unknown as { version: number; automations: Array<{ id: string; action: object }> };
    expect(b.version).toBe(12);
    expect(b.automations.filter((a) => 'userLabel' in a.action).map((a) => a.id)).toEqual(['auto-nomme']);
    expect(lireBudgetJson({ ...b, version: 11 })).toEqual(lireBudgetJson(b));
    expect(lireBudgetJson(b).ok).toBe(true);
    expect(lireBudgetJson({ ...b, version: 10 })).toMatchObject({ ok: false, message: expect.stringContaining('les versions 11 et 12 du budget JSON') });
    for (const [, userLabel] of FAUX)
      expect(lireBudgetJson({ ...b, automations: [{ id: 'x', selection: {}, action: { userLabel } }] })).toMatchObject({ ok: false, problemes: [{ table: 'automations', id: 'x', colonne: 'action' }] });
    expect(lireBudgetJson({ format: 'tirelire-budget', version: 12, planned_flows: [{ id: 'f', name: 'F', kind: 'income', amount: 1, account_id: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: LE }, date_window_days: 3, action: { userLabel: 'X' } }] })).toMatchObject({
      ok: false, problemes: [{ table: 'planned_flows', id: 'f', colonne: 'action' }],
    });
  });

  it('le fichier des automatismes d’un fichier qui nomme recrée l’automatisme et les libellés dans un autre, et retirer le seul libellé est une ligne modifiée', async () => {
    const source = await atelier(passer(avec([nomme('auto-nomme', 'a', 'Épicerie')])));
    const { budget } = await source.proposer('exporter-automatismes', '--date', LE);
    const cible = await atelier();
    writeFileSync(join(cible.cwd, 'auto.json'), JSON.stringify(budget));
    const vu = await cible.faire('appliquer-budget', '--budget', 'auto.json', '--date', LE);
    expect(vu['summary'].reclassifiedOperations).toMatchObject([{ operationId: ID, relabel: { bankLabel: EPICERIE, before: EPICERIE, after: 'Épicerie' } }]);
    const apres = await cible.lire();
    expect(apres.automations.find((a) => a.id === 'auto-nomme')!.action).toEqual({ userLabel: 'Épicerie', state: 'none' });
    expect(op(apres)).toMatchObject({ userLabel: 'Épicerie', state: 'untreated' });

    // Le libellé de l'automatisme change : l'opération qui portait l'ancien prend le nouveau.
    const nommeur = budget.automations.find((a: { id: string }) => a.id === 'auto-nomme');
    nommeur.action = { userLabel: 'Le quartier', state: 'none' };
    writeFileSync(join(cible.cwd, 'auto.json'), JSON.stringify(budget));
    await cible.faire('appliquer-budget', '--budget', 'auto.json', '--date', LE);
    expect(op(await cible.lire()).userLabel).toBe('Le quartier');

    nommeur.action = { state: 'none' };
    writeFileSync(join(cible.cwd, 'auto.json'), JSON.stringify(budget));
    const sans = await cible.faire('appliquer-budget', '--budget', 'auto.json', '--date', LE);
    expect(JSON.stringify(sans['summary'].difference)).toContain('"userLabel":"Le quartier"');
    expect(op(await cible.lire()).userLabel).toBeUndefined();
  });
});

describe('[niveau 2] #1052 · 4. ce qu’un passage écrit', () => {
  it('le donneur est le mieux rangé de ceux qui nomment, l’état ne change pas, et un second passage n’écrit rien', () => {
    const l = avec([regle('auto-sans', 'z', 'EPICERIE', { oneOff: false, state: 'none' }), nomme('auto-1', 'y', 'Premier'), nomme('auto-2', 'b', 'Second')]);
    const apres = passer(l);
    expect(op(apres)).toMatchObject({ userLabel: 'Premier', state: 'untreated' });
    expect(applyAutomations(l)).toMatchObject({ operations: [{ id: ID }], subOperations: [], removedSubOperations: [] });
    expect(applyAutomations(apres)).toMatchObject({ operations: [], subOperations: [] });
  });

  it('[niveau 0] un libellé donné à la main reste, après un retrait aussi ; celui d’un automatisme qui la retient suit le donneur', () => {
    const regles = [nomme('auto-1', 'y', 'Premier'), nomme('auto-2', 'b', 'Second')];
    expect(op(passer(avec(regles, { [ID]: { userLabel: 'À la main' } }))).userLabel).toBe('À la main');
    expect(op(passer(avec(regles, { [ID]: { userLabel: 'Second' } }))).userLabel).toBe('Premier');
    expect(op(passer(avec(regles, { [ID]: { userLabel: 'premier' } }))).userLabel).toBe('premier');
    const nomme2 = avec(regles, { [ID]: { userLabel: 'À la main' } });
    expect(op(passer({ ...nomme2, automations: EXEMPLE.automations }, nomme2.automations)).userLabel).toBe('À la main');
  });

  it('égal au libellé de la banque, il n’en laisse aucun ; une verrouillée, une saisie, une supprimée ne reçoivent rien', () => {
    const l = avec([nomme('auto-1', 'y', EPICERIE), nomme('auto-2', 'b', 'Second')], { [ID]: { userLabel: 'Second' } });
    expect(op(passer(l))).not.toHaveProperty('userLabel');
    for (const change of [{ state: 'locked' as const }, { deletedAt: '2026-09-05T00:00:00.000Z' }]) expect(op(passer(avec([nomme('auto-1', 'y', 'Premier')], { [ID]: change }))).userLabel).toBeUndefined();
    const saisie = avec([nomme('auto-1', 'y', 'Premier', 'Marché')]);
    expect(applyAutomations({ ...saisie, operations: [...saisie.operations, SAISIE] }).operations.find((o) => o.id === SAISIE.id)?.userLabel).toBeUndefined();
  });

  it('une opération que deux relevés portent est nommée une fois, un second passage n’écrit rien, et le retrait lui rend son libellé', () => {
    const base = avec([nomme('auto-1', 'y', 'Premier')]);
    const copie: Operation = { ...op(base), id: 'op-copie', key: 'autre-source', source: 'autre', label: `${EPICERIE} 04/09` } as Operation;
    const l = { ...base, operations: [...base.operations.map((o) => (o.id === ID ? { ...o, resumedOperationId: copie.id } : o)), copie] };
    const apres = passer(l);
    expect([op(apres).userLabel, op(apres).resumedOperationId]).toEqual(['Premier', copie.id]);
    expect(applyAutomations(apres).operations).toEqual([]);
    expect(op(passer({ ...apres, automations: EXEMPLE.automations }, apres.automations))).not.toHaveProperty('userLabel');
  });

  it('à l’import, une opération que l’automatisme ne fait que nommer n’est pas comptée classée', () => {
    let l = avec([nomme('auto-1', 'y', 'Premier')]);
    l = applyPatchToLedger(l, applyAutomations({ ...l, automations: EXEMPLE.automations }));
    const sans = runPipeline({ ...l, automations: EXEMPLE.automations }, '2026-09-01', '2026-09-30', (p) => applyPatchToLedger(l, p)).ruled;
    const suivi = { l };
    expect(runPipeline(l, '2026-09-01', '2026-09-30', (p) => (suivi.l = applyPatchToLedger(suivi.l, p))).ruled).toBe(sans);
    expect(op(suivi.l).userLabel).toBe('Premier');
  });
});

describe('[niveau 2] #1052 · 5. le retrait, et le rang', () => {
  const regles = [nomme('auto-1', 'y', 'Premier'), nomme('auto-2', 'b', 'Second')];
  it('le libellé passe au donneur qui reste, puis s’en va ; un autre libellé et une verrouillée gardent le leur ; l’aperçu est ce qui s’écrit', async () => {
    const s = await magasin(passer(avec(regles)));
    const [id1, id2] = ['auto-1', 'auto-2'];
    const un = removeAutomation(s.load(), id1);
    expect(un).toMatchObject({ ok: true, changes: [{ operationId: ID, label: 'Premier', relabel: { bankLabel: EPICERIE, before: 'Premier', after: 'Second' }, before: { state: 'untreated' }, after: { state: 'untreated' } }] });
    if (un.ok) writeEcriture(s, un.ecriture);
    expect(op(s.load()).userLabel).toBe('Second');
    const deux = removeAutomation(s.load(), id2);
    expect(deux).toMatchObject({ ok: true, changes: [{ relabel: { before: 'Second', after: EPICERIE } }] });
    if (deux.ok) writeEcriture(s, deux.ecriture);
    expect(op(s.load())).not.toHaveProperty('userLabel');
    for (const change of [{ userLabel: 'À la main' }, { userLabel: 'Premier', state: 'locked' as const }]) expect(removeAutomation(avec([regles[0]!], { [ID]: change }), id1)).toMatchObject({ ok: true, changes: [] });
  });

  it('le rang : l’opération dont le donneur change prend le libellé du nouveau, l’avant et l’après montrés', async () => {
    const a = await atelier(passer(avec(regles)));
    const r = await a.faire('rang-automatisme', '--automatisme', 'auto-2', '--rang', '1');
    expect(r).toMatchObject({ count: 1, preview: [{ operationId: ID, relabel: { bankLabel: EPICERIE, before: 'Premier', after: 'Second' } }] });
    expect(op(await a.lire()).userLabel).toBe('Second');
    expect(moveAutomation(avec(regles, { [ID]: { userLabel: 'À la main' } }), 'auto-2', 1)).toMatchObject({ changes: [] });
  });
});

describe('[niveau 2] #1052 · 6. les gestes, par la ligne de commande', () => {
  it('action-groupee --nommer : le libellé et l’état dans la même écriture, l’avant et l’après d’abord', async () => {
    const a = await atelier();
    const avant = a.octets();
    const args = ['action-groupee', '--operations', ID, '--categorie', CATEGORIE, '--nommer', '  Épicerie '] as const;
    expect(await a.proposer(...args)).toMatchObject({ preview: [{ operationId: ID, before: 'untreated', after: 'locked', relabel: { bankLabel: EPICERIE, before: EPICERIE, after: 'Épicerie' } }] });
    expect(a.octets()).toBe(avant);
    expect((await a.faire(...args))['action']).toMatchObject({ userLabel: 'Épicerie' });
    expect(op(await a.lire())).toMatchObject({ userLabel: 'Épicerie', state: 'locked' });
    // Le libellé de la banque retire le sien ; plus rien à changer se refuse.
    await a.faire('action-groupee', '--operations', ID, '--nommer', EPICERIE);
    expect(op(await a.lire())).not.toHaveProperty('userLabel');
    expect(await a.jouer('action-groupee', '--operations', ID, '--nommer', EPICERIE)).toMatchObject({ code: 1, erreur: expect.stringContaining('Cette action ne changerait rien.') });
  });

  it('les refus de libeller, dans ses mots, sans rien écrire', async () => {
    const l = exampleLedger();
    const a = await atelier({ ...l, operations: [...l.operations, SAISIE] });
    const avant = a.octets();
    for (const [ids, texte] of [[`${ID},${SAISIE.id}`, 'Courses'], [ID, ' '], [ID, 'Cou\nrses'], [ID, 'Cou\trses']] as const) {
      const attendu = (await a.jouer('libeller', '--operations', ids, '--libelle', texte)).erreur;
      expect(attendu).toContain('Rien n’a été écrit.');
      expect((await a.jouer('action-groupee', '--operations', ids, '--nommer', texte)).erreur).toBe(attendu);
      expect((await a.jouer('appliquer-choix', '--operations', ids, '--automatisme', 'avec', '--nommer', texte)).erreur).toBe(attendu);
    }
    for (const texte of [' ', 'Cou\nrses']) expect((await a.jouer('automatisme', '--libelle', 'EPICERIE', '--nommer', texte)).code).toBe(1);
    expect(a.octets()).toBe(avant);
  });

  it('appliquer-choix --automatisme avec : nommer seul se garde sans état, et ne lit rien des opérations', async () => {
    const a = await atelier();
    const un = PHARMACIES[0]!;
    const r = await a.faire('appliquer-choix', '--operations', un, '--nommer', 'Pharmacie', '--etat', 'none', '--automatisme', 'avec');
    expect(r).toMatchObject({ automation: { rule: { action: { userLabel: 'Pharmacie', state: 'none' } }, effect: 'libellé « Pharmacie »' }, classified: [{ operationId: un, relabel: { bankLabel: PHARMACIE, after: 'Pharmacie' } }] });
    expect(r['automation'].rule.action).toEqual({ userLabel: 'Pharmacie', state: 'none' });
    expect((r['others'] as Array<{ operationId: string; relabel: object }>).map((o) => o.operationId)).toContain(PHARMACIES[1]);
    const l = await a.lire();
    for (const id of PHARMACIES) expect(op(l, id)).toMatchObject({ userLabel: 'Pharmacie', state: 'untreated' });

    // Avec une catégorie et sans --nommer : le libellé que les opérations portent n'est pas gardé.
    const s = await a.faire('appliquer-choix', '--operations', un, '--categorie', CATEGORIE, '--automatisme', 'avec');
    expect(s['automation'].rule.action).toEqual({ categoryId: CATEGORIE, categoryName: 'Courses', state: 'reconcile' });
    expect(await a.jouer('appliquer-choix', '--operations', un, '--automatisme', 'avec')).toMatchObject({ code: 1, erreur: expect.stringContaining('ne se garde pas en automatisme') });
  });

  it('[niveau 0] écrit exactement ce qui a été montré, ou rien si les données ont changé', async () => {
    const s = await magasin();
    const demande = { operationIds: [ID], action: { userLabel: 'Épicerie' }, withAutomation: false };
    const vu = applyToOperations(s.load(), demande);
    if (!vu.ok) throw new Error(vu.message);
    s.upsert('operations', { ...op(s.load()), userLabel: 'Entre-temps' });
    expect(validateOperationsAction(s, demande, vu)).toMatchObject({ ok: false, message: expect.stringContaining('Les données ont changé') });
    expect(op(s.load()).userLabel).toBe('Entre-temps');
  });

  it('automatisme --nommer compte et montre celles dont seul le libellé change ; libeller --retirer nomme celui qui le redonnera', async () => {
    const a = await atelier();
    const r = await a.faire('automatisme', '--libelle', 'EPICERIE', '--nommer', 'Épicerie', '--etat', 'none', '--nom', 'Mon épicerie');
    expect(r).toMatchObject({ touched: 1, automation: { action: { userLabel: 'Épicerie', state: 'none' } }, preview: [{ operationId: ID, before: 'untreated', after: 'untreated', relabel: { bankLabel: EPICERIE, before: EPICERIE, after: 'Épicerie' } }] });
    const vu = await a.faire('libeller', '--operations', ID, '--retirer');
    expect(vu['message']).toContain('« Mon épicerie » redonnera son libellé, « Épicerie »');
    expect(op(await a.lire())).not.toHaveProperty('userLabel');
    expect((await a.proposer('libeller', '--operations', ID, '--libelle', 'Autre'))['message']).toBe('');
    expect(readOperationChoices(EXEMPLE, [ID])).toMatchObject({ label: { automatable: true, offered: true } });
  });
});

describe('[niveau 2] #1052 · 7. ce qui se lit', () => {
  it('l’automatisme dit son libellé, et compte l’opération qui le porte, non celle que l’utilisateur a nommée', () => {
    const lire = (l: Ledger) => readAutomations(l).find((r) => r.automation.id === 'auto-nomme')!;
    const regles = [nomme('auto-nomme', 'a', 'Pharmacie', 'PHARMACIE')];
    const l = passer(avec(regles, { [PHARMACIES[0]!]: { userLabel: 'À la main' } }));
    expect(lire(l)).toMatchObject({ effect: 'libellé « Pharmacie »', overridden: 0 });
    const siennes = lire(l).classified.map((o) => o.operationId);
    expect(siennes).toContain(PHARMACIES[1]);
    expect(siennes).not.toContain(PHARMACIES[0]);
    expect(lire(avec([regle('auto-nomme', 'a', 'X', { categoryId: CATEGORIE, userLabel: 'Pharmacie', state: 'reconcile' })])).effect).toMatch(/^catégorie « Courses ».* · libellé « Pharmacie » · Classer$/);
  });
});

describe('[niveau 1] #1052 · 8. la synchronisation', () => {
  it('deux instances ont les mêmes libellés après un passage, et celui donné à la main sur l’une reste sur l’autre', async () => {
    const [ici, la] = [await relie({ sqlJs: SQL }), await relie({ sqlJs: SQL })];
    await magasin(avec([nomme('auto-nomme', 'a', 'Pharmacie', 'PHARMACIE')]), ici);
    const echanger = (de: LedgerStore, vers: LedgerStore) => importBundle(vers, exportBundle(de));
    echanger(ici, la);
    for (const s of [ici, la]) writeEcriture(s, applyAutomations(s.load()));
    const libelles = (s: LedgerStore) => s.load().operations.map((o) => [o.id, shownLabel(o)]).sort();
    expect(libelles(ici)).toEqual(libelles(la));
    ici.upsert('operations', { ...op(ici.load(), PHARMACIES[0]), userLabel: 'À la main' });
    echanger(ici, la);
    writeEcriture(la, applyAutomations(la.load()));
    expect(op(la.load(), PHARMACIES[0]).userLabel).toBe('À la main');
    echanger(la, ici);
    expect(libelles(ici)).toEqual(libelles(la));
  });
});
