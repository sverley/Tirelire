// @vitest-environment jsdom
// Harnais d'audit de #1099, hors registre : les opérations en attente à l'écran, montées comme dans l'APK devant la banque simulée.
// Tests du codeur retenus par l'auditeur ; au registre : `attente-1099-harnais.test.ts`. Les numéros sont ceux du « Fait quand ». Tout y est inventé (D84), sur l'exemple (D108).
import { beforeEach, describe, expect, it } from 'vitest';
import { bilanPeriods, forecastFromReading } from '@tirelire/core';
import { allerA, allerAuBilan, app, attendre, cliquer, presser, projet, rendu, t, tous } from './ecran';
import { allerALaBanque, banque, bouton, geste, ici, natifs, op, ouvrir, P, pret, rouvrirLApplication } from './banque-1004';
import { accepte, applicationNeuve, avancer, finie, JOUR, libelles, revenir } from './banque-1011-essai';

const attente = (date: string, montant: string, libelle: string, plus: object = {}) => op(date, montant, libelle, { status: 'OTHR', transaction_date: null, ...plus });
const apercu = () => document.querySelector<HTMLElement>('main [data-lecture-de-la-banque]')!;
const prevu = () => forecastFromReading(app.ledger, bilanPeriods(app.ledger, app.asOf)[0]!, app.asOf).accounts.find((a) => a.id === P)!;
const lire = async () => {
  await allerA('Import');
  await geste('Lire la banque', 'Ce que la banque a donné');
};
/** La lecture se fait au jour de l'appareil, et non à celui de l'exemple. */
const auJour = async () => {
  await cliquer('Revenir à aujourd\'hui');
  expect(app.asOf).toBe(JOUR());
};
const requetes = () => natifs.length;

