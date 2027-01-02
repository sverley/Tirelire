// @vitest-environment jsdom
/**
 * Harnais d'audit de #1025 : ouvrir un groupe d'opérations semblables, c'est sélectionner ses non traitées. Tests du codeur,
 * repris et complétés par l'auditeur. Sur l'exemple et son groupe « CARTE PHARMACIE » ; des données inventées pour ce qu'il
 * ne montre pas (point 11, D108). La mise en page (point 9) est dans `navigateur/groupe-panneau-1025-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import initSqlJs from 'sql.js';
import { JOUR_DE_L_EXEMPLE, LEDGER_KEYS, LedgerStore, emptyLedger, exampleLedger, normalizeLabel, readSimilarGroups, type Ledger, type Operation } from '@tirelire/core';
import { executer } from '../../../packages/core/bin/commandes.js';
import { money } from '../src/lib/format';
import { allerA, app, cliquer, fermerLePanneau, fixerLeJour, nomDuPanneau, ouvrirLApplication, panneauDeSelection, presser, projet, rendu, saisir, t, tous, toutesLesOperations } from './ecran';

vi.mock('../../../packages/core/bin/machine-page', async () => {
  const fs = await import('node:fs/promises');
  const readFile = async (chemin: string, code?: BufferEncoding) => (code ? fs.readFile(chemin, code) : new Uint8Array(await fs.readFile(chemin)));
  return { ...fs, readFile, ...(await import('node:path')), DEPOT: resolve(process.cwd(), '../..') };
});

const PHARMACIE = 'CARTE PHARMACIE';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const PROPOSEE = 'Proposée : « Santé », d’après une opération semblable que vous avez classée.';
const CASE = 'Classer de même les prochaines opérations semblables';

async function ouvrir(l: Ledger = exampleLedger(), jour = JOUR_DE_L_EXEMPLE): Promise<void> {
  fixerLeJour(jour);
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}
const groupe = (i = 0) => tous<HTMLButtonElement>('main .ligne-groupe')[i]!;
const lignes = (libelle: string) => tous('main [data-operation]').filter((r) => t(r.querySelector('button.label strong')) === libelle);
const frapper = (r: HTMLElement) => presser(r.querySelector<HTMLElement>('button.label')!);
const caseDe = (r: HTMLElement) => r.querySelector<HTMLInputElement>('label.cocher input')!;
const cocher = (r: HTMLElement) => presser(caseDe(r));
const ids = (rs: HTMLElement[]) => rs.map((r) => r.dataset['operation']!);
const sousLeGroupe = () => tous('main [data-operation].du-groupe');
const panneau = () => panneauDeSelection()!;
const champ = (nom: string) => tous('label.f', panneau()).find((l) => t(l).startsWith(nom))!.querySelector<HTMLSelectElement>('select')!;
const categorie = () => champ('Catégorie');
const proposee = () => panneau().querySelector('form.plusieurs [data-categorie-proposee]');
const appliquer = () => tous<HTMLButtonElement>('button', panneau()).find((b) => t(b).startsWith('Appliquer à'))!;
const laCase = () => tous('label.check', panneau()).find((l) => t(l) === CASE)?.querySelector('input');
const changements = () => tous('.apercu-classement > [data-change]', panneau()).map((x) => x.dataset['change']!);
const lireLeGroupe = (i = 0) => readSimilarGroups(projet()).filter((e) => e.kind === 'group')[i] as Extract<ReturnType<typeof readSimilarGroups>[number], { kind: 'group' }>;
const lesIds = (i = 0) => lireLeGroupe(i).operations.map((o) => o.operationId);
/** Tout le fichier, ligne pour ligne. */
const fichier = () => JSON.stringify(LEDGER_KEYS.map((k) => projet()[k]));

