// @vitest-environment jsdom
/**
 * Harnais d'audit de #1024 — le panneau des opérations sélectionnées, sur l'application montée sans navigateur : points 1, 2
 * et 4 à 8, des tests du codeur retenus et complétés. Sur l'exemple (D108) ; les cas limites du point 11 sont inventés (D84). La place du panneau et ses mesures sont
 * dans `navigateur/panneau-selection-1024-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import initSqlJs from 'sql.js';
import { JOUR_DE_L_EXEMPLE, LedgerStore, emptyLedger, exampleLedger, normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { executer } from '../../../packages/core/bin/commandes.js';
import { allerA, app, cliquer, cliquerExactement, fermerLePanneau, fixerLeJour, nomDuPanneau, ouvrirLApplication, panneauDeSelection, presser, projet, rendu, saisir, t, tous, toutesLesOperations } from './ecran';

/** La ligne de commande, ici, tourne sur la machine, et non dans la page. */
vi.mock('../../../packages/core/bin/machine-page', async () => {
  const fs = await import('node:fs/promises');
  // Des octets de Node ne sont pas ceux de jsdom : ils se copient.
  const readFile = async (chemin: string, code?: BufferEncoding) => (code ? fs.readFile(chemin, code) : new Uint8Array(await fs.readFile(chemin)));
  return { ...fs, readFile, ...(await import('node:path')), DEPOT: resolve(process.cwd(), '../..') };
});

const LOYER = 'VIR LOYER DU LOCATAIRE';
const RESTO = 'CARTE RESTAURANT EN FAMILLE';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';

const ligne = (libelle: string) => tous('main [data-operation]').find((r) => t(r.querySelector('button.label strong')) === libelle)!;
const caseDe = (libelle: string) => ligne(libelle).querySelector<HTMLInputElement>('label.cocher input')!;
const frapper = (libelle: string) => presser(ligne(libelle).querySelector<HTMLElement>('button.label')!);
const cocher = (libelle: string) => presser(caseDe(libelle));
const cochees = () => tous<HTMLInputElement>('main [data-operation] label.cocher input').filter((c) => c.checked).map((c) => t(c.closest('[data-operation]')!.querySelector('button.label strong')));
const idDe = (libelle: string) => ligne(libelle).getAttribute('data-operation')!;
const panneau = () => panneauDeSelection()!;
const boutons = () => tous<HTMLButtonElement>('button', panneau()).map(t);
const bouton = (debut: string) => tous<HTMLButtonElement>('button', panneau()).find((b) => t(b).startsWith(debut))!;
const champ = (nom: string, i = 0) => tous('label.f', panneau()).filter((l) => t(l).startsWith(nom))[i]?.querySelector<HTMLSelectElement>('select, input');
const changements = () => tous('[data-change]', panneau()).map((c) => c.getAttribute('data-change')!);
const recherche = (texte: string) => saisir(tous('main label').find((x) => t(x).startsWith('Libellé contient'))!.querySelector('input')!, texte);
/** Le fichier, ligne pour ligne. */
const fichier = () => JSON.stringify(projet());

async function ouvrir(l: Ledger = exampleLedger(), jour = JOUR_DE_L_EXEMPLE): Promise<void> {
  fixerLeJour(jour);
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}

let numero = 0;
function ajouter(l: Ledger, label: string, plus: Partial<Operation> = {}): string {
  const id = `inventee-${numero++}`;
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date: '2026-08-20', label, normalizedLabel: normalizeLabel(label), amount: -2000, state: 'untreated', ...plus });
  return id;
}
/** Un projet inventé : deux catégories, un compte, ni tirelire ni flux. */
function invente(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2025-01-01' });
  l.categories.push({ id: 'courses', name: 'Courses', nature: 'expense' }, { id: 'sorties', name: 'Sorties', nature: 'expense' });
  return l;
}

afterEach(() => vi.unstubAllGlobals());

