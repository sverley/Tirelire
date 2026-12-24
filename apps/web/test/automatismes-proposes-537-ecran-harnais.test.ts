// @vitest-environment jsdom
/**
 * Harnais d'audit de #537, composé parmi les tests du codeur : la section
 * « Automatismes proposés » de l'écran « Automatismes » (points 4 à 9), l'application montée sous jsdom (`ecran.ts`). Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { applyBulkAction, applyPatchToLedger, automationProposals, emptyLedger, normalizeLabel, pairsAnsweredByImport, type Ledger } from '@tirelire/core';
import { allerA, app, cliquer, cliquerExactement, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, t, tous } from './ecran';

/** Chaque contrepartie : ses achats classés à la main, ceux classés autrement, ceux à classer. */
function fabrique(tiers: Array<[string, number, number, number]>): Ledger {
  let l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
  l.categories.push({ id: 'alim', name: 'Alimentation', nature: 'expense' }, { id: 'courses', name: 'Courses', nature: 'expense', parentId: 'alim' }, { id: 'loisirs', name: 'Loisirs', nature: 'expense' });
  const parCategorie: Record<string, string[]> = { courses: [], loisirs: [] };
  for (const [nom, pour, contre, reste] of tiers)
    for (let i = 0; i < pour + contre + reste; i++) {
      const id = `${nom}-${i}`;
      const label = `CARTE ${nom}`;
      l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date: `2026-08-${String((i % 28) + 1).padStart(2, '0')}`, label, normalizedLabel: normalizeLabel(label), amount: -1000 - i, state: 'untreated', ...(i >= pour + contre ? { suggestedCategory: 'Hypermarché' } : {}) });
      if (i < pour) parCategorie['courses']!.push(id);
      else if (i < pour + contre) parCategorie['loisirs']!.push(id);
    }
  for (const [categoryId, ids] of Object.entries(parCategorie)) l = applyPatchToLedger(l, applyBulkAction(l, ids, { categoryId, state: 'lock' }));
  // Les lignes d'un même relevé : l'import dit distinctes celles qui se ressemblent, comme l'écrit `ecrireImport` (#578).
  const releve = new Set(l.operations.map((o) => o.id));
  l.distinctPairs.push(...pairsAnsweredByImport(l, releve, releve));
  return l;
}

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  app.asOf = '2026-09-06';
  await rendu();
  await allerA('Opérations');
}
const entree = () => tous('main .entrees-historique button').find((b) => t(b).startsWith('Automatismes'))!;
const propositions = () => tous('main .proposition');
const nomDe = (e: Element) => t(e.querySelector('strong'));
/** Un champ de la recherche, hors de tout formulaire. */
const recherche = (libelle: string) => tous('main label.f').find((l) => t(l).startsWith(libelle))!.querySelector<HTMLInputElement>('input')!;
const bouton = (e: Element, texte: string) => tous<HTMLButtonElement>('button', e).find((b) => t(b).startsWith(texte));

const DEUX: Array<[string, number, number, number]> = [['SUPERMARCHE DU CENTRE', 3, 0, 14], ['EPICERIE BLEUE', 4, 1, 2]];