let numero = 0;
function ajouter(l: Ledger, label: string, plus: Partial<Operation> = {}): string {
  const id = `inventee-${String(numero++).padStart(3, '0')}`;
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date: '2026-08-20', label, normalizedLabel: normalizeLabel(label), amount: -2000 - numero, state: 'untreated', ...plus });
  return id;
}
/** L'exemple, avec une troisième pharmacie non traitée : en retirer une en laisse deux. */
function troisPharmacies(): Ledger {
  const l = exampleLedger();
  ajouter(l, PHARMACIE, { date: '2026-09-02' });
  return l;
}
/** Un projet inventé : deux catégories, un compte, ni tirelire ni flux. */
function invente(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2025-01-01' });
  l.categories.push({ id: 'livres', name: 'Livres', nature: 'expense' }, { id: 'sorties', name: 'Sorties', nature: 'expense' });
  return l;
}

afterEach(() => vi.unstubAllGlobals());

describe('[niveau 2] #1025 · 1 et 2. ouvrir un groupe, c’est sélectionner', () => {
  it('sa ligne frappée montre ses opérations cochées et le panneau de plusieurs ; frappée de nouveau, tout se referme', async () => {
    await ouvrir();
    const dite = t(groupe());
    expect([dite.includes('2 opérations semblables'), t(groupe().querySelector('.num'))]).toEqual([true, t({ textContent: money(lireLeGroupe().total) } as Element)]);
    expect([groupe().getAttribute('aria-expanded'), lignes(PHARMACIE).length]).toEqual(['false', 0]);
    await presser(groupe());
    expect(nomDuPanneau()).toBe('2 opérations sélectionnées');
    expect(ids(lignes(PHARMACIE))).toEqual(lesIds());
    expect(lignes(PHARMACIE).map((r) => caseDe(r).checked)).toEqual([true, true]);
    expect([groupe().nextElementSibling, groupe().nextElementSibling!.nextElementSibling]).toEqual(lignes(PHARMACIE));
    expect([t(groupe()), groupe().getAttribute('aria-expanded')]).toEqual([dite, 'true']);
    expect(groupe().querySelector('input, .btn')).toBeNull();
    expect(tous('main form.edit')).toHaveLength(1);
    await presser(groupe());
    expect([panneauDeSelection(), lignes(PHARMACIE).length, groupe().getAttribute('aria-expanded')]).toEqual([null, 0, 'false']);
  });

  it('il se referme par « Fermer », « Décocher », une autre ligne, la dernière case ; ouvert, une ligne d’ailleurs cochée le laisse ouvert', async () => {
    await ouvrir();
    const ferme = () => expect([groupe().getAttribute('aria-expanded'), lignes(PHARMACIE).length]).toEqual(['false', 0]);
    await presser(groupe());
    await fermerLePanneau();
    ferme();
    expect(document.activeElement).toBe(groupe());
    await presser(groupe());
    await cliquer('Décocher');
    ferme();
    await presser(groupe());
    await frapper(lignes(EPICERIE)[0]!);
    ferme();
    expect(nomDuPanneau()).toBe(EPICERIE);
    await presser(groupe());
    await cocher(lignes(EPICERIE)[0]!);
    expect([nomDuPanneau(), lignes(PHARMACIE).length]).toEqual(['3 opérations sélectionnées', 2]);
    await cocher(lignes(PHARMACIE)[0]!);
    await cocher(lignes(PHARMACIE)[1]!);
    ferme();
    expect(document.activeElement).toBe(groupe());
    // L'affichage changé, puis rendu : il ne se rouvre pas de lui-même.
    await presser(groupe());
    await toutesLesOperations();
    await saisir(tous<HTMLSelectElement>('main .affichage select')[0]!, 'untreated');
    ferme();
  });

  it('« Tout cocher » n’ouvre aucun groupe', async () => {
    await ouvrir();
    await cliquer('Tout cocher');
    expect([nomDuPanneau(), lignes(PHARMACIE).length, groupe().getAttribute('aria-expanded')]).toEqual(['5 opérations sélectionnées', 0, 'false']);
  });

  it('un seul groupe ouvert à la fois, et le second ne reprend rien du premier', async () => {
    const l = exampleLedger();
    ajouter(l, 'CARTE LIBRAIRIE INVENTEE');
    ajouter(l, 'CARTE LIBRAIRIE INVENTEE', { date: '2026-08-25' });
    await ouvrir(l);
    const [un, deux] = [0, 1].map((i) => t(groupe(i).querySelector('strong')));
    await presser(groupe(tous('main .ligne-groupe').findIndex((g) => t(g).includes('PHARMACIE'))));
    await saisir(categorie(), [...categorie().options].find((o) => t(o) === 'Courses')!.value);
    await saisir(champ('Ponctuelle'), 'yes');
    const autre = tous('main .ligne-groupe').findIndex((g) => t(g).includes('LIBRAIRIE'));
    await presser(groupe(autre));
    expect(un).not.toBe(deux);
    expect(tous('main .ligne-groupe[aria-expanded="true"]')).toEqual([groupe(autre)]);
    expect(ids(sousLeGroupe())).toEqual(lesIds(autre));
    expect([categorie().value, champ('Ponctuelle').value, proposee()]).toEqual(['', '', null]);
  });

  it('décochée, une opération garde sa ligne et se recoche ; frappée, elle est seule, avec son panneau, et le groupe reste ouvert', async () => {
    await ouvrir(troisPharmacies());
    await presser(groupe());
    await cocher(lignes(PHARMACIE)[1]!);
    expect([nomDuPanneau(), lignes(PHARMACIE).map((r) => caseDe(r).checked)]).toEqual(['2 opérations sélectionnées', [true, false, true]]);
    await cocher(lignes(PHARMACIE)[1]!);
    expect(nomDuPanneau()).toBe('3 opérations sélectionnées');
    await frapper(lignes(PHARMACIE)[1]!);
    expect([nomDuPanneau(), groupe().getAttribute('aria-expanded'), lignes(PHARMACIE).map((r) => caseDe(r).checked)]).toEqual([PHARMACIE, 'true', [false, true, false]]);
    await cocher(lignes(PHARMACIE)[0]!);
    expect(nomDuPanneau()).toBe('2 opérations sélectionnées');
    // Son panneau propose ses semblables dès qu'il l'a classée (#991).
    await frapper(lignes(PHARMACIE)[1]!);
    await saisir(categorie(), [...categorie().options].find((o) => t(o) === 'Santé')!.value);
    expect(t(panneau().querySelector('.semblables h3'))).toBe('Classer de même les 2 opérations semblables');
  });
});

