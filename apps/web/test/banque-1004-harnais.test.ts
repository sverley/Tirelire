// @vitest-environment jsdom
// Harnais d'audit de #1004 : niveau 0, cité en entier par le registre (I7, docs/gardes.md), avec la page de retour
// (`banque-1004-retour-harnais.test.ts`). Tests du codeur retenus et complétés par l'auditeur ; hors registre, au niveau 2 :
// `banque-1004-regles-harnais.test.ts`. Les numéros sont ceux du « Fait quand ». Android et la banque sont simulés, tout y est inventé (D84).
import { beforeEach, describe, expect, it } from 'vitest';
import { allerA, app, attendre, cliquer, codeDeSecours, donnerLeCode, pause, rendu, saisir, t, tous } from './ecran';
import { toutGarde } from './garde';
import { accepter, allerALaBanque, APP, banque, bouton, champ, CODE, demander, geste, ici, lien, lienDe, natifs, NOM, op, ouvrir, P, parLaPage, PEM, pret, renseigner, retenue, RETOUR, rouvrirLApplication } from './banque-1004';

const operations = () => app.store.load().operations.filter((o) => !o.deletedAt);
const jour = () => operations().filter((o) => o.accountId === P && o.origin === 'imported').map((o) => o.date).sort().at(-1)!;
/** Tout ce que l'appareil garde, déchiffré. */
const garde = () => JSON.stringify([toutGarde(), { ...localStorage }]);

/** Un lien reçu, juste ou fabriqué, ne fait rien partir ; `seul` : le témoin rouge, un accord qui se finirait de lui-même. */
async function lienSansGeste(seul = false) {
  await renseigner();
  await accepter();
  await demander();
  const n = natifs.length;
  await lien(lienDe(banque.retour()));
  await attendre(() => ici().includes('Vous revenez de'), 'le retour');
  if (seul) await app.banque.finirLeRetour();
  await pause(60);
  expect(natifs).toHaveLength(n);
  expect(document.documentElement.outerHTML).not.toContain(CODE);
  expect(garde()).not.toContain(CODE);
}

async function changerLAdresse(adresse: string): Promise<void> {
  await geste('Modifier', 'Enregistrer ne fait rien partir');
  await saisir(champ('Adresse de retour'), adresse);
  await geste('Enregistrer', 'C’est enregistré.');
}

