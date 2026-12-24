// @vitest-environment jsdom
/**
 * Changer la clé, chacun de son côté : qui prend une autre clé dit qui réinviter (#781). L'application est B,
 * montée sans navigateur ; A et C sont des instances du cœur, au relais en mémoire. Données inventées (D84).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changeDatasetKey, createInvitation, joinThroughRelay, KEY_REPLACED_NOTICE, KEY_REPLACEMENT_WARNING, readInvitation, setRelayAddress, type LedgerStore } from '@tirelire/core';
import { app, attendre, ecran, ouvrirLApplication, rendu } from './ecran';
import { categorie, deuxJeux, ouvrir, page, presser } from './jeuxDEssai';
import { ecrire, lignes, neuf, RELAIS, relais, sync } from './salonDEssai';

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await ouvrirLApplication();
});

const rejoint = (s: LedgerStore, texte: string) => {
  const i = readInvitation(texte);
  joinThroughRelay(s, { ...i, relay: i.relay! });
};

/** B (l'application) dans le jeu de A, puis A change sa clé. */
async function chacunLaSienne() {
  const a = await neuf('a');
  ecrire(a, 'chez-a');
  createInvitation(a);
  const { setRelayAddress } = await import('@tirelire/core');
  setRelayAddress(a, RELAIS.url);
  await sync(a);
  await recevoir(createInvitation(a), 'Rejoindre');
  changeDatasetKey(a);
  await sync(a);
  return a;
}

async function recevoir(texte: string, bouton: string) {
  await ecran('Synchronisation');
  app.invitationRecue = texte;
  await rendu();
  const avant = page();
  await presser(bouton);
  await attendre(() => app.invitationRecue === '', 'l’invitation prise');
  return avant;
}
const dit = () => page().includes(KEY_REPLACED_NOTICE);

describe('[niveau 4] #781 · prendre une autre clé', () => {
  it.each(['Rejoindre', 'Rejoindre sans relais'])('1, 2, 4 · dit avant et après « %s », jusqu’à « J’ai vu »', async (bouton) => {
    const a = await chacunLaSienne();
    expect(dit()).toBe(false);
    const avant = await recevoir(createInvitation(a), bouton);
    expect(avant).toContain(KEY_REPLACEMENT_WARNING);
    await attendre(dit, 'le message');
    await ecran('Jeux de données');
    await ecran('Synchronisation');
    expect(dit()).toBe(true);
    // La même clé : rien ne s'ajoute avant, et le message déjà là reste.
    app.invitationRecue = createInvitation(a);
    await rendu();
    expect(page()).not.toContain(KEY_REPLACEMENT_WARNING);
    app.invitationRecue = '';
    await presser('J’ai vu');
    expect(dit()).toBe(false);
  });

  it('2 · même si l’échange qui suit échoue', async () => {
    const a = await chacunLaSienne();
    const texte = createInvitation(a);
    relais.muet = true;
    await recevoir(texte, 'Rejoindre');
    await attendre(() => page().includes('n\'a pas pu se synchroniser'), 'l’échec');
    expect(dit()).toBe(true);
  });

  it('5 · la clé prise ne valait plus : le message s’en va', async () => {
    const a = await chacunLaSienne();
    const vieille = createInvitation(a);
    changeDatasetKey(a);
    await sync(a);
    await recevoir(vieille, 'Rejoindre');
    await attendre(() => app.cleRemplacee, 'le remplacement appris');
    await rendu();
    expect([dit(), app.autreClePrise]).toEqual([false, false]);
    // Sa clé sue remplacée : la suivante n'ajoute rien, ni avant ni après.
    const avant = await recevoir(createInvitation(a), 'Rejoindre');
    expect([avant.includes(KEY_REPLACEMENT_WARNING), dit()]).toEqual([false, false]);
  });

  it('3 · un autre jeu tenu à côté : le message se montre dans ce jeu-là seulement', async () => {
    const a = await neuf('a');
    ecrire(a, 'chez-a');
    createInvitation(a);
    categorie('foyer');
    setRelayAddress(a, RELAIS.url);
    await sync(a);
    await deuxJeux();
    await recevoir(createInvitation(a), 'Rejoindre sans relais');
    const duJeu = app.jeu;
    expect(duJeu).not.toBe('premier');
    await ouvrir('premier');
    changeDatasetKey(a);
    const avant = await recevoir(createInvitation(a), 'Rejoindre');
    expect(avant).not.toContain(KEY_REPLACEMENT_WARNING);
    await attendre(() => app.jeu === duJeu && app.autreClePrise, 'le jeu à côté');
    await ecran('Synchronisation');
    expect(dit()).toBe(true);
    await ouvrir('premier');
    await ecran('Synchronisation');
    expect(dit()).toBe(false);
    await ouvrir(duJeu);
    await ecran('Synchronisation');
    expect(dit()).toBe(true);
  });

  it('6, 8 · C, seule avec la clé de B, revient une fois réinvitée ; rien ne part dans le salon quitté', async () => {
    const a = await chacunLaSienne();
    // B change aussi la clé, et invite C avec la sienne.
    app.changerLaCle();
    await app.prevenirDuChangement();
    await ecran('Synchronisation');
    const c = await neuf('c');
    setRelayAddress(app.store, RELAIS.url);
    rejoint(c, app.inviter());
    const salonDeB = [...relais.salons.keys()].length;
    ecrire(c, 'ecrit-seule');
    // B rejoint A.
    await recevoir(createInvitation(a), 'Rejoindre sans relais');
    await sync(c);
    const deposes = relais.depots.length;
    expect(salonDeB).toBeGreaterThan(0);
    expect(relais.depots.length).toBe(deposes);
    // B réinvite C.
    setRelayAddress(app.store, RELAIS.url);
    rejoint(c, app.inviter());
    for (let i = 0; i < 3; i++) for (const s of [c, app.store, a]) await sync(s);
    expect(lignes(a).some((l) => l.id === 'ecrit-seule')).toBe(true);
    expect(lignes(c)).toEqual(lignes(a));
    expect(lignes(app.store)).toEqual(lignes(a));
  });
});