describe('[niveau 2] #1025 · 3. la catégorie proposée', () => {
  it('le champ s’ouvre sur elle et l’aperçu se lit ; choisir autre chose, décocher ou recocher ne changent ni la ligne ni le champ', async () => {
    await ouvrir(troisPharmacies());
    await presser(groupe());
    expect(t(categorie().selectedOptions[0])).toBe('Santé');
    expect(t(proposee())).toBe(PROPOSEE);
    expect([changements(), appliquer().disabled]).toEqual([lesIds(), false]);
    await saisir(categorie(), '');
    expect(t(proposee())).toBe(PROPOSEE);
    await cocher(lignes(PHARMACIE)[0]!);
    expect([categorie().value, t(proposee())]).toEqual(['', PROPOSEE]);
    const courses = [...categorie().options].find((o) => t(o) === 'Courses')!.value;
    await saisir(categorie(), courses);
    // Jusqu'à une seule opération, dont le panneau est un autre.
    await cocher(lignes(PHARMACIE)[1]!);
    expect(nomDuPanneau()).toBe(PHARMACIE);
    await cocher(lignes(PHARMACIE)[1]!);
    expect([categorie().value, t(proposee())]).toEqual([courses, PROPOSEE]);
    // Fermé puis rouvert, il repart de la proposition.
    await fermerLePanneau();
    await presser(groupe());
    expect(t(categorie().selectedOptions[0])).toBe('Santé');
  });

  it('cochées une à une, hors de tout groupe affiché, elles l’ouvrent de même ; mêlées à une autre, le champ est vide et la ligne n’est pas là', async () => {
    await ouvrir();
    await toutesLesOperations();
    const siennes = () => lignes(PHARMACIE).filter((r) => t(r.querySelector('.pill')) === 'non traitée');
    await cocher(siennes()[0]!);
    await cocher(siennes()[1]!);
    expect([t(categorie().selectedOptions[0]), t(proposee())]).toEqual(['Santé', PROPOSEE]);
    await cocher(lignes(EPICERIE)[0]!);
    expect([categorie().value, proposee()]).toEqual(['', null]);
    await cocher(lignes(EPICERIE)[0]!);
    expect(t(categorie().selectedOptions[0])).toBe('Santé');
    // Une classée du même groupe n'est pas l'une de ses non traitées.
    await cocher(lignes(PHARMACIE).find((r) => t(r.querySelector('.pill')) === 'verrouillée')!);
    expect([categorie().value, proposee()]).toEqual(['', null]);
  });

  it('un choix fait dans un groupe ne se retrouve pas dans une autre sélection, une opération classée entre-temps', async () => {
    await ouvrir();
    await presser(groupe());
    await saisir(categorie(), [...categorie().options].find((o) => t(o) === 'Courses')!.value);
    await frapper(lignes(PHARMACIE)[0]!);
    await saisir(categorie(), [...categorie().options].find((o) => t(o) === 'Santé')!.value);
    await cocher(lignes(EPICERIE)[0]!);
    expect([nomDuPanneau(), categorie().value]).toEqual(['2 opérations sélectionnées', '']);
  });

  it('ni quand le panneau d’une seule du groupe s’intercale : il se rouvre vide sur une sélection mêlée', async () => {
    await ouvrir(troisPharmacies());
    await presser(groupe());
    await saisir(categorie(), [...categorie().options].find((o) => t(o) === 'Courses')!.value);
    await frapper(lignes(PHARMACIE)[0]!);
    await cocher(lignes(EPICERIE)[0]!);
    expect([nomDuPanneau(), categorie().value, proposee()]).toEqual(['2 opérations sélectionnées', '', null]);
  });
});

