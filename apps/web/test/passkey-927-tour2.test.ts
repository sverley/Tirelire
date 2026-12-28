// @vitest-environment jsdom
/** Tests du codeur de #927, second tour : ce qui reste autour des jeux créés pour une entrée échouée, et de la page verrouillée. Données inventées (D84). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, attendre, ouvrirLApplication, pause, rendu } from './ecran';
import { presser } from './groupeDEssai';
import { categorie, retenu } from './jeuxDEssai';
import { ailleurs, arrivee, finie, leCodeDIci, parSynchronisation, passkeyDAilleurs, protege, versLaPasskey } from './passkey927';
import { chaqueTestSurUnAppareilNeuf, taper } from './protectionDEssai';
import { lignes, relais } from './salonDEssai';
import { remettreLHeure } from './verrouillerDEssai';

vi.setConfig({ testTimeout: 60_000 });
chaqueTestSurUnAppareilNeuf();
afterEach(remettreLHeure);
beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

/** Le relais refuse le dépôt : l'entrée échoue après avoir commencé. */
async function echouer(faire: () => Promise<unknown>) {
  relais.accepte = 0;
  await faire();
  await finie();
  relais.accepte = Infinity;
}
/** Écrit dans ce jeu, puis revient à celui d'avant. */
async function ecrireDans(id: string, quoi: string) {
  const ici = app.jeu;
  await app.ouvrirJeu(id);
  await retenu();
  categorie(quoi);
  await app.ecrireMaintenant();
  await app.ouvrirJeu(ici);
  await retenu();
  await rendu();
}

describe('[niveau 4] #927 · second tour', () => {
  it('8 · le jeu créé pour une entrée échouée, où l’on n’a rien écrit, s’en va quand on ferme l’écran', async () => {
    await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await protege();
    await echouer(parSynchronisation);
    expect(app.jeux).toHaveLength(2);
    await presser('Continuer');
    await attendre(() => !app.arrivee.occupe, 'la fermeture');
    expect(app.jeux).toHaveLength(1);
  });

  it('8, 9, 11 · écrit dans deux jeux commencés l’un après l’autre : tous deux restent, le jeu trouvé arrive dans un troisième, et il n’en reste aucun de vide', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await protege();
    const connus = [app.jeu];
    await echouer(parSynchronisation);
    for (const quoi of ['un', 'deux']) {
      const neuf = app.jeux.find((j) => !connus.includes(j.id))!.id;
      connus.push(neuf);
      await ecrireDans(neuf, quoi);
      if (quoi === 'un') await echouer(() => presser('Réessayer'));
    }
    // Un essai de plus manque : le jeu neuf qu'il a commencé, resté vierge, est celui où l'on entre ensuite.
    await echouer(() => presser('Réessayer'));
    expect(app.jeux).toHaveLength(4);
    await presser('Réessayer');
    await finie();
    const arrive = app.jeuTenu(a.datasetId)!.id;
    await presser('Continuer');
    await attendre(() => !app.arrivee.occupe, 'la fermeture');
    expect(app.jeux.map((j) => j.id).sort()).toEqual([...connus, arrive].sort());
    for (const [id, quoi] of [[connus[1]!, 'un'], [connus[2]!, 'deux']] as const) {
      expect(await app.ouvrirJeu(id)).toBe(true);
      await retenu();
      expect(app.ledger.categories.map((c) => c.id)).toContain(quoi);
    }
    await app.ouvrirJeu(arrive);
    await retenu();
    expect(lignes(app.store)).toEqual(lignes(a));
  });

  it('1, 11 · verrouillée pendant la fenêtre de la passkey : une fois la page ouverte, redonner la passkey fait arriver le jeu', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await protege();
    await versLaPasskey();
    const vrai = navigator.credentials.get.bind(navigator.credentials);
    let rendre!: () => void;
    const rendue = new Promise<void>((suite) => (rendre = suite));
    navigator.credentials.get = async (o) => rendue.then(() => vrai(o));
    await presser('Donner ma passkey');
    app.verrouiller({ quoi: 'demande' });
    rendre();
    await pause(100);
    expect(app.arrivee.etape).toBe('interrompue');
    await taper(leCodeDIci);
    await presser('Reprendre avec ma passkey');
    await attendre(() => app.arrivee.etape === 'fait' && !app.arrivee.occupe, 'l’arrivée');
    expect(app.jeuTenu(a.datasetId)).toBeDefined();
  });

  it('12 · un jeu déjà tenu : l’écran ne le dit qu’une fois', async () => {
    await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await protege();
    await parSynchronisation();
    await presser('Continuer');
    await parSynchronisation();
    expect(arrivee().match(/rien ne change/g)).toHaveLength(1);
  });
});
