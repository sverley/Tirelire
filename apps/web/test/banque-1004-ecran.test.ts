// @vitest-environment jsdom
/** Tests du codeur de #1004 : lire la banque depuis l'APK, l'application montée. Les numéros sont ceux du « Fait quand ». */
import { beforeEach, describe, expect, it } from 'vitest';
import { bankFileAccounts, bankReadingPlan, bankStatement, ecrireImport, ecrireLeProjet, ecritureImport, exampleLedger, LedgerStore, preparerReleve, readBankAccounts, type Operation } from '@tirelire/core';
import initSqlJs from 'sql.js';
import { allerA, app, attendre, cliquer, codeDeSecours, donnerLeCode, pause, presser, rendu, saisir, t, tous } from './ecran';
import { toutGarde } from './garde';
import {
  accepter, allerALaBanque, APP, banque, BanqueSimulee, bouton, champ, CODE, demander, donnerLeFichier, geste, ici, lien, lienDe, natifs, NOM, op, ouvertes, ouvrir, P,
  parLaPage, PEM, pret, rattacher, refuserDEcrire, renseigner, retenue, RETOUR, rouvrirLApplication,
} from './banque-1004';

const CORPS = PEM.split('\n').slice(1, -2);
const operations = () => app.store.load().operations.filter((o) => !o.deletedAt);
const jour = () => operations().filter((o) => o.accountId === P && o.origin === 'imported').map((o) => o.date).sort().at(-1)!;
/** Tout ce que l'appareil garde, déchiffré. */
const garde = () => JSON.stringify([toutGarde(), { ...localStorage }]);

describe('[niveau 4] #1004 · dans l’application web', () => {
  it('2. une phrase, ni bouton ni mise en place, et rien ne part ; l’écran, s’il s’ouvrait, ne dirait pas plus', async () => {
    await ouvrir(false);
    await allerA('Import');
    expect(ici()).toContain('L’application Android sait lire la banque. Ce qu’elle lit arrive ici par la synchronisation.');
    expect(tous('main button').map(t).filter((x) => /banque|place/i.test(x))).toEqual([]);
    app.go('bank');
    await rendu();
    expect(tous('main .card:not(.signal), main input, main .actions .btn')).toEqual([]);
    await expect(app.banque.lister('FR')).rejects.toThrow('rien n’est parti');
    expect(natifs).toEqual([]);
    expect(parLaPage).not.toHaveBeenCalled();
  });
});

