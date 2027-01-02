// @vitest-environment jsdom
// Harnais d'audit de #1096, hors registre, à l'écran Import : l'écran le plus court, la question du compte principal,
// l'aperçu et le bilan. Tests du codeur retenus et complétés ; les numéros sont ceux du « Fait quand ». Fichiers inventés (D84).
import { describe, expect, it } from 'vitest';
import { alive, BANK_CARD_WARNING } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, projet, rendu, saisir, t, tous } from './ecran';

const main = () => t(document.querySelector('main'));
const primaires = () => tous('main button.primary').map(t);
const comptes = () => alive(projet().accounts);
const repli = () => document.querySelector('main details[data-decrire]') as HTMLDetailsElement;

async function choisir(contenu: string, nom = 'releve.csv') {
  await allerA('Import');
  const champ = document.querySelector('main input[type="file"]') as HTMLInputElement;
  const octets = new TextEncoder().encode(contenu);
  Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: nom, arrayBuffer: async () => octets.slice().buffer }] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'la lecture');
}
const LINXO = [
  'Date\tLibellé\tMontant\tPointée\tVide\tNom du compte\tNom de la connexion',
  '21/09/2026\tACHAT UN\t-1,00\tvacances\t\tCompte courant\tBanque Alpha',
  '22/09/2026\tACHAT DEUX\t-2,00\t\t\tCompte courant\tBanque Bêta',
].join('\n');