describe('[niveau 2] #1025 · 4, 5 et 6. le geste, et son automatisme', () => {
  it('[niveau 1] I6 · sur l’exemple : 2 gestes, 3 avec une autre catégorie, un de plus avec la case ; le groupe a disparu et le message est celui du panneau', async () => {
    for (const autre of [false, true])
      for (const garder of [false, true]) {
        await ouvrir();
        const ops = lesIds();
        const regles = projet().automations.length;
        let gestes = 1;
        await presser(groupe());
        if (autre) {
          gestes += 1;
          await saisir(categorie(), projet().categories.find((c) => c.parentId && c.nature === 'expense' && !c.deletedAt)!.id);
        }
        const voulue = categorie().value;
        if (garder) {
          gestes += 1;
          expect(laCase()!.checked).toBe(false);
          await presser(laCase()!);
        }
        expect(t(appliquer())).toBe(`Appliquer à 2 opérations${garder ? ' et enregistrer l’automatisme' : ''}`);
        gestes += 1;
        await presser(appliquer());
        expect(gestes).toBe(2 + Number(autre) + Number(garder));
        expect([panneauDeSelection(), tous('main .ligne-groupe').length, lignes(PHARMACIE).length]).toEqual([null, 0, 0]);
        for (const id of ops) {
          expect(projet().operations.find((o) => o.id === id)!.state).toBe('locked');
          expect(projet().subOperations.filter((s) => s.operationId === id && !s.deletedAt).map((s) => s.categoryId)).toEqual([voulue]);
        }
        expect(projet().automations.length - regles).toBe(Number(garder));
        expect(t(tous('main [role="status"]').at(-1))).toMatch(garder ? /^2 opération\(s\) modifiée\(s\)\. Automatisme enregistré : / : /^2 opération\(s\) modifiée\(s\)\.$/);
      }
  });

  it('une décochée reste dans le groupe s’il lui en reste deux, sinon reprend sa ligne', async () => {
    const l = troisPharmacies();
    ajouter(l, PHARMACIE, { date: '2026-09-01' });
    await ouvrir(l);
    await presser(groupe());
    const [a, b, ...classees] = lesIds();
    await cocher(lignes(PHARMACIE)[0]!);
    await cocher(lignes(PHARMACIE)[1]!);
    await presser(appliquer());
    expect(classees.map((id) => projet().operations.find((o) => o.id === id)!.state)).toEqual(['locked', 'locked']);
    expect([lesIds(), groupe().getAttribute('aria-expanded'), lignes(PHARMACIE).length]).toEqual([[a, b], 'false', 0]);
    await presser(groupe());
    await frapper(lignes(PHARMACIE)[0]!);
    await saisir(categorie(), [...categorie().options].find((o) => t(o) === 'Santé')!.value);
    await fermerLePanneau();
    expect([tous('main .ligne-groupe').length, ids(lignes(PHARMACIE))]).toEqual([0, [b]]);
  });

  it('un groupe de 22, proposé d’après la banque et sans automatisme de plus que lui : aucune confirmation ; mêlé à une autre, la confirmation demeure', async () => {
    const l = invente();
    for (let i = 0; i < 22; i++) ajouter(l, 'CARTE LIBRAIRIE INVENTEE', { suggestedCategory: 'Livres' });
    ajouter(l, 'CARTE EPICERIE INVENTEE');
    await ouvrir(l, '2026-09-06');
    const questions: string[] = [];
    vi.stubGlobal('confirm', (q: string) => (questions.push(q), false));
    await presser(groupe());
    expect([nomDuPanneau(), categorie().value, t(proposee())]).toEqual(['22 opérations sélectionnées', 'livres', 'Proposée : « Livres », d’après la catégorie de la banque.']);
    await cocher(lignes('CARTE EPICERIE INVENTEE')[0]!);
    await presser(appliquer());
    expect(questions).toEqual(['Appliquer à 23 opérations ?']);
    await cocher(lignes('CARTE EPICERIE INVENTEE')[0]!);
    await presser(appliquer());
    expect(questions).toHaveLength(1);
    expect(projet().operations.filter((o) => o.state === 'locked')).toHaveLength(22);
  });

  it('un groupe sans automatisme : ni case, ni phrase', async () => {
    const l = invente();
    ajouter(l, 'ACHAT ALPHA', { details: 'DE: DUPONT' });
    ajouter(l, 'REGLEMENT OMEGA', { details: 'DE: DUPONT' });
    await ouvrir(l, '2026-09-06');
    expect(lireLeGroupe().automation).toBeNull();
    await presser(groupe());
    expect([laCase(), panneau().querySelector('.phrase-automatisme')]).toEqual([undefined, null]);
  });

  it('[niveau 0] des données changées depuis l’aperçu, qui changent aussi la proposition : rien ne s’écrit, le message se lit et la catégorie reste', async () => {
    await ouvrir();
    await presser(groupe());
    const [premiere] = lesIds();
    const voulue = categorie().value;
    // Une autre écriture, que l'écran n'a pas relue : l'opération est verrouillée ailleurs, et le groupe n'est plus.
    app.store.upsert('operations', { ...projet().operations.find((o) => o.id === premiere)!, state: 'locked' });
    const avant = JSON.stringify(app.store.load().subOperations);
    await presser(appliquer());
    expect(JSON.stringify(app.store.load().subOperations)).toBe(avant);
    expect(t(panneau().querySelector('.err'))).toContain('Les données ont changé depuis la proposition');
    expect([nomDuPanneau().startsWith('2 opérations sélectionnées'), categorie().value]).toEqual([true, voulue]);
  });
});

