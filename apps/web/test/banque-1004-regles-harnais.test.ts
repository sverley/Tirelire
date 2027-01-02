// @vitest-environment jsdom
// Harnais d'audit de #1004, hors registre : l'écran « Lire la banque » et l'aperçu, l'application montée comme dans l'APK.
// Tests du codeur retenus par l'auditeur ; au registre, sous I7 : `banque-1004-harnais.test.ts`. Numéros : ceux du « Fait quand ».
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bankFileAccounts, bankReadingPlan, bankStatement, ecrireImport, ecrireLeProjet, ecritureImport, exampleLedger, LedgerStore, preparerReleve, readBankAccounts, type BankName, type Operation } from '@tirelire/core';
import initSqlJs from 'sql.js';
import { allerA, app, attendre, cliquer, pause, rendu, saisir, t, tous } from './ecran';
import { toutGarde } from './garde';
import { adresseDuLien } from '../src/lib/pageDeRetour';
import { accepter, APP, banque, BanqueSimulee, bouton, champ, CODE, donnerLeFichier, geste, ici, lien, lienDe, natifs, NOM, op, ouvertes, ouvrir, P, PEM, pret, rattacher, refuserDEcrire, renseigner, RETOUR, rouvrirLApplication } from './banque-1004';

const CORPS = PEM.split('\n').slice(1, -2);
const operations = () => app.store.load().operations.filter((o) => !o.deletedAt);
const jour = () => operations().filter((o) => o.accountId === P && o.origin === 'imported').map((o) => o.date).sort().at(-1)!;
/** Tout ce que l'appareil garde, déchiffré. */
const garde = () => JSON.stringify([toutGarde(), { ...localStorage }]);

const AUTRE: BankName = { name: 'Autre banque', country: 'FR' };
const accords = () => app.banque.reglage?.banks.map((b) => b.name) ?? [];
async function demanderA(nom: string): Promise<string> {
  await geste('Voir les banques', 'Nom de la banque');
  await geste(nom, 'Avant d’aller chez');
  await geste('Aller chez', 's’est ouverte dans votre navigateur');
  return lienDe(banque.retour());
}
async function finir(l: string): Promise<void> {
  await lien(l);
  await attendre(() => ici().includes('Vous revenez de'), 'le retour');
  await geste('Finir l’accord', 'a donné son accord');
}