describe('[niveau 2] #1099 · l’aperçu d’une lecture', () => {
  beforeEach(async () => {
    await ouvrir();
    await auJour();
    await pret();
  });

  it('10, 11, 12. rien que des opérations en attente ou de côté : il dit pourquoi il n’y a rien à importer, les montre, et depuis quand la lecture porte', async () => {
    const d = app.asOf;
    banque.comptes[0]!.operations = [attente(d, '-12.34', 'BOULANGERIE INVENTEE'), attente(d, '56.78', 'REMBOURSEMENT INVENTE'), op(d, '-9.00', 'ANNULEE', { status: 'CNCL' })];
    const [avant, soldes] = [libelles(), prevu().end];
    await lire();
    expect(t(document.querySelector('main [data-en-attente-en-tout]'))).toMatch(/^2\s*En attente$/);
    expect(ici()).not.toContain('tout ce que la banque a donné est déjà là');
    expect(t(document.querySelector('main [data-rien-de-nouveau]'))).toMatch(/rien à importer pour l’instant.*2 opérations sont en attente et 1 opération est de côté/);
    expect(t(apercu())).toContain('2 opérations sont en attente à la banque. Elles comptent dans le solde prévu, sauf si elles y sont déjà prévues ou déjà là. Elles s’importeront une fois comptabilisées.');
    for (const x of ['BOULANGERIE INVENTEE', '12,34', '56,78']) expect(t(apercu().querySelector('[data-en-attente]'))).toContain(x);
    expect(t(apercu())).toMatch(/Une opération est laissée de côté : .*annulée/i);
    expect(t(apercu())).toMatch(/Lu depuis le .*, 10 jours avant sa dernière opération importée/);
    expect(libelles()).toEqual(avant);
    expect(prevu().end).toBe(soldes + 4_444);
    expect(prevu().movements.filter((m) => m.origin === 'attente')).toHaveLength(2);
  });

  it('[niveau 3] 10. plus de cinq se replient sous leur chiffre (D110)', async () => {
    banque.comptes[0]!.operations = [1, 2, 3, 4, 5, 6].map((n) => attente(app.asOf, `-${n}.00`, `ACHAT INVENTE ${n}`));
    await lire();
    const repli = apercu().querySelector<HTMLDetailsElement>('[data-en-attente] details[data-repli]')!;
    expect(repli.open).toBe(false);
    expect(t(repli)).toContain('ACHAT INVENTE 6');
    expect(t(apercu().querySelector('[data-chiffre]'))).toMatch(/^6 opérations en attente · sorties 21,00/);
  });

  it('[niveau 3] 11. « Voir le journal » mène au journal déplié ; il ne s’offre pas quand tout est lu', async () => {
    banque.comptes[0]!.operations = [op(app.asOf, '-5.00', 'PREMIERE INVENTEE')];
    await lire();
    expect(bouton('Voir le journal')).toBeUndefined();
    await allerA('Plan');
    banque.comptes[0]!.operations = [];
    await lire();
    expect(t(apercu())).toContain('La banque n’a donné aucune opération.');
    await presser(bouton('Voir le journal')!);
    await attendre(() => !!document.querySelector<HTMLDetailsElement>('main [data-journal-de-la-banque]')?.open, 'le journal déplié');
    expect(ici()).toContain('Réponse : code 200');
    await allerA('Plan');
    await allerALaBanque();
    expect(document.querySelector<HTMLDetailsElement>('main [data-journal-de-la-banque]')!.open).toBe(false);
  });

  it('[niveau 3] 12. « Remonter plus loin » ferme l’aperçu et déplie le choix de la date, sans rien lire', async () => {
    banque.comptes[0]!.operations = [op(app.asOf, '-5.00', 'PREMIERE INVENTEE')];
    await lire();
    const n = requetes();
    await presser(bouton('Remonter plus loin')!);
    await attendre(() => !!document.querySelector<HTMLDetailsElement>('main [data-remonter]')?.open, 'le choix de la date déplié');
    expect(apercu()).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('main [data-remonter] input'));
    expect(requetes()).toBe(n);
  });

  it('9. le détail du solde prévu la montre, avec son origine, sans aucun geste', async () => {
    banque.comptes[0]!.operations = [attente(app.asOf, '-12.34', 'BOULANGERIE INVENTEE')];
    await lire();
    await allerAuBilan('Où j’en suis');
    for (const b of tous<HTMLButtonElement>('main button').filter((x) => t(x).startsWith('Détail · '))) await presser(b);
    for (const x of tous<HTMLDetailsElement>('main details')) x.open = true;
    await rendu();
    const ligne = tous('main .row').find((r) => t(r).includes('BOULANGERIE INVENTEE'))!;
    expect(t(ligne)).toContain('en attente à la banque');
    expect(t(ligne)).toContain('12,34');
    expect(ligne.querySelector('button, a')).toBeNull();
    await allerA('Opérations');
    expect(ici()).not.toContain('BOULANGERIE INVENTEE');
  });
});

describe('[niveau 2] #1099 · à l’ouverture', () => {
  applicationNeuve();

  it('13. le solde prévu suit sans geste ; l’écran de la banque dit combien ; l’accueil n’annonce rien pour elles seules ; 4. « Tout effacer » l’emporte', async () => {
    await auJour();
    await accepte();
    avancer(8);
    banque.comptes[0]!.operations.push(attente(JOUR(), '-12.34', 'BOULANGERIE INVENTEE'));
    const [avant, n] = [prevu().end, projet().operations.length];
    await revenir();
    await finie();
    await attendre(() => prevu().end === avant - 1_234, 'le solde prévu qui suit');
    expect(projet().operations).toHaveLength(n);
    await allerALaBanque();
    expect(ici()).toContain('rien de nouveau. Une opération est en attente à la banque.');
    await rouvrirLApplication();
    expect(app.view).toBe('accueil');
    expect(ici()).not.toContain('en attente à la banque');
    expect(app.store.getLocal('banque-attente')).toContain('BOULANGERIE INVENTEE');
    await app.eraseAll();
    expect([app.store.getLocal('banque-attente'), app.ledger.pending]).toEqual([undefined, undefined]);
  });
});

describe('[niveau 3] #1099 · dans l’application web', () => {
  it('14. ce que l’APK lit arrive par la synchronisation, une fois comptabilisé par la banque', async () => {
    await ouvrir(false);
    await allerA('Import');
    expect(ici()).toContain('arrive ici par la synchronisation, une fois comptabilisé par la banque.');
  });
});