describe('[niveau 2] #537 · l’écran « Automatismes »', () => {
  it('[niveau 1] point 6 : sans proposition, la section dit ce qui en ferait naître, et le point d’entrée reste celui de #472', async () => {
    await ouvrirSur(fabrique([['EPICERIE', 2, 0, 1]]));
    expect(t(entree())).not.toContain('proposé');
    await presser(entree());
    expect(t(document.querySelector('.automatismes-proposes'))).toContain('au moins trois opérations d’une même contrepartie dans une même catégorie');
    expect(propositions()).toEqual([]);
  });

  it('[niveau 2] points 4, 6 et 8 : ce que dit chaque proposition, ses trois listes ; « Garder » absent quand elle est contredite ; la section vient avant les automatismes enregistrés', async () => {
    await ouvrirSur(fabrique(DEUX));
    expect(t(entree())).toContain('2 automatismes proposés');
    await presser(entree());
    expect(propositions().map(nomDe)).toEqual(['SUPERMARCHE DU CENTRE', 'EPICERIE BLEUE']);
    const section = document.querySelector('.automatismes-proposes')!;
    expect(t(section)).toContain('Rien ne s’applique sans « Garder »');
    expect(section.compareDocumentPosition(tous('main .card').at(-1)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const [marche, epicerie] = propositions();
    expect(t(marche)).toContain('→ Alimentation › Courses');
    expect(t(marche)).toContain('Dépenses de « Compte principal » · banque : Hypermarché');
    expect(t(marche)).toContain('3 opérations classées ainsi à la main · aucune classée autrement · en classerait 14');
    expect(t(epicerie)).toContain('1 classée autrement');
    expect(bouton(marche!, 'Garder')).toBeDefined();
    expect(bouton(epicerie!, 'Garder')).toBeUndefined();
    expect(bouton(epicerie!, 'Modifier')).toBeDefined();
    for (const nom of ['Classées à la main (4)', 'Classées autrement (1)', 'À classer (2)']) await presser(bouton(epicerie!, nom)!);
    expect(tous('.operations .row', epicerie).length).toBe(7);
    expect(t(epicerie!.querySelector('[data-liste="contradictions"] .row'))).toMatch(/CARTE EPICERIE BLEUE.*Loisirs.*10,04/);
    await presser(bouton(marche!, 'À classer (14)')!);
    expect(tous('.operations .row', marche).length).toBe(12);
    await presser(bouton(marche!, 'Afficher 2 de plus')!);
    expect(tous('.operations .row', marche).length).toBe(14);
  });

  it('[niveau 1] point 7 : « Garder » enregistre en un geste, classe, et la proposition devient un automatisme de la liste ; rien avant', async () => {
    await ouvrirSur(fabrique(DEUX));
    await presser(entree());
    expect(projet().automations).toEqual([]);
    await presser(bouton(propositions()[0]!, 'Garder')!);
    const l = projet();
    expect(l.automations).toHaveLength(1);
    expect(l.operations.filter((o) => o.state === 'reconciled')).toHaveLength(14);
    expect(propositions().map(nomDe)).toEqual(['EPICERIE BLEUE']);
    expect(t(document.querySelector('.automatismes-proposes [role=status]'))).toContain('14 opérations classées en « Alimentation › Courses »');
    expect(tous('main .card').at(-1)!.textContent).toContain('SUPERMARCHE DU CENTRE');
  });

  it('[niveau 1] point 8 : « Modifier » remplit la recherche et les actions de l’écran Opérations, sans rien enregistrer ; enregistré, l’automatisme est celui de la proposition', async () => {
    await ouvrirSur(fabrique(DEUX));
    await presser(entree());
    await presser(bouton(propositions()[0]!, 'Modifier')!);
    expect(t(document.querySelector('main h1'))).toContain('Opérations');
    expect(recherche('Libellé contient').value).toContain('SUPERMARCHE DU CENTRE');
    expect(recherche('Expression régulière').checked).toBe(true);
    expect(tous('form.edit select').map((s) => (s as HTMLSelectElement).value)).toContain('courses');
    expect(t(document.querySelector('main form.edit'))).toContain('les 14 opération(s) trouvée(s)');
    expect(projet().automations).toEqual([]);
    expect(await cliquer('Enregistrer l’automatisme')).toBe(true);
    const [a] = projet().automations;
    const propose = automationProposals(fabrique(DEUX))[0]!;
    expect(a!.selection).toEqual(propose.selection);
    expect(a!.action).toEqual(propose.action);
    expect(projet().operations.filter((o) => o.state === 'reconciled')).toHaveLength(14);
    // L'écran ne s'en souvient pas à l'ouverture suivante.
    await allerA('Plan');
    await allerA('Opérations');
    expect(recherche('Libellé contient').value).toBe('');
  });

  it('[niveau 2] point 9 : « Écarter » retire la proposition le temps de la session, sans rien enregistrer', async () => {
    await ouvrirSur(fabrique(DEUX));
    await presser(entree());
    const avant = JSON.stringify(projet());
    await presser(bouton(propositions()[1]!, 'Écarter')!);
    expect(propositions().map(nomDe)).toEqual(['SUPERMARCHE DU CENTRE']);
    expect(JSON.stringify(projet())).toBe(avant);
    await allerA('Opérations');
    expect(t(entree())).toContain('1 automatisme proposé');
    await rouvrirLApplication();
    await allerA('Opérations');
    expect(t(entree())).toContain('2 automatismes proposés');
  });

  it('[niveau 3] point 6 : par tranches de douze', async () => {
    const lettres = 'ABCDEFGHIJKLMN'.split('');
    await ouvrirSur(fabrique(lettres.map((x) => [`MAGASIN ${x}${x}`, 3, 0, 0])));
    await presser(entree());
    expect(propositions()).toHaveLength(12);
    expect(t(propositions()[0])).toContain('n’en classerait aucune aujourd’hui');
    await presser(tous<HTMLButtonElement>('main button.suivants')[0]!);
    expect(propositions()).toHaveLength(14);
    expect(await cliquerExactement('Afficher 2 automatismes proposés de plus')).toBe(false);
  });
});