describe('[niveau 0] I7 · #1004 · dans l’application, rien ne part vers la banque sans l’acceptation ni un geste, ni ailleurs, et rien n’en reste', () => {
  it('2. une phrase, ni bouton ni mise en place, et rien ne part ; l’écran, s’il s’ouvrait, ne dirait pas plus', async () => {
    await ouvrir(false);
    await allerA('Import');
    expect(ici()).toContain('L’application Android sait lire la banque. Ce qu’elle lit arrive ici par la synchronisation, une fois comptabilisé par la banque.');
    expect(tous('main button').map(t).filter((x) => /banque|place/i.test(x))).toEqual([]);
    app.go('bank');
    await rendu();
    expect(tous('main .card:not(.signal), main input, main .actions .btn')).toEqual([]);
    await expect(app.banque.lister('FR')).rejects.toThrow('rien n’est parti');
    expect(natifs).toEqual([]);
    expect(parLaPage).not.toHaveBeenCalled();
  });

  describe('dans l’APK', () => {
    beforeEach(() => ouvrir());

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

    it('9, 19. un lien, même juste, ne fait rien partir sans geste, et le code ne se montre ni ne se garde', () => lienSansGeste());
    it.fails('témoin rouge · un accord qui se finit dès que le lien arrive', () => lienSansGeste(true));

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

    it('6. une adresse d’un autre site redemande l’acceptation, et rien ne part avant', async () => {
      await renseigner();
      await accepter();
      await changerLAdresse(`${RETOUR}/banque.html`); // le même site
      expect(app.banque.reglage?.accepted).toBe(true);
      await changerLAdresse('https://ailleurs.invalid/banque.html');
      expect(ici()).toContain('ailleurs.invalid, verra passer le code');
      expect(bouton('Voir les banques')).toBeUndefined();
      await expect(app.banque.lister('FR')).rejects.toThrow('rien n’est parti');
      expect(natifs).toHaveLength(0);
      await accepter();
      await geste('Voir les banques', 'Nom de la banque');
    });

    it('17. « Tout effacer » efface le retour qui attendait, à l’écran et en mémoire', async () => {
      await renseigner();
      await accepter();
      await demander();
      await lien(lienDe(banque.retour()));
      await attendre(() => ici().includes('Vous revenez de'), 'le retour');
      const n = natifs.length;
      await app.eraseAll();
      app.go('bank');
      await pause(60);
      expect(app.banque.retour).toBeUndefined();
      expect(ici()).not.toContain('Vous revenez de');
      expect(bouton('Finir l’accord')).toBeUndefined();
      await expect(app.banque.finirLeRetour()).rejects.toThrow('déjà servi');
      expect(natifs).toHaveLength(n);
    });

    it('6, 16. sans la nouvelle acceptation, « Tout retirer » efface tout, sans requête, et dit l’accord qui reste', async () => {
      await pret();
      await changerLAdresse('https://ailleurs.invalid/banque.html');
      const n = natifs.length;
      const demandes: string[] = [];
      window.confirm = (m) => !!demandes.push(m ?? '');
      await geste('Tout retirer', `L’accord reste à retirer chez Enable Banking ou à la banque (${NOM}).`);
      expect(demandes[0]).not.toContain('sera demandée');
      expect(natifs).toHaveLength(n);
      expect(app.banque.reglage).toBeUndefined();
      await rouvrirLApplication();
      await allerALaBanque();
      expect(ici()).toContain('Mettre en place');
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

    it('18, 20. chaque appel passe par Android, à cette adresse, sans redirection ni en-tête de présence ; ni la clé, ni un jeton, ni la session, ni le code ne paraissent ni ne sortent', async () => {
      await pret();
      banque.comptes[0]!.operations = [op(jour(), '-12.00', 'NEUVE INVENTEE')];
      await allerA('Import');
      await geste('Lire la banque', 'Ce que la banque a donné');
      expect(natifs.length).toBeGreaterThan(3);
      for (const a of natifs) {
        expect(new URL(a['url'] as string).origin).toBe('https://api.enablebanking.com');
        expect(a['disableRedirects']).toBe(true);
        expect(Object.keys(a['headers'] as object).filter((h) => !['authorization', 'content-type', 'user-agent'].includes(h))).toEqual([]);
      }
      expect(parLaPage).not.toHaveBeenCalled();
      const { key, banks } = app.banque.reglage!;
      const { sessionId } = banks[0]!;
      const secrets = [key, sessionId, CODE, ...PEM.split('\n').slice(1, -2), ...banque.appels.map((a) => a.jeton)];
      const montre = async (vue: () => Promise<unknown>) => {
        await vue();
        for (const s of secrets) expect(document.documentElement.outerHTML).not.toContain(s);
      };
      await montre(async () => undefined);
      await montre(async () => {
        await allerA('Plan');
        await allerALaBanque();
      });
      await montre(() => cliquer('Modifier'));
      // Un refus qui cite le jeton et la session ne les redit pas.
      banque.interception = (a) => new Response(JSON.stringify({ error: sessionId, message: `${a.jeton} ${sessionId}` }), { status: 400 });
      await cliquer('Annuler');
      await cliquer('Voir les banques');
      await attendre(() => !!document.querySelector('main [role="alert"]'), 'le refus');
      await montre(async () => undefined);
      const octets = Buffer.from(await app.exportBytes()).toString('latin1');
      for (const s of [key, sessionId, CODE, APP]) expect(octets).not.toContain(s);
    });
  });
});