describe('[niveau 4] #1004 · dans l’APK', () => {
  beforeEach(() => ouvrir());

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

  it('6. avant l’acceptation, l’avertissement et aucune requête possible ; elle se garde, et rien ne part de soi-même', async () => {
    await renseigner();
    for (const mot of ['api.enablebanking.com', 'Enable Banking et la banque le lisent', 'Aucune opération ne passe par un serveur de Tirelire', 'retour.invalid', 'sans un geste de vous']) expect(ici()).toContain(mot);
    expect(bouton('Voir les banques')).toBeUndefined();
    await expect(app.banque.lister('FR')).rejects.toThrow('rien n’est parti');
    await expect(app.banque.demanderLAccord({ name: NOM, country: 'FR' })).rejects.toThrow('rien n’est parti');
    await accepter();
    await rouvrirLApplication();
    await allerALaBanque();
    expect(bouton('Voir les banques')).toBeDefined();
    expect(natifs).toEqual([]);
  });

  it('7 à 10, 18. la liste filtrée, le départ, l’accord fini d’un geste ; l’appel d’Android, à cette adresse, sans redirection ni en-tête de présence', async () => {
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
    for (const a of natifs) {
      expect(new URL(a['url'] as string).origin).toBe('https://api.enablebanking.com');
      expect(a['disableRedirects']).toBe(true);
      expect(Object.keys(a['headers'] as object).filter((h) => !['authorization', 'content-type', 'user-agent'].includes(h))).toEqual([]);
    }
    expect(parLaPage).not.toHaveBeenCalled();
    // Android redonne le lien : rien ne se dit.
    await rouvrirLApplication();
    const vue = app.view;
    await lien(lienDe(banque.retour()));
    await pause();
    expect(app.view).toBe(vue);
    expect(app.banque.retour).toBeUndefined();
    expect(garde()).not.toContain(CODE);
  });

  it('9. verrouillée, rien ne paraît ; une adresse étrangère se dit et ne change rien ; à la main, l’adresse se colle', async () => {
    await renseigner();
    await accepter();
    await demander();
    const n = natifs.length;
    app.verrouillerPartout();
    await lien(lienDe(`${RETOUR}?state=autre&code=${CODE}`));
    await pause();
    expect(app.banque.retour).toBeUndefined();
    await donnerLeCode(codeDeSecours);
    await attendre(() => ici().includes('n’est pas celle de la demande en cours'), 'le refus');
    expect(app.banque.reglage!.request).toBeDefined();
    expect(natifs).toHaveLength(n);
    await cliquer('Fermer');
    await lien('tirelire://ailleurs?adresse=x');
    expect(app.banque.retour).toBeUndefined();
    await saisir(champ('Adresse de la page de retour'), banque.retour('error=access_denied'));
    await geste('Finir avec cette adresse', 'refusé ou abandonné');
    await saisir(champ('Adresse de la page de retour'), banque.retour());
    await geste('Finir avec cette adresse', 'a donné son accord');
  });

  it('11, 12, 20, 21. lire mène à l’aperçu, et rien ne s’écrit avant « Importer » ; l’APK importe ligne pour ligne ce que la ligne de commande importe ; relu, rien de nouveau', async () => {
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
    expect(ici()).toContain('Une opération pas encore comptabilisée');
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
    await geste('Lire la banque', 'Rien de nouveau');
    expect(bouton('Importer')).toBeUndefined();
    expect(operations()).toHaveLength(avant + 3);
    const { key } = app.banque.reglage!;
    const session = app.banque.reglage!.banks[0]!.sessionId;
    for (const secret of [key, session, CODE, ...banque.appels.map((a) => a.jeton)]) expect(document.documentElement.outerHTML).not.toContain(secret);
    const octets = Buffer.from(await app.exportBytes()).toString('latin1');
    for (const secret of [key, session, APP]) expect(octets).not.toContain(secret);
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

  it('13. arrêter, verrouiller, quitter l’écran ou tout effacer pendant une lecture : rien ne s’écrit, et ce qui est retiré ne revient pas', async () => {
    await pret();
    banque.comptes[0]!.operations = [op(jour(), '-12.00', 'NEUVE INVENTEE')];
    const avant = operations().length;
    const lancer = async () => {
      await allerA('Import');
      const lacher = retenue();
      await cliquer('Lire la banque');
      await attendre(() => ici().includes('Lecture de la banque en cours'), 'la lecture');
      return async () => {
        lacher();
        await pause(60);
        await rendu();
      };
    };
    let lacher = await lancer();
    await geste('Arrêter la lecture', 'Lecture arrêtée');
    await lacher();
    expect(ici()).not.toContain('Ce que la banque a donné');
    lacher = await lancer();
    app.verrouillerPartout();
    await lacher();
    await donnerLeCode(codeDeSecours);
    await attendre(() => ici().includes('Lecture arrêtée'), 'la lecture arrêtée au verrou');
    lacher = await lancer();
    await allerA('Plan');
    await lacher();
    expect(app.banque.aImporter).toBeUndefined();
    expect(app.banque.enCours).toBeUndefined();
    expect(operations()).toHaveLength(avant);
    lacher = await lancer();
    const n = natifs.length;
    await app.eraseAll();
    await lacher();
    await app.ecrireMaintenant();
    expect(natifs).toHaveLength(n);
    expect(app.banque.reglage).toBeUndefined();
    await rouvrirLApplication();
    expect(app.banque.reglage).toBeUndefined();
    expect(garde()).not.toContain(APP);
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

  it('16, 17. retirer confirme, demande la fin, efface même hors ligne ; ouvrir un fichier ou l’exemple garde la banque', async () => {
    await pret();
    await app.loadExample();
    expect(await app.importFile(await app.exportBytes())).toBe(true);
    expect(app.banque.reglage!.banks).toHaveLength(1);
    await allerALaBanque();
    window.confirm = () => false;
    await cliquer('Retirer cette banque');
    expect(app.banque.reglage!.banks).toHaveLength(1);
    window.confirm = () => true;
    await geste('Retirer cette banque', 'C’est effacé de cet appareil');
    expect(banque.appels.at(-1)!.method).toBe('DELETE');
    expect(app.banque.reglage).toMatchObject({ accepted: true, banks: [] });
    await demander();
    await lien(lienDe(banque.retour()));
    await attendre(() => ici().includes('Vous revenez de'), 'le retour');
    await geste('Finir l’accord', 'a donné son accord');
    banque.interception = () => 'coupe';
    await geste('Tout retirer', 'L’accord reste à retirer chez Enable Banking ou à la banque');
    expect(app.banque.reglage).toBeUndefined();
    await rouvrirLApplication();
    expect(app.banque.reglage).toBeUndefined();
    expect(garde()).not.toContain(APP);
  });

  it('13, 16. quitter le jeu pendant un retrait : la banque retirée ne revient pas', async () => {
    await pret();
    const premier = app.jeux[0]!.id;
    const lacher = retenue();
    await cliquer('Tout retirer');
    expect(app.banque.enCours).toBe('retrait');
    await app.creerJeu({ nom: 'Second', nomDuSeul: 'Premier' });
    lacher();
    await app.ouvrirJeu(premier);
    await rendu();
    expect(operations().length).toBeGreaterThan(0);
    expect(app.banque.reglage).toBeUndefined();
  });

  it('18. l’appel d’Android ne va qu’à Enable Banking, et une redirection est une erreur', async () => {
    const { appelDeLaBanque } = await import('../src/lib/appelDeLaBanque');
    for (const ailleurs of ['https://ailleurs.invalid/aspsps', 'http://api.enablebanking.com/aspsps', 'https://api.enablebanking.com.ailleurs.invalid/']) {
      await expect(appelDeLaBanque(ailleurs)).rejects.toThrow('n’est pas celle d’Enable Banking');
    }
    expect(natifs).toEqual([]);
    await renseigner();
    await accepter();
    banque.interception = () => new Response('{}', { status: 302, headers: { location: 'https://ailleurs.invalid/' } });
    await cliquer('Voir les banques');
    await attendre(() => !!document.querySelector('main [role="alert"]'), 'l’échec');
    expect(natifs).toHaveLength(1);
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