describe('[niveau 2] #1004 · dans l’APK', () => {
  beforeEach(() => ouvrir());
  afterEach(() => vi.unstubAllGlobals());

  it('1, 3 à 5. deux gestes depuis l’accueil ; les étapes ; la clé refusée se dit, gardée ne se remontre pas', async () => {
    await allerA('Import');
    expect(t(tous('main label.btn')[0])).toContain('Choisir un fichier');
    expect(ici()).toMatch(/avancée et facultative/);
    await cliquer('Mettre en place');
    for (const mot of ['enablebanking.com', 'Production', '.pem', 'liez vos comptes', 'description', 'adresse électronique', 'confidentialité', 'conditions', 'Restriction of Use', 'personnel et non commercial', 'Cette version n’en propose aucune', 'verra passer le code']) expect(ici()).toContain(mot);
    await donnerLeFichier('rien d’une clé');
    expect(ici()).toContain('n’est pas une clé privée RSA lisible');
    await donnerLeFichier(PEM, `${APP} (1).pem`);
    expect(champ('Identifiant').value).toBe(APP);
    await saisir(champ('Adresse de retour'), 'http://retour.invalid/');
    await geste('Enregistrer', 'L’adresse de retour commence par https://');
    await saisir(champ('Adresse de retour'), RETOUR);
    expect(ici()).toContain(RETOUR);
    await saisir(champ('Identifiant'), 'autre');
    await geste('Enregistrer', '36 caractères');
    await saisir(champ('Identifiant'), APP);
    await geste('Enregistrer', 'Vous pouvez supprimer le fichier .pem');
    expect(natifs).toEqual([]);
    for (const l of CORPS) expect(document.documentElement.outerHTML).not.toContain(l);
  });

  it('7 à 10. la liste filtrée, le départ, l’accord fini d’un geste ; fermée entre-temps, la demande attend ; le même lien redonné ne dit rien', async () => {
    banque.comptes.push({ hash: 'h-usd', iban: 'FR02', currency: 'USD', name: 'Compte en dollars', operations: [] });
    await renseigner();
    await accepter();
    expect(champ('Pays').value).toBe('FR');
    await geste('Voir les banques', 'Nom de la banque');
    await saisir(champ('Nom de la banque'), 'INVENTEE');
    expect(t(document.querySelector('[data-banques]'))).toContain(NOM);
    await saisir(champ('Nom de la banque'), 'zzz');
    expect(ici()).toContain('Aucune banque de ce nom');
    await saisir(champ('Nom de la banque'), '');
    await geste(NOM, '« Revenir dans Tirelire » vous ramènera ici');
    expect(ouvertes).toEqual([]);
    await geste('Aller chez', 's’est ouverte dans votre navigateur');
    expect(ouvertes).toEqual(['https://banque.invalid/accord?id=1']);

    // Android a fermé l'application : la demande attend.
    await rouvrirLApplication();
    await lien(lienDe(banque.retour()));
    await attendre(() => ici().includes('Vous revenez de'), 'le retour');
    expect(document.documentElement.outerHTML).not.toContain(CODE);
    const n = natifs.length;
    await pause();
    expect(natifs).toHaveLength(n);
    await geste('Finir l’accord', 'a donné son accord');
    expect(ici()).toContain('Ce compte est en USD');
    await rattacher(P);
    // Android redonne le lien : rien ne se dit.
    await rouvrirLApplication();
    const vue = app.view;
    await lien(lienDe(banque.retour()));
    await pause();
    expect(app.view).toBe(vue);
    expect(app.banque.retour).toBeUndefined();
  });

  it('9. deux accords, l’application rouverte : ni le premier lien ni le second ne disent ni ne font rien', async () => {
    await renseigner();
    await accepter();
    const premier = await demanderA(NOM);
    await finir(premier);
    const second = await demanderA(AUTRE.name);
    await finir(second);
    expect(accords()).toEqual([NOM, AUTRE.name]);
    const n = natifs.length;
    for (const l of [premier, second]) {
      await rouvrirLApplication();
      const vue = app.view;
      await lien(l);
      await pause(60);
      expect(app.view).toBe(vue);
      expect(app.banque.retour).toBeUndefined();
    }
    expect(natifs).toHaveLength(n);
    expect(JSON.stringify(toutGarde())).not.toContain('retour.invalid/tirelire?state');
  });

  it('9. se lit sur une WebView dont `URL` ne voit pas d’hôte dans `tirelire://`', () => {
    const adresse = `${RETOUR}?state=a%20b&code=c+d#x`;
    vi.stubGlobal('URL', class { hostname = ''; pathname = '//banque'; protocol = 'tirelire:'; });
    expect(adresseDuLien(lienDe(adresse))).toBe(adresse);
    expect(adresseDuLien('tirelire://banque')).toBe('');
    for (const l of ['tirelire://banques?adresse=x', 'tirelire://autre?adresse=x', 'tirelire:banque?adresse=x', `https://banque?adresse=x`, '']) expect(adresseDuLien(l), l).toBeUndefined();
  });

  it('16. retirer une banque laisse le retour d’une autre ; retirer celle du retour l’efface', async () => {
    await pret();
    const autre = await demanderA(AUTRE.name);
    await lien(autre);
    await attendre(() => ici().includes(`Vous revenez de ${AUTRE.name}`), 'le retour');
    await geste('Retirer cette banque', 'C’est effacé de cet appareil');
    expect(accords()).toEqual([]);
    expect(ici()).toContain(`Vous revenez de ${AUTRE.name}`);
    await geste('Abandonner', 'C’est effacé de cet appareil');
    expect(app.banque.retour).toBeUndefined();
    await rouvrirLApplication();
    await lien(autre);
    await pause(60);
    expect(app.banque.retour).toBeUndefined();
  });

  it('11, 12, 21. lire mène à l’aperçu, et rien ne s’écrit avant « Importer » ; l’APK importe ligne pour ligne ce que la ligne de commande importe ; relu, rien de nouveau', async () => {
    await pret();
    const d = jour();
    banque.comptes[0]!.operations = [
      op(d, '-41.20', ['CARTE LIBRAIRIE', 'INVENTEE'], { creditor: { name: 'Librairie Étoilée' } }), op(d, '-3.50', 'CAFE INVENTE'), op(d, '-3.50', 'CAFE INVENTE'),
      op(d, '-9.99', 'A VENIR', { status: 'PDNG' }), op(d, '-1.00', 'ILLISIBLE', { transaction_date: '2026-02-31' }),
    ];
    const avant = operations().length;
    await allerA('Import');
    await geste('Lire la banque', 'Ce que la banque a donné');
    expect(ici()).toContain('Date illisible');
    expect(ici()).toContain('Une opération est en attente à la banque');
    expect(ici()).toMatch(/Lu depuis le/);
    expect(operations()).toHaveLength(avant);
    await allerA('Plan');
    await allerA('Import');
    expect(ici()).not.toContain('Ce que la banque a donné');
    await geste('Lire la banque', 'Ce que la banque a donné');
    await geste('Importer 3', 'Import terminé');
    expect(operations()).toHaveLength(avant + 3);

    // La même réponse, par les fonctions que la ligne de commande joue, sur un même fichier.
    const temoin = await LedgerStore.create({ sqlJs: await initSqlJs() });
    ecrireLeProjet(temoin, exampleLedger());
    temoin.setLocal('banque', app.store.getLocal('banque')!);
    const l = temoin.load();
    const { reading } = await readBankAccounts(temoin, bankReadingPlan(temoin, l, '2026-09-20', Date.now()), { fetch: banque.fetch });
    const { lecture, accounts } = bankStatement(reading.accounts);
    const comptes = bankFileAccounts(temoin, l, accounts);
    const p = preparerReleve(l, { ofx: lecture, comptes });
    if (!p.ok) throw new Error(p.message);
    ecrireImport(temoin, ecritureImport(l, { prep: p.prep, decisions: p.decisions, comptes, remember: {} }));
    const lignes = (ops: Operation[]) => [...ops].sort((a, b) => a.id.localeCompare(b.id));
    expect(lignes(operations())).toEqual(lignes(temoin.load().operations));

    await cliquer('Importer un autre fichier');
    await geste('Lire la banque', 'Il n’y a rien à importer pour l’instant');
    expect(bouton('Importer')).toBeUndefined();
    expect(operations()).toHaveLength(avant + 3);
  });

  it('12, 15. la banque refuse de remonter ; un compte manque et l’autre s’importe ; l’accord fini se dit, avec l’import de fichier', async () => {
    banque.comptes.push({ hash: 'h-2', iban: 'FR02', name: 'Second', operations: [] });
    await pret();
    const autre = app.ledger.accounts.find((a) => a.id !== P && !a.deletedAt)!.id;
    await saisir(champ('Second'), P);
    expect(ici()).toContain('deux comptes de la banque ne se rattachent pas au même');
    expect(champ('Second').value).not.toBe(P);
    await saisir(champ('Second'), autre);
    await attendre(() => !!app.banque.reglage!.banks[0]!.links['h-2'], 'le second lien');
    const d = jour();
    banque.comptes[0]!.operations = [op(d, '-12.00', 'NEUVE INVENTEE')];
    banque.plusLoin = d;
    banque.interception = (a) => (a.chemin.includes('-1/') ? BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429) : undefined);
    await allerA('Import');
    await geste('Lire la banque', 'Ce que la banque a donné');
    expect(ici()).toContain('La banque a refusé de remonter');
    expect(ici()).toContain('cette limite est atteinte');
    await geste('Importer 1', 'Import terminé');
    for (const s of banque.sessions.values()) s.vivante = false;
    delete banque.interception;
    await cliquer('Importer un autre fichier');
    await geste('Lire la banque', 'L’accord donné à cette banque est fini');
    expect(ici()).toContain('Choisir un fichier…');
    await cliquer('Banques et accords');
    expect(ici()).toContain('Votre accord est fini');
  });

  it('14. la fin de l’accord se dit sans requête, se prévient à quatorze jours, et se renouvelle sans refaire les liens', async () => {
    await pret();
    const s = app.banque.reglage!;
    const n = natifs.length;
    const finir = async (jours: number) => {
      app.store.setLocal('banque', JSON.stringify({ ...s, banks: [{ ...s.banks[0]!, validUntil: new Date(Date.now() + jours * 86_400_000).toISOString() }] }));
      await app.garderLaBanque();
      await rendu();
    };
    await finir(15);
    expect(ici()).toContain('Votre accord vaut jusqu’au');
    await finir(14);
    expect(ici()).toContain('Votre accord finit bientôt');
    expect(natifs).toHaveLength(n);
    await cliquer('Renouveler l’accord');
    await geste('Aller chez', 's’est ouverte');
    await lien(lienDe(banque.retour()));
    await attendre(() => ici().includes('Vous revenez de'), 'le retour');
    await geste('Finir l’accord', 'a donné son accord');
    expect(app.banque.reglage!.banks).toHaveLength(1);
    expect(app.banque.reglage!.banks[0]!.links).toEqual({ 'h-courant': P });
  });

  it('8, 20. l’appareil refuse d’enregistrer : la page de la banque ne s’ouvre pas, et cela se dit', async () => {
    await renseigner();
    await accepter();
    await geste('Voir les banques', 'Nom de la banque');
    await geste(NOM, 'Avant d’aller chez');
    refuserDEcrire(true);
    await geste('Aller chez', 'refuse d’enregistrer');
    expect(ouvertes).toEqual([]);
    refuserDEcrire(false);
  });
});