describe('#1096 · l’écran Import, sur une instance vierge', () => {
  it('[niveau 1] 10, 9 et 3 : un fichier d’un seul compte, avec ou sans colonne compte, va au bout par les seuls boutons primaires', async () => {
    for (const [contenu, nom] of [['Date;Libellé;Montant\n21/09/2026;ACHAT;-1,00\n', 'Compte principal'], ['Date;Libellé;Montant;Compte\n21/09/2026;ACHAT;-1,00;Courant inventé\n', 'Courant inventé']] as const) {
      await ouvrirLApplication();
      await choisir(contenu);
      expect(repli().open).toBe(false);
      expect(t(repli().querySelector('summary'))).toBe('Description du fichier');
      for (const attendu of ['Nom du profil', 'Source', 'Ligne d\'en-tête', 'Format de date', 'Montant signé']) expect(t(repli())).toContain(attendu);
      expect(main()).toContain('1 ligne lue');
      expect(primaires()).toEqual(['Vérifier les doublons']);
      await cliquer('Vérifier les doublons');
      expect(primaires()).toEqual(['Importer 1 opérations']);
      await cliquer('Importer 1 opérations');
      await attendre(() => main().includes('Import terminé'), '« Import terminé »');
      expect(comptes().map((a) => a.name)).toEqual([nom]);
    }
  });

  it('[niveau 3] 10 : le repli s’ouvre si un montant manque ou si les dates sont ambiguës, et ne se referme pas seul', async () => {
    await ouvrirLApplication();
    await choisir('Date;Libellé;Valeur\n21/09/2026;ACHAT;-1,00\n');
    expect(repli().open).toBe(true);
    await saisir([...repli().querySelectorAll('select')].find((s) => t(s.closest('label')).startsWith('Montant signé'))!, 'Valeur');
    expect(main()).toContain('Aperçu (1 opérations lisibles)');
    expect(repli().open).toBe(true);
    await cliquer('Annuler');
    await choisir('Date;Libellé;Montant\n03/09/2026;ACHAT;-1,00\n');
    expect(repli().open).toBe(true);
  });

  it('[niveau 1] 3, 5, 7 et 11 : deux banques ; la question attend sa réponse, l’aperçu nomme, rien ne s’écrit avant « Importer »', async () => {
    await ouvrirLApplication();
    const avant = JSON.stringify(projet());
    await choisir(LINXO);
    expect(t(document.querySelector('[data-colonnes-non-lues]'))).toBe('Colonnes non importées : Pointée');
    const choix = tous<HTMLSelectElement>('[data-comptes-du-fichier] select');
    expect(choix.map((s) => [t(s.closest('label')).split(' · 1 opération')[0], s.value])).toEqual([['Compte courant · Banque Alpha', 'create'], ['Compte courant · Banque Bêta', 'create']]);
    const radios = () => tous<HTMLInputElement>('[data-question-principal] input');
    expect(radios().map((r) => r.checked)).toEqual([false, false, false]);
    await cliquer('Vérifier les doublons');
    expect(tous('main .err').map(t)).toEqual(['Dites lequel des comptes à créer est votre compte principal, ou « Aucun ».']);
    radios()[0]!.click();
    await rendu();
    await cliquer('Vérifier les doublons');
    expect(t(document.querySelector('[data-comptes-a-creer]'))).toMatch(/Compte principal\s*Compte courant · Banque Alpha\s*Compte à créer\s*Compte courant · Banque Bêta/);
    await cliquer('Retour');
    expect(radios().map((r) => r.checked)).toEqual([true, false, false]);
    await cliquer('Annuler');
    expect(JSON.stringify(projet())).toBe(avant);

    await choisir(LINXO);
    expect(radios().map((r) => r.checked)).toEqual([false, false, false]);
    radios()[0]!.click();
    await rendu();
    await cliquer('Vérifier les doublons');
    await cliquer('Importer 2 opérations');
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(t(document.querySelector('[data-compte-cree]'))).toContain('Compte courant · Banque Bêta');
    expect(t(document.querySelector('[data-soldes-a-saisir]'))).toContain('Solde initial à saisir : Compte courant · Banque Alpha, Compte courant · Banque Bêta');
    expect(comptes()).toHaveLength(2);
    await cliquer('Ouvrir les comptes');
    expect(app.view).toBe('accounts');

    // Le mois suivant (point 8) : ni question, ni compte à créer.
    await choisir(LINXO.replaceAll('/09/', '/10/'));
    expect(document.querySelector('[data-question-principal]')).toBeNull();
    expect(tous<HTMLSelectElement>('[data-comptes-du-fichier] select').every((s) => s.value !== 'create' && s.value !== '')).toBe(true);
  });

  it('[niveau 2] 1 et 2 : une carte d’un OFX se propose ignorée, avec son avertissement ; une ligne illisible se compte et se dit', async () => {
    await ouvrirLApplication();
    await choisir('OFXHEADER:100\n\n<OFX>\n<CCSTMTRS>\n<CURDEF>EUR\n<CCACCTFROM>\n<ACCTID>4970XXXX1111\n</CCACCTFROM>\n<BANKTRANLIST>\n<STMTTRN>\n<DTPOSTED>20260921\n<TRNAMT>-5.00\n<NAME>ACHAT\n</STMTTRN>\n</BANKTRANLIST>\n</CCSTMTRS>\n</OFX>', 'carte.ofx');
    const choix = document.querySelector('[data-comptes-du-fichier] select') as HTMLSelectElement;
    expect([choix.value, [...choix.options].map((o) => o.value).slice(0, 2)]).toEqual(['', ['', 'create']]);
    expect(t(document.querySelector('[data-carte]'))).toBe(BANK_CARD_WARNING);
    await cliquer('Annuler');
    await choisir(`${LINXO}\n23/09/2026\tILLISIBLE\tdouze\t\t\tLivret\tBanque Alpha`);
    expect(main()).toContain('Aperçu (2 opérations lisibles, 1 ligne illisible)');
    expect(main()).toContain('Ligne 4 : Montant illisible.');
  });

  it('[niveau 2] 1 : « Créer » fait revivre un compte supprimé, même quand ses opérations sont déjà connues, et le bouton le dit', async () => {
    const RELEVE = 'Date;Libellé;Montant;Compte\n21/09/2026;UN;-1,00;Courant A\n22/09/2026;DEUX;-2,00;Joint B\n';
    const primaire = () => document.querySelector('main button.primary') as HTMLButtonElement;
    await ouvrirLApplication();
    await choisir(RELEVE);
    (document.querySelector('[data-question-principal] input') as HTMLInputElement).click();
    await rendu();
    await cliquer('Vérifier les doublons');
    await cliquer('Importer 2 opérations');
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    await cliquer('Ouvrir les comptes');
    const joint = alive(projet().accounts).find((a) => a.name === 'Joint B')!;
    app.store.remove('accounts', joint.id);
    app.reload();
    await choisir(RELEVE);
    await cliquer('Vérifier les doublons');
    expect([t(primaire()), primaire().disabled]).toEqual(['Importer 0 opérations', true]);
    await cliquer('Retour');
    await saisir(tous<HTMLSelectElement>('[data-comptes-du-fichier] select')[1]!, 'create');
    await cliquer('Vérifier les doublons');
    expect([t(primaire()), primaire().disabled]).toEqual(['Créer 1 compte', false]);
    await cliquer('Créer 1 compte');
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(t(document.querySelector('[data-compte-cree]'))).toContain('Joint B');
    expect(alive(projet().accounts).some((a) => a.id === joint.id)).toBe(true);
  });

  it('[niveau 2] 11 : sans libellé reconnu, les colonnes non importées se nomment aussi', async () => {
    await ouvrirLApplication();
    await choisir('Date;Objet;Montant\n21/09/2026;ACHAT;-1,00\n');
    expect(t(document.querySelector('[data-colonnes-non-lues]'))).toBe('Colonnes non importées : Objet');
  });
});
