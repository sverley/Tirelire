// @vitest-environment jsdom
// Harnais d'audit de #781, hors registre : l'écran Synchronisation. L'application est B, montée sans navigateur ; A et C sont
// des instances du cœur, au relais en mémoire. Données inventées (D84). La ligne de commande (point 7) :
// `packages/core/test/reinviter-781-harnais.test.ts`.
/**
 * Ce que #925 (point 23) en fait : une clé se change en radiant, ceux qui restent la reçoivent sans geste, et plus aucun texte
 * ne dit de réinviter les autres. Restent à dire ceux que le groupe a perdus de vue, par leurs noms, jusqu'à « J'ai vu ».
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { inviteThroughRelay, KEY_REPLACED_NOTICE, KEY_REPLACEMENT_WARNING, memberList, pendingKeyNotices, relayRoom, removeMembers, type LedgerStore } from '@tirelire/core';
import { app, attendre, ecran, ouvrirLApplication, rendu, rouvrirLApplication } from './ecran';
import { vienne } from './groupeDEssai';
import { deuxJeux, ouvrir, page, presser } from './jeuxDEssai';
import { approuverQuandIlVient, commencer, deposes, ecrire, faireEntrer, lignes, neuf, RELAIS, sync } from './salonDEssai';

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await ouvrirLApplication();
});

const radier = (par: LedgerStore, nom: string) => removeMembers(par, [memberList(par)!.members.find((m) => m.name === nom)!.id]);
const inviter = (a: LedgerStore) => inviteThroughRelay(a, RELAIS.url, { kind: 'appareil', name: 'Ordinateur' });

/** B (l'application) dans le groupe de A, puis radié. `avecC` : B y avait fait entrer C, que A ne connaît pas. */
async function radiee(avecC = false) {
  const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
  ecrire(a, 'chez-a');
  await inviter(a);
  await faireEntrer(a, app.store, 'Téléphone');
  const c = await neuf('cccccccccccc');
  if (avecC) await faireEntrer(app.store, c, 'Tablette');
  radier(a, 'Téléphone');
  await sync(a);
  await sync(app.store).catch(() => undefined);
  app.reload();
  await ecran('Synchronisation');
  await attendre(() => app.groupe.standing?.status === 'removed', 'la radiation');
  return { a, c };
}
async function rejoindre(a: LedgerStore) {
  app.invitationRecue = await inviter(a);
  await rendu();
  const avant = page();
  await presser('Rejoindre');
  await approuverQuandIlVient(a);
  await vienne('Relié avec Ordinateur');
  return avant;
}
const nommee = () => page().includes('« Tablette » : à approuver de nouveau');

describe('[niveau 2] #781 · prendre une autre clé', () => {
  it('1, 2, 4 · aucun texte ne dit de réinviter les autres, ni avant ni après (#925, point 23)', async () => {
    const { a } = await radiee();
    const avant = await rejoindre(a);
    for (const p of [avant, page()]) expect([p.includes(KEY_REPLACEMENT_WARNING), p.includes(KEY_REPLACED_NOTICE), /réinvite|Changer la clé/i.test(p)]).toEqual([false, false, false]);
    expect(app.aReapprouver).toEqual([]);
  }, 20_000);

  it('2, 3 et 8 · ceux que le groupe ne connaît pas se disent, dans ce jeu-là, jusqu’à « J’ai vu » ; C, approuvée de nouveau, apporte ce qu’elle avait écrit', async () => {
    const { a, c } = await radiee(true);
    await rejoindre(a);
    await attendre(nommee, 'le message');
    await ecran('Jeux de données');
    await ecran('Synchronisation');
    expect(nommee()).toBe(true);
    ecrire(c, 'ecrit-seule');
    await faireEntrer(app.store, c, 'Tablette');
    for (let i = 0; i < 3; i++) for (const s of [c, app.store, a]) await sync(s);
    expect(lignes(a).some((l) => l.id === 'ecrit-seule')).toBe(true);
    expect([lignes(c), lignes(app.store)]).toEqual([lignes(a), lignes(a)]);
    await presser('J’ai vu');
    expect(nommee()).toBe(false);
  }, 20_000);

  it('2 et 3 · un autre jeu ouvert, ou l’application rechargée, ne le montre pas', async () => {
    const { a } = await radiee(true);
    await rejoindre(a);
    await attendre(nommee, 'le message');
    await deuxJeux();
    await ecran('Synchronisation');
    expect(nommee()).toBe(false);
    await ouvrir('premier');
    await rouvrirLApplication();
    await ecran('Synchronisation');
    expect(nommee()).toBe(false);
  }, 20_000);
});

// Niveau 1 : une annonce déposée en rejoignant fermerait un salon où d'autres se synchronisent encore (I8).
describe('[niveau 1] #781 · rejoindre ne dit pas la clé quittée remplacée', () => {
  it('6 · rien ne se dépose dans le salon quitté, et rien n’y reste à déposer', async () => {
    const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
    ecrire(a, 'chez-a');
    await inviter(a);
    await faireEntrer(a, app.store, 'Téléphone');
    await sync(app.store);
    const quitte = relayRoom(app.store);
    radier(a, 'Téléphone');
    await sync(a);
    await sync(app.store).catch(() => undefined);
    app.reload();
    await ecran('Synchronisation');
    const depots = deposes(quitte).length;
    await rejoindre(a);
    await sync(app.store);
    expect(pendingKeyNotices(app.store)).toEqual([]);
    expect(deposes(quitte)).toHaveLength(depots);
  }, 20_000);
});