describe('[niveau 2] #1024 · points 1 et 2 — sélectionner ouvre le panneau', () => {
  it('frapper sélectionne seule, la case ajoute ou retire, « Fermer » vide ; rien ne s’écrit (point 7)', async () => {
    await ouvrir();
    const avant = fichier();
    expect(panneauDeSelection()).toBeNull();
    await frapper(RESTO);
    expect([cochees(), nomDuPanneau()]).toEqual([[RESTO], RESTO]);
    await cocher(EPICERIE);
    expect([cochees().sort(), nomDuPanneau()]).toEqual([[EPICERIE, RESTO], '2 opérations sélectionnées']);
    await frapper(EPICERIE);
    expect([cochees(), nomDuPanneau()], 'frappée parmi d’autres, elle reste seule').toEqual([[EPICERIE], EPICERIE]);
    await frapper(EPICERIE);
    expect([cochees(), panneauDeSelection()]).toEqual([[], null]);
    await cocher(LOYER);
    await cocher(RESTO);
    await cocher(LOYER);
    expect([cochees(), nomDuPanneau()], 'de deux à une').toEqual([[RESTO], RESTO]);
    await fermerLePanneau();
    expect([cochees(), panneauDeSelection()]).toEqual([[], null]);
    expect(tous('.panneau-selection')).toHaveLength(0);
    expect(fichier()).toBe(avant);
  });

  it('« Tout cocher », le nom et les opérations hors de la liste, « Décocher »', async () => {
    await ouvrir();
    await toutesLesOperations();
    const compte = Number(/\((\d+)/.exec(t(tous('main button').find((b) => t(b).startsWith('Tout cocher'))))![1]);
    await cliquer('Tout cocher');
    // Les lignes pas encore affichées sont comptées dans la liste, comme les autres.
    expect(nomDuPanneau()).toBe(`${compte} opérations sélectionnées`);
    await cliquerExactement('Décocher');
    expect(panneauDeSelection()).toBeNull();
    await cocher(RESTO);
    await cocher(EPICERIE);
    await recherche('EPICERIE');
    expect(nomDuPanneau()).toBe('2 opérations sélectionnées, dont 1 hors de la liste');
    await presser(bouton('Décocher les 1 hors de la liste'));
    expect(nomDuPanneau()).toBe(EPICERIE);
  });

  it('point 6 — la recherche garde son formulaire, qui s’efface devant une sélection et retrouve ce qu’il portait', async () => {
    await ouvrir();
    const actions = () => tous<HTMLButtonElement>('main button').find((b) => t(b).startsWith('Actions sur'));
    expect(t(actions())).toMatch(/^Actions sur la recherche \(\d+/);
    await presser(actions()!);
    const categorie = () => tous('main form.edit label.f').find((l) => t(l).startsWith('Catégorie'))!.querySelector('select')!;
    const choisie = [...categorie().options].find((o) => o.value)!.value;
    await saisir(categorie(), choisie);
    const avant = fichier();
    await cocher(RESTO);
    expect(actions()).toBeUndefined();
    expect(tous('main form.edit').every((f) => panneau().contains(f))).toBe(true);
    await fermerLePanneau();
    await presser(actions()!);
    expect(categorie().value).toBe(choisie);
    expect(fichier()).toBe(avant);
  });
});

describe('[niveau 2] #1024 · point 4 — une opération', () => {
  it('le panneau porte sa proposition, ses gestes et la section du rapprochement ; un choix fermé écrit au clic', async () => {
    await ouvrir();
    await cocher(LOYER);
    expect(tous('[data-operation] form', document)).toHaveLength(0);
    expect(boutons().some((b) => /^Rapprocher/.test(b))).toBe(true);
    await cocher(LOYER);
    await frapper(RESTO);
    const id = idDe(RESTO);
    const s = champ('Catégorie')!;
    await saisir(s, [...s.options].find((o) => o.value)!.value);
    expect(projet().operations.find((o) => o.id === id)!.state).toBe('locked');
    expect(nomDuPanneau()).toBe(RESTO);
    expect(boutons()).toEqual(expect.arrayContaining(['Déverrouiller', 'Tout remettre à zéro', 'Supprimer', 'Fermer']));
  });

  it('une ventilation protégée : la phrase de la raison à la place des choix, pour une comme pour plusieurs', async () => {
    const l = invente();
    const [a] = [ajouter(l, 'CARTE ALPHA'), ajouter(l, 'CARTE BETA')];
    l.subOperations.push({ id: 'part-a', operationId: a!, share: { kind: 'variable' }, fromNewer: { nouveau: 1 } });
    await ouvrir(l, '2026-09-06');
    await frapper('CARTE ALPHA');
    const dit = t(panneau().querySelector('.ventilation-protegee'));
    expect(dit).not.toBe('');
    expect([champ('Catégorie'), champ('Virement interne vers')]).toEqual([undefined, undefined]);
    expect(t(panneau())).not.toContain('Virement interne vers…');
    await cocher('CARTE BETA');
    expect(t(panneau().querySelector('.ventilation-protegee'))).not.toBe('');
    expect(champ('Catégorie')).toBeUndefined();
    expect(champ('Ponctuelle')).toBeDefined();
  });
});

describe('[niveau 2] #1024 · point 5 — plusieurs opérations', () => {
  it('[niveau 1] l’aperçu d’abord, le bouton ensuite : il écrit l’aperçu, ne laisse aucune sélection et dit combien ont changé', async () => {
    await ouvrir();
    const ids = [idDe(RESTO), idDe(EPICERIE)];
    await cocher(RESTO);
    await cocher(EPICERIE);
    expect([champ('Catégorie')!.value, champ('Ponctuelle')!.value, champ('État')!.value]).toEqual(['', '', 'lock']);
    const avant = fichier();
    const categorie = [...champ('Catégorie')!.options].find((o) => o.value)!;
    await saisir(champ('Catégorie')!, categorie.value);
    expect(changements().sort()).toEqual([...ids].sort());
    expect(t(panneau().querySelector('[data-change]'))).toContain(t(categorie));
    expect(fichier(), 'rien avant le bouton').toBe(avant);
    await presser(bouton('Appliquer à 2 opérations'));
    expect(panneauDeSelection()).toBeNull();
    expect(t(document.querySelector('main .card.ok'))).toBe('2 opération(s) modifiée(s).');
    for (const id of ids) {
      expect(projet().operations.find((o) => o.id === id)!.state).toBe('locked');
      expect(projet().subOperations.filter((s) => s.operationId === id && !s.deletedAt).map((s) => s.categoryId)).toEqual([categorie.value]);
    }
  });

  it('[niveau 1] les huit premières, puis toutes ; celles qui ne changent pas sont comptées ; au-delà de 20, une confirmation refusée n’écrit rien', async () => {
    const l = invente();
    for (let i = 0; i < 22; i++) ajouter(l, `CARTE NUMERO ${String.fromCharCode(65 + i)}`, i ? {} : { state: 'locked', lockedOrigin: 'user' } as Partial<Operation>);
    await ouvrir(l, '2026-09-06');
    await toutesLesOperations();
    await cliquer('Tout cocher');
    // Verrouiller seul : la vingt-deuxième l'est déjà.
    expect(changements()).toHaveLength(8);
    expect(t(panneau().querySelector('.inchangees'))).toBe('1 opération sélectionnée ne change pas.');
    await presser(bouton('Montrer les 13 autres'));
    expect(changements()).toHaveLength(21);
    const avant = fichier();
    const questions: string[] = [];
    vi.stubGlobal('confirm', (q: string) => (questions.push(q), false));
    await presser(bouton('Appliquer à 22 opérations'));
    expect(questions).toEqual(['Appliquer à 22 opérations ?']);
    expect(fichier()).toBe(avant);
    // Une partie seulement est verrouillée : « Déverrouiller » est écarté, et la raison se dit.
    expect([...champ('État')!.options].map(t)).toEqual(['Verrouiller', 'Classer automatiquement', 'Ne rien faire']);
    expect(t(panneau().querySelector('.non-verrouillees'))).not.toBe('');
    expect(t(panneau()), 'sans tirelire ni flux, ces choix sont absents').not.toMatch(/Tirelire|Rapprocher d’une opération prévue/);
  });

  it('une ventilation en parts ; ce que le cœur refuse se lit à la place de l’aperçu', async () => {
    await ouvrir();
    const ids = [idDe(RESTO), idDe(EPICERIE)];
    await cocher(RESTO);
    await cocher(EPICERIE);
    await saisir(champ('État')!, 'none');
    expect(t(panneau().querySelector('.apercu-refuse'))).not.toBe('');
    expect(bouton('Appliquer à 2').disabled).toBe(true);
    await presser(bouton('Ventiler en parts'));
    const [x, y] = [...champ('Catégorie')!.options].filter((o) => o.value).map((o) => o.value);
    await saisir(champ('Catégorie')!, x!);
    await presser(bouton('Ajouter une ligne'));
    await saisir(champ('Catégorie', 1)!, y!);
    await saisir(champ('Part', 1)!, 'percent');
    expect(bouton('Appliquer à 2').disabled, 'un pourcentage manque').toBe(true);
    await saisir(champ('%')!, '40');
    expect(changements()).toHaveLength(2);
    await presser(bouton('Appliquer à 2'));
    for (const id of ids) expect(projet().subOperations.filter((s) => s.operationId === id && !s.deletedAt).map((s) => [s.categoryId, s.share])).toEqual([[x, { kind: 'variable' }], [y, { kind: 'percent', pct: 40 }]]);
  });

  it('[niveau 1] des données changées entre l’aperçu et le bouton : rien ne s’écrit, et l’écran le dit', async () => {
    await ouvrir();
    const id = idDe(RESTO);
    await cocher(RESTO);
    await cocher(EPICERIE);
    await saisir(champ('Catégorie')!, [...champ('Catégorie')!.options].find((o) => o.value)!.value);
    // Une autre écriture atteint le dépôt sans que l'écran ait encore relu ses données.
    app.store.upsert('operations', { ...app.store.load().operations.find((o) => o.id === id)!, state: 'locked' });
    const avant = fichier();
    await presser(bouton('Appliquer à 2'));
    expect(fichier()).toBe(avant);
    expect(t(panneau().querySelector('[role="alert"]'))).not.toBe('');
  });

  it('les deux opérations d’une paire proposée : « Même opération » ou non ; à trois, plus rien', async () => {
    const l = invente();
    ajouter(l, 'CARTE ALPHA', { date: '2026-08-20' });
    ajouter(l, 'CB ALPHA', { date: '2026-08-21' });
    ajouter(l, 'CARTE GAMMA', { amount: -7777 });
    await ouvrir(l, '2026-09-06');
    await toutesLesOperations();
    await cocher('CARTE ALPHA');
    await cocher('CB ALPHA');
    expect(boutons().filter((b) => /opération/.test(b))).toEqual(expect.arrayContaining(['Deux opérations différentes']));
    expect(boutons().some((b) => b.startsWith('Même opération'))).toBe(true);
    await cocher('CARTE GAMMA');
    expect(boutons().some((b) => /^Même opération|différentes/.test(b))).toBe(false);
    await cocher('CARTE GAMMA');
    await presser(bouton('Deux opérations différentes'));
    expect(projet().distinctPairs?.filter((p) => !p.deletedAt) ?? []).toHaveLength(1);
  });

  it('[niveau 0] supprimer : le nombre dans la question ; refusée, rien ; acceptée, elles ne sont plus sélectionnées', async () => {
    await ouvrir();
    const ids = [idDe(RESTO), idDe(EPICERIE)];
    await cocher(RESTO);
    await cocher(EPICERIE);
    const avant = fichier();
    const questions: string[] = [];
    let reponse = false;
    vi.stubGlobal('confirm', (q: string) => (questions.push(q), reponse));
    await presser(bouton('Supprimer les 2 opérations'));
    expect(questions[0]).toContain('2');
    expect([fichier(), nomDuPanneau()]).toEqual([avant, '2 opérations sélectionnées']);
    reponse = true;
    await presser(bouton('Supprimer les 2 opérations'));
    expect(panneauDeSelection()).toBeNull();
    for (const id of ids) expect(projet().operations.find((o) => o.id === id)?.deletedAt ?? 'absente').not.toBe('');
    expect(projet().operations.filter((o) => ids.includes(o.id) && !o.deletedAt)).toEqual([]);
  });
});

describe('[niveau 1] #1024 · I10. point 7 — rien ne s’écrit sans le geste', () => {
  it('frapper, cocher, « Tout cocher », remplir un champ à plusieurs, choisir un flux, lire l’aperçu : le fichier est le même', async () => {
    await ouvrir();
    const avant = fichier();
    const apres = (quoi: string) => expect(fichier(), quoi).toBe(avant);
    await frapper(RESTO);
    apres('frapper');
    await cocher(EPICERIE);
    apres('cocher');
    await saisir(champ('Catégorie')!, [...champ('Catégorie')!.options].find((o) => o.value)!.value);
    await saisir(champ('Ponctuelle')!, 'yes');
    apres('les champs et l’aperçu');
    expect(changements()).toHaveLength(2);
    const flux = champ('Rapprocher d’une opération prévue')!;
    await saisir(flux, [...flux.options].find((o) => o.value)!.value);
    expect(panneau().querySelector('.apercu-reprises')).not.toBeNull();
    apres('le flux et son aperçu');
    await fermerLePanneau();
    await toutesLesOperations();
    await cliquer('Tout cocher');
    apres('« Tout cocher »');
  });
});

describe('[niveau 2] #1024 · point 5 — à l’ouverture, et les raisons', () => {
  it('« Fermer », puis d’autres opérations : aucun flux n’est choisi d’avance, et « Classer » est là', async () => {
    await ouvrir();
    await cocher(RESTO);
    await cocher(EPICERIE);
    const flux = champ('Rapprocher d’une opération prévue')!;
    await saisir(flux, [...flux.options].find((o) => o.value)!.value);
    await fermerLePanneau();
    await cocher(EPICERIE);
    await cocher(RESTO);
    expect(champ('Rapprocher d’une opération prévue')!.value).toBe('');
    expect(champ('Catégorie')).toBeDefined();
  });

  it('[niveau 3] des sens différents : la raison de la lecture se lit à la place du rapprochement', async () => {
    await ouvrir();
    await cocher(LOYER);
    await cocher(RESTO);
    expect(champ('Rapprocher d’une opération prévue')).toBeUndefined();
    expect(t(panneau().querySelector('.reprise-refus'))).toMatch(/^Rapprocher d’une opération prévue\. .+/);
  });
});

describe('[niveau 1] #1024 · I12. point 8 — la ligne de commande', () => {
  it('offre et écarte ce que rend choix-operations ; montre puis écrit ce que rend appliquer-choix, sans l’automatisme', async () => {
    await ouvrir();
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-1024-'));
    try {
      const chemin = join(dossier, 'budget.sqlite');
      writeFileSync(chemin, app.store.export());
      const jouer = async (...args: string[]) => {
        let sortie = '';
        let erreur = '';
        const code = await executer([args[0]!, 'budget.sqlite', '--date', JOUR_DE_L_EXEMPLE, ...args.slice(1)], { cwd: dossier, sortie: (x: string) => (sortie += x), erreur: (x: string) => (erreur += x) });
        expect(code, erreur).toBe(0);
        return JSON.parse(sortie) as Record<string, any>;
      };
      const ids = [idDe(RESTO), idDe(EPICERIE)];
      await cocher(RESTO);
      await cocher(EPICERIE);
      const { choices } = await jouer('choix-operations', '--operations', ids.join(','));
      expect(!!champ('Catégorie')).toBe(choices.category.offered);
      expect(!!champ('Tirelire')).toBe(choices.tirelire.offered);
      expect(boutons().includes('Ventiler en parts')).toBe(choices.allocation.offered);
      expect([...champ('État')!.options].some((o) => o.value === 'unlock')).toBe(choices.unlock.offered);
      expect(boutons().includes('Supprimer les 2 opérations')).toBe(choices.remove.offered);
      expect(boutons().some((b) => b.startsWith('Même opération'))).toBe(choices.samePair.offered);
      const flux = champ('Rapprocher d’une opération prévue');
      expect(!!flux).toBe(choices.occurrence.offered);
      if (flux) expect([...flux.options].map((o) => o.value).filter(Boolean)).toEqual(choices.occurrence.flows.map((f: { flowId: string }) => f.flowId));

      const categorie = [...champ('Catégorie')!.options].find((o) => o.value)!.value;
      await saisir(champ('Catégorie')!, categorie);
      const args = ['appliquer-choix', '--operations', ids.join(','), '--categorie', categorie, '--automatisme', 'sans'];
      const vu = await jouer(...args);
      expect(changements()).toEqual(vu.classified.map((c: { operationId: string }) => c.operationId));
      await presser(bouton('Appliquer à 2'));
      await jouer(...args, '--valider', vu.proposal);
      const store = await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: new Uint8Array(readFileSync(chemin)) });
      const etat = (l: Ledger) => ids.map((id) => [l.operations.find((o) => o.id === id)!.state, l.subOperations.filter((s) => s.operationId === id && !s.deletedAt).map(({ categoryId, tirelireId, share }) => ({ categoryId, tirelireId, share }))]);
      expect(etat(projet())).toEqual(etat(store.load()));
      store.close();
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});
