// @vitest-environment jsdom
/**
 * Harnais d'audit de #487 (avec `packages/core/test/classer-fichier-487-harnais.test.ts`), composé des tests
 * du codeur, à l'écran, sans navigateur : la case de l'import et son rapport, la catégorie de la
 * banque proposée dans le panneau d'une opération. L'exemple, et des relevés inventés (D84).
 * Niveaux (D83) : 1, ouvrir un panneau ne classe rien (principe 4) ; 2, la case et son rapport.
 */
import { describe, expect, it } from 'vitest';
import { alive, liveSubOperations, saveDivision, type SubOperation } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

async function choisirFichier(nom: string, contenu: string) {
  const champ = document.querySelector('main input[type=file]') as HTMLInputElement;
  const fichier = new File([], nom);
  Object.defineProperty(fichier, 'arrayBuffer', { value: async () => new TextEncoder().encode(contenu).buffer });
  Object.defineProperty(champ, 'files', { configurable: true, value: [fichier] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'le profil');
  await rendu();
}
const champ = (debut: string) => tous('main label').find((l) => t(l).startsWith(debut))?.querySelector('select') as HTMLSelectElement;
async function choisir(debut: string, valeur: string) {
  await saisir(champ(debut), valeur);
  champ(debut).dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
const caseDuFichier = () => document.querySelector<HTMLInputElement>('main [data-classer-fichier] input');
const nombre = (libelle: string) => t(tous('main .card .row').find((r) => t(r.querySelector('.label')) === libelle)?.querySelector('.num'));
const operation = (label: string) => alive(projet().operations).find((o) => o.label === label)!;
const parts = (label: string) => liveSubOperations(projet().subOperations).filter((s) => s.operationId === operation(label).id);
const forme = (s: SubOperation) => [s.categoryId, s.tirelireId, s.share];

async function ouvrir(): Promise<{ categorie: string; tirelire?: string | undefined; cible: string }> {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A'), 'l’exemple');
  const l = projet();
  const c = alive(l.categories).find((x) => x.nature === 'expense' && x.tirelireId && alive(l.categories).filter((y) => y.name === x.name).length === 1)!;
  await allerA('Import');
  return { categorie: c.name, tirelire: c.tirelireId, cible: l.accounts.find((a) => a.kind === 'principal')!.id };
}
async function verifier(cible: string) {
  await choisir('Compte cible', cible);
  expect(await cliquer('Vérifier les doublons')).toBe(true);
}

describe('[niveau 2] #487 · la case à l’écran Import', () => {
  it('les deux colonnes se proposent ; la case se montre décochée, classe, et le rapport le dit ; elle est décochée au fichier suivant', async () => {
    const { categorie, tirelire, cible } = await ouvrir();
    await choisirFichier('r.csv', `Date;Libellé;Montant;Catégorie;tirelire;Nom contrepartie\n05/03/2026;ZZ UN;-10,00;${categorie.toUpperCase()};;\n06/03/2026;ZZ DEUX;-11,00;Inexistante;;\n07/03/2026;TIRELIRE LIVRET A ZZ;-12,00;;;\n`);
    expect([champ('Tirelire (facultatif)').value, champ('Compte de contrepartie (facultatif)').value]).toEqual(['tirelire', 'Nom contrepartie']);
    await choisir('Tirelire (facultatif)', '');
    await verifier(cible);
    expect(caseDuFichier()!.checked).toBe(false);
    expect(t(document.querySelector('[data-classer-fichier]'))).toContain('ces opérations sont verrouillées');
    await presser(caseDuFichier()!);
    expect(await cliquer('Importer 3')).toBe(true);
    expect(['Classées d’après le fichier', 'Déjà classées comme le fichier', 'Virements désignés', 'Paires formées'].map(nombre)).toEqual(['1', '0', '0', '0']);
    expect(t(document.querySelector('[data-noms-inconnus]'))).toMatch(/^Inexistante ?Catégorie ?1 opération$/);
    expect(t(document.querySelector('[data-desaccords]'))).toMatch(/TIRELIRE LIVRET A ZZ.*Le fichier : pas de virement.*L’import : virement interne avec « Livret A »/);
    expect(parts('ZZ UN')).toMatchObject([{ tirelireId: tirelire }]);
    expect(operation('ZZ UN').state).toBe('locked');

    expect(await cliquer('Importer un autre fichier')).toBe(true);
    await choisirFichier('r.csv', `Date;Libellé;Montant;Catégorie;tirelire;Nom contrepartie\n08/03/2026;ZZ TROIS;-10,00;${categorie};;\n`);
    expect(await cliquer('Vérifier les doublons')).toBe(true);
    expect(caseDuFichier()!.checked).toBe(false);
    expect(await cliquer('Importer 1')).toBe(true);
    expect(tous('main .card .row').map((r) => t(r.querySelector('.label')))).not.toContain('Classées d’après le fichier');
    expect([parts('ZZ TROIS'), operation('ZZ TROIS').state]).toEqual([[], 'untreated']);
  });

  it('ni sans colonne de classement, ni pour un OFX', async () => {
    const { cible } = await ouvrir();
    await choisirFichier('r.csv', 'Date;Libellé;Montant;Sous-Catégorie\n05/03/2026;ZZ;-10,00;Truc\n');
    await verifier(cible);
    expect(t(document.querySelector('main'))).toContain('Importer 1 opérations');
    expect(caseDuFichier()).toBeNull();
    expect(await cliquer('Retour')).toBe(true);
    expect(await cliquer('Annuler')).toBe(true);
    await choisirFichier('r.ofx', 'OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>0001112223</BANKACCTFROM><BANKTRANLIST><STMTTRN><DTPOSTED>20260305<TRNAMT>-1.00<NAME>ZZ</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>');
    await choisir('0001112223', cible);
    expect(await cliquer('Vérifier les doublons')).toBe(true);
    expect(t(document.querySelector('main'))).toContain('Importer 1 opérations');
    expect(caseDuFichier()).toBeNull();
  });
});

describe('[niveau 1] #487 · la catégorie de la banque dans le panneau', () => {
  const ligne = (label: string) => tous('main .card .row').find((x) => t(x.querySelector(':scope > button.label strong')) === label)!;
  const ouvrirLigne = (label: string) => presser(ligne(label).querySelector<HTMLButtonElement>(':scope > button.label')!);
  const proposition = () => document.querySelector<HTMLElement>('form.edit [data-categorie-banque]');

  it('elle se lit, s’accepte d’un geste comme le choix dans la liste, sans rien écrire d’autre ; ouvrir et fermer n’écrit rien ; remise à zéro, elle revient', async () => {
    const { categorie, tirelire, cible } = await ouvrir();
    await choisirFichier('r.csv', `Date;Libellé;Montant;Catégorie;Sous-Catégorie\n05/12/2026;ZZ UN;-10,00;Banque;${categorie}\n06/12/2026;ZZ DEUX;-11,00;Inexistante;\n`);
    await verifier(cible);
    expect(await cliquer('Importer 2')).toBe(true);
    await allerA('Opérations');
    const avant = projet();
    expect(t(ligne('ZZ UN'))).toContain(`banque : Banque / ${categorie}`);
    await ouvrirLigne('ZZ DEUX');
    expect(proposition()).toBeNull();
    await ouvrirLigne('ZZ DEUX');
    await ouvrirLigne('ZZ UN');
    expect(t(proposition()?.querySelector('p'))).toBe(`Proposition de la banque : Banque / ${categorie}`);
    expect(t(proposition()?.querySelector('button'))).toBe(`Classer dans « ${categorie} »`);
    await ouvrirLigne('ZZ UN');
    await ouvrirLigne('ZZ UN');
    expect(projet()).toEqual(avant);

    await saisir(tous('form.edit label').find((l) => t(l).startsWith('Nouvelle catégorie'))!.querySelector('input')!, 'Jamais écrite');
    await presser(proposition()!.querySelector('button')!);
    const c = avant.categories.find((x) => x.name === categorie)!;
    const attendu = saveDivision(avant, operation('ZZ UN').id, [{ categoryId: c.id, tirelireId: tirelire!, share: { kind: 'variable' } }], { oneOff: false });
    if (!attendu.ok) throw new Error(attendu.message);
    expect(parts('ZZ UN').map(forme)).toEqual(attendu.ecriture.subOperations.map(forme));
    expect(operation('ZZ UN')).toEqual(attendu.ecriture.operations[0]);
    expect([projet().categories.length, projet().automations.length]).toEqual([avant.categories.length, avant.automations.length]);
    expect(document.querySelector('form.edit')).not.toBeNull();
    expect(proposition()).toBeNull();

    expect(await cliquer('Tout remettre à zéro')).toBe(true);
    expect([parts('ZZ UN'), operation('ZZ UN').state]).toEqual([[], 'untreated']);
    if (!document.querySelector('form.edit')) await ouvrirLigne('ZZ UN');
    expect(proposition()).not.toBeNull();
  });
});
