// @vitest-environment jsdom
/**
 * Harnais d'audit de #614, second fichier, hors registre : ce que l'écran « Copilote » montre et garde.
 * Composé des tests du codeur, complétés. Les numéros sont ceux du « Fait quand ».
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { allerA, app, attendre, cliquer, ecran, pause, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { accepter, ADRESSE, APPELEE, bouton, champ, CLE, envois, garde, geste, ici, leServiceRepond, ouvrir, PRET, refuserDEcrire, renseigner, reponse } from './copilote-614';

beforeEach(ouvrir);

describe('[niveau 2] #614 · l’écran Copilote', () => {
  it('[niveau 3] 1, 16. en dernier dans Plus, avancé et facultatif ; sans réglage, l’écran dit ce que c’est ; aucun autre ne le nomme', async () => {
    for (const onglet of ['Plan', 'Opérations', 'Import', 'Bilan']) {
      await allerA(onglet);
      expect(ici()).not.toMatch(/copilote/i);
    }
    await ecran('Réglages');
    expect(ici()).not.toMatch(/copilote/i);
    await allerA('Plus');
    expect(t(tous('main .card button.row').at(-1))).toMatch(/^Copilote.*Avancé et facultatif/);
    await cliquer('Copilote');
    expect(ici()).toMatch(/Tirelire fait tout sans lui/);
    expect(ici()).not.toMatch(/viendra ensuite|conversation/); // #616 : la phrase d'attente a disparu, et rien ne mène à la conversation
    expect(bouton('Essayer') ?? bouton('Retirer') ?? bouton('Accepter')).toBeUndefined();
  });

  it('3. une adresse refusée garde la saisie et n’écrit rien', async () => {
    await ecran('Copilote');
    await saisir(champ(0), 'http://service.exemple.fr/v1');
    await saisir(champ(2), CLE);
    await geste('Enregistrer', 'Rien n\'a été enregistré');
    expect(champ(0).value).toBe('http://service.exemple.fr/v1');
    expect(champ(2).value).toBe(CLE);
    expect(app.copilote).toBeUndefined();
    await app.ecrireMaintenant();
    expect(await garde()).not.toContain('service.exemple');
  });

  it('5, 7, 12. rechargée, l’application retrouve le réglage et l’accord ; importer un fichier ou charger l’exemple les garde, changer le modèle aussi', async () => {
    await renseigner();
    expect(champ(2).value).toBe('');
    expect(ici()).toContain('Une clé est enregistrée');
    expect(ici()).toContain(APPELEE);
    expect(bouton('Essayer')).toBeUndefined();
    await rouvrirLApplication();
    await ecran('Copilote');
    expect(bouton('Essayer')).toBeUndefined();
    expect(t(bouton('Accepter'))).toContain('service.exemple.fr');
    await accepter();
    await rouvrirLApplication();
    await ecran('Copilote');
    expect(ici()).toContain('Vous avez accepté');
    expect(bouton('Essayer')).toBeDefined();
    await app.loadExample();
    expect(app.copilote).toMatchObject({ address: ADRESSE, key: CLE, accepted: APPELEE });
    expect(await app.importFile(await app.exportBytes())).toBe(true);
    await ecran('Copilote');
    await saisir(champ(1), 'modele-2');
    await geste('Enregistrer', 'Réglage enregistré.');
    expect(app.copilote).toEqual({ address: ADRESSE, model: 'modele-2', key: CLE, accepted: APPELEE });
  });

  it('8, 10, 11. l’essai : une requête ; son résultat s’efface quand le réglage change ; manqué, il ne défait rien', async () => {
    await renseigner();
    await accepter();
    await geste('Essayer', 'Le copilote est prêt.');
    expect(envois.map((e) => e.url)).toEqual([APPELEE]);
    await saisir(champ(1), 'm');
    expect(bouton('essai')).toBeUndefined();
    await geste('Enregistrer', 'Réglage enregistré.');
    expect(ici()).not.toContain('Le copilote est prêt.');
    leServiceRepond(reponse({ error: { message: 'clé <img src=x> refusée' } }, 401));
    await geste('Essayer', 'La clé manque ou est refusée');
    expect(ici()).toContain('clé <img src=x> refusée');
    expect(document.querySelector('main img')).toBeNull();
    expect(app.copilote).toMatchObject({ key: CLE, accepted: APPELEE });
    leServiceRepond(() => Promise.reject(new TypeError('Failed to fetch')));
    await geste('Refaire', 'Aucune réponse lisible.');
    expect(ici()).toContain(location.origin);
    expect(bouton('Copier')).toBeDefined();
  });

  it('10. la permission d’accéder à la machine, refusée au navigateur : l’écran dit où la rendre ; illisible, rien n’est affirmé', async () => {
    await renseigner('http://localhost:11434/v1', '');
    await accepter();
    leServiceRepond(() => Promise.reject(new TypeError('Failed to fetch')));
    await geste('Essayer', 'Aucune réponse lisible.');
    const query = async ({ name }: { name: string }) => {
      if (name !== 'loopback-network') throw new TypeError('permission inconnue');
      return { state: 'denied' };
    };
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query } });
    try {
      await geste('Refaire', 'dans les réglages du site');
      expect(ici()).not.toContain('Aucune réponse lisible.');
    } finally {
      Reflect.deleteProperty(navigator, 'permissions');
    }
  });

  it('9. arrêter, quitter, enregistrer, retirer ou perdre la main interrompt ; une réponse tardive ne change rien ; pas de second essai', async () => {
    let finir: Array<(r: Response) => void> = [];
    const lancer = async () => {
      finir = [];
      envois.length = 0;
      leServiceRepond(() => new Promise((f) => void finir.push(f)));
      expect(await cliquer('Essayer')).toBe(true);
      expect(ici()).toContain('Essai en cours');
      expect(bouton('Essayer')).toBeUndefined();
      expect(envois).toHaveLength(1);
    };
    const tardive = async () => {
      expect(envois[0]!.init.signal!.aborted).toBe(true);
      finir[0]!(await PRET());
      await pause();
      await rendu();
      expect(ici()).not.toContain('Le copilote est prêt.');
    };
    await renseigner();
    await accepter();
    await lancer();
    await cliquer('Arrêter');
    await tardive();
    await lancer();
    await allerA('Plan');
    await tardive();
    await ecran('Copilote');
    await lancer();
    await saisir(champ(1), 'm');
    await geste('Enregistrer', 'Réglage enregistré.');
    await tardive();
    await lancer();
    await geste('Retirer', 'Copilote retiré');
    await tardive();
    await renseigner();
    await accepter();
    await lancer();
    await (app as unknown as { perdreLaMain(): Promise<void> }).perdreLaMain();
    await rendu();
    await tardive();
  });

  it('14. le navigateur refuse d’enregistrer, puis d’effacer : l’écran le dit, et dit que c’est fait quand ça l’est', async () => {
    refuserDEcrire(true);
    await ecran('Copilote');
    await saisir(champ(0), ADRESSE);
    await saisir(champ(2), CLE);
    await geste('Enregistrer', 'refuse d’enregistrer ce réglage');
    expect(ici()).not.toContain('Réglage enregistré.');
    refuserDEcrire(false);
    expect(await app.ecrireMaintenant()).toBe(true);
    await attendre(() => ici().includes('Réglage enregistré.'));
    refuserDEcrire(true);
    await geste('Retirer', 'refuse d’effacer');
    expect(ici()).not.toContain('Copilote retiré');
    refuserDEcrire(false);
    await app.ecrireMaintenant();
    await attendre(() => ici().includes('Copilote retiré'));
    expect(await garde()).not.toContain(CLE);
  });
});