describe('[niveau 0] #1025 · 7 et 8. I10 et I12', () => {
  it('ouvrir, refermer, décocher, recocher, lire, cocher la case : le fichier est le même, ligne pour ligne', async () => {
    await ouvrir(troisPharmacies());
    const avant = fichier();
    const memeFichier = () => expect(fichier()).toBe(avant);
    for (const geste of [() => presser(groupe()), () => cocher(lignes(PHARMACIE)[0]!), () => cocher(lignes(PHARMACIE)[0]!), () => presser(laCase()!), () => saisir(categorie(), ''), () => frapper(lignes(PHARMACIE)[1]!), () => fermerLePanneau(), () => presser(groupe()), () => presser(groupe())]) {
      await geste();
      memeFichier();
    }
  });

  it('ce que l’écran montre et écrit est ce que rendent `operations-semblables` et `appliquer-choix`, et ce que laisse `classer-semblables`', async () => {
    await ouvrir(troisPharmacies());
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-1025-'));
    try {
      const copies = ['choix', 'semblables'] as const;
      for (const c of copies) writeFileSync(join(dossier, `${c}.sqlite`), app.store.export());
      const jouer = async (copie: (typeof copies)[number], commande: string, ...args: string[]) => {
        let sortie = '';
        let erreur = '';
        const code = await executer([commande, `${copie}.sqlite`, '--date', JOUR_DE_L_EXEMPLE, ...args], { cwd: dossier, sortie: (x: string) => (sortie += x), erreur: (x: string) => (erreur += x) });
        expect(code, erreur).toBe(0);
        return JSON.parse(sortie) as Record<string, any>;
      };
      const avant = projet();
      const g = (await jouer('choix', 'operations-semblables'))['entries'].find((e: { kind: string }) => e.kind === 'group');
      await presser(groupe());
      expect(ids(lignes(PHARMACIE))).toEqual(g.operations.map((o: { operationId: string }) => o.operationId));
      expect(t(groupe())).toContain(`${g.count} opérations semblables`);
      expect(t(groupe().querySelector('.num'))).toBe(t({ textContent: money(g.total) } as Element));
      expect(categorie().value).toBe(g.proposedCategory.categoryId);
      const [retiree, ...gardees] = ids(lignes(PHARMACIE));
      await cocher(lignes(PHARMACIE)[0]!);
      await presser(laCase()!);
      const choix = ['--operations', gardees.join(','), '--categorie', g.proposedCategory.categoryId, '--automatisme', 'avec'];
      const vu = await jouer('choix', 'appliquer-choix', ...choix);
      expect(changements()).toEqual(vu['classified'].map((c: { operationId: string }) => c.operationId));
      expect(tous('.autres-classees [data-change]', panneau()).map((x) => x.dataset['change'])).toEqual(vu['others'].map((c: { operationId: string }) => c.operationId));
      expect(vu['others'].map((c: { operationId: string }) => c.operationId)).toContain(retiree);
      await presser(appliquer());
      await jouer('choix', 'appliquer-choix', ...choix, '--valider', vu['proposal']);
      const semblables = ['--groupe', g.key, '--categorie', g.proposedCategory.categoryId, '--retirer', retiree!, '--automatisme', 'avec'];
      const vus = await jouer('semblables', 'classer-semblables', ...semblables);
      await jouer('semblables', 'classer-semblables', ...semblables, '--valider', vus['proposal']);
      const anciens = new Set([...avant.subOperations, ...avant.automations].map((x) => x.id));
      const ecrit = (l: Ledger) =>
        [l.operations, l.subOperations, l.automations].map((rows) =>
          (rows as object[])
            .map((row) => {
              const { id, updatedAt: _u, createdAt: _c, deletedAt, ...reste } = row as Record<string, unknown>;
              return JSON.stringify([l.operations.some((o) => o.id === id) || anciens.has(id as string) ? id : 'neuf', !!deletedAt, Object.entries(reste).filter(([, v]) => v != null).sort()]);
            })
            .sort(),
        );
      for (const c of copies) {
        const store = await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: new Uint8Array(readFileSync(join(dossier, `${c}.sqlite`))) });
        expect(ecrit(projet()), c).toEqual(ecrit(store.load()));
        store.close();
      }
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});
