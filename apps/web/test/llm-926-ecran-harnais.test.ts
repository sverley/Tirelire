// @vitest-environment jsdom
/**
 * Harnais d'audit de #926, second fichier de l'écran, hors registre : niveaux 2 et 3 — composé des tests du codeur, complétés.
 * Le premier, au registre, est `llm-926-harnais.test.ts`. Chaque titre dit les points du « Fait quand » qu'il tranche. Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import {
  assistantChanges, currentInvitation, entryRequestText, exportBundle, LLM_AS_DEVICE_WARNING, LLM_WARNINGS, makeBundleFile, readEntryInvitation, readEntryReply, receiveBundleFile, requestEntry, sealMessage,
  inviteThroughRelay, serveEntryThroughRelay, type LedgerStore,
} from '@tirelire/core';
import { app, attendre, ouvrirLePanneau, rendu, rouvrirLApplication, t, tous } from './ecran';
import { approuverIci, bouton, confirmer, inviterPar, lire, montree, nombre, ouvrir, page, presser, remplir, valeur, vienne } from './groupeDEssai';
import { autoriser, carte, llmEntre, nomIci, planMontre, synchroniser } from './llmDEssai';
import { approuver, demander, ecrire, faireEntrer, neuf, relais, RELAIS, sync } from './salonDEssai';
import { direLeChangement } from '../src/lib/enMots';

vi.doMock('../src/lib/attente', async (vrai) => ({ ...(await vrai<typeof import('../src/lib/attente')>()), CADENCE: 150 }));

/** Le paquet de `s`, choisi dans Réglages, « Importer un paquet… ». */
async function importer(texte: string) {
  app.go('settings');
  await rendu();
  const entree = document.querySelector<HTMLInputElement>('input[type="file"][accept=".json,application/json"]')!;
  Object.defineProperty(entree, 'files', { configurable: true, value: [{ text: async () => texte }] });
  entree.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('[niveau 2] #926 · autoriser, voir et défaire, à l’écran : les autres cas', () => {
  // En premier : l'écran d'un essai fini peut encore lire le relais, et celui-ci n'en attend aucune requête.
  it('3, 4, 7 · l’invitation, la demande et la réponse passent par la conversation ; le paquet reçu dans Réglages dit ce qu’il a changé, et mène au détail', async () => {
    await ouvrir();
    await presser('Autoriser un LLM');
    await presser('Continuer');
    await presser('Continuer sans relais');
    await attendre(() => !!montree(), 'l’invitation');
    const n = await neuf('llm000000001');
    requestEntry(n, readEntryInvitation(montree()!), { name: 'Comptable' });
    await remplir('Demande du LLM', await entryRequestText(n));
    await presser('Lire la demande');
    await approuverIci();
    await lire('collez-la dans la conversation avec lui');
    await presser('Copier la réponse');
    await attendre(() => !!valeur('Réponse (texte)'), 'la réponse');
    await readEntryReply(n, valeur('Réponse (texte)')!);
    await presser('C’est donné');
    await lire('exportez un paquet ici, et donnez-le-lui');
    const fichier = async (s: LedgerStore) => (await makeBundleFile(s)).text;
    await receiveBundleFile(n, await fichier(app.store));
    ecrire(n, 'neuve', 'Loisirs');
    app.go('settings');
    await rendu();
    const entree = document.querySelector<HTMLInputElement>('input[type="file"][accept=".json,application/json"]')!;
    Object.defineProperty(entree, 'files', { configurable: true, value: [{ text: () => fichier(n) }] });
    entree.dispatchEvent(new Event('change', { bubbles: true }));
    await lire('Le LLM « Comptable » a changé vos données : 1 ligne ajoutée.');
    expect(relais.requetes.length).toBe(0);
    app.go('sync');
    await rendu();
    await presser('Voir ce que Comptable a changé');
    expect(page()).toContain('Catégorie « Loisirs » ajoutée');
  }, 60_000);

  it('5, 10, 11 · radié, il reste de quoi revenir, depuis un jour ; les bornes se disent ; rien à défaire se dit', async () => {
    await ouvrir();
    const n = await llmEntre('llm000000001', 'Comptable');
    ecrire(n, 'neuve', 'Loisirs');
    await sync(n);
    await synchroniser();
    await presser('Radier Comptable');
    await presser('Radier ce LLM');
    await confirmer();
    await attendre(() => !!carte('LLM qui ne sont plus du groupe'), 'ceux qui sont partis');
    expect(t(carte('LLM qui ne sont plus du groupe'))).toContain('1 ligne changée par lui et pas récrite depuis');
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    await presser('Revenir en arrière sur Comptable');
    expect(await planMontre()).not.toContain('Ce LLM est encore autorisé');
    const jour = tous<HTMLInputElement>('input[name="portee"]')[1]!;
    jour.click();
    await rendu();
    const depuis = document.querySelector<HTMLInputElement>('section.card input[type="date"]')!;
    expect(depuis.getAttribute('min')).toBe(assistantChanges(app.store)[0]!.oldest);
    expect(await planMontre()).toContain('1 ligne sera retirée');
    await presser('Confirmer');
    await lire('C’est fait');
    expect(nomIci('neuve')).toBe('supprimée');
    await presser('Terminé');
    expect(carte('LLM qui ne sont plus du groupe')).toBeNull();
  }, 60_000);

  it('4 · sur l’invitation d’un appareil, la demande prévient qu’un LLM s’autorise autrement ; une invitation de LLM périmée se refait telle', async () => {
    await ouvrir();
    const b = await neuf('bbbbbbbbbbbb');
    await demander(b, await inviterPar(RELAIS.url), 'Tablette');
    await vienne('« Tablette » demande à entrer.');
    expect(page()).toContain(LLM_AS_DEVICE_WARNING);
    await presser('Refuser');
    await attendre(() => !!bouton('Autoriser un LLM'), 'le bouton');
    await autoriser();
    vi.setSystemTime(Date.now() + 11 * 60_000);
    app.lireDates();
    await rendu();
    await presser('Refaire l’invitation du LLM');
    expect(page()).toContain(LLM_WARNINGS[0]);
  }, 60_000);

  it('12, 14 · un LLM qui colle son invitation dans l’application y est dit tel, et n’invite personne', async () => {
    await ouvrir(false);
    const a = await neuf('aaaaaaaaaaaa');
    ecrire(a, 'chez-a');
    app.invitationRecue = await inviteThroughRelay(a, RELAIS.url, { kind: 'assistant', name: 'Ordinateur' });
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    for (let i = 0; i < 80 && !currentInvitation(a)?.asking; i++) {
      await new Promise((r) => setTimeout(r, 25));
      await rendu();
      await serveEntryThroughRelay(a);
    }
    await approuver(a);
    await vienne('Cet appareil est entré ici comme un LLM', 20_000);
    expect([bouton('Inviter un autre appareil'), bouton('Autoriser un LLM'), bouton('Radier Ordinateur')]).toEqual([undefined, undefined, undefined]);
  }, 60_000);

  it('7, 8 · ce qui attend des données manquantes et les lignes écartées se disent, avec ce qu’il y a à faire, ici et hors de Synchronisation', async () => {
    await ouvrir();
    const n = await llmEntre('llm000000001', 'Comptable');
    // Un autre appareil donne au LLM ce que l'application n'a pas ; il écrit d'après cela.
    const b = await neuf('bbbbbbbbbbbb');
    await faireEntrer(app.store, b, 'Tablette');
    await synchroniser();
    await sync(b);
    await sync(n);
    ecrire(b, 'de-b');
    await receiveBundleFile(n, (await makeBundleFile(b)).text);
    ecrire(n, 'neuve', 'Loisirs');
    await sync(n);
    await synchroniser();
    expect(nomIci('neuve')).toBeUndefined();
    expect(page()).toContain('Ce que le LLM « Comptable » a écrit attend');
    expect(page()).toContain('Synchronisez l’appareil qui les a, puis celui-ci, ou demandez-lui un paquet.');
    await sync(b);
    await synchroniser();
    expect(nomIci('neuve')).toBe('Loisirs');
    expect(page()).not.toContain('a écrit attend');
    await presser('J’ai vu');
    // Une ligne qu'il donne au nom de l'appareil : écartée, et dite.
    const p = JSON.parse(JSON.stringify(exportBundle(n, app.store.getKnowledge()))) as ReturnType<typeof exportBundle>;
    const vraie = n.rowsNewerThan({}).find((r) => r.id === 'neuve')!;
    p.rows.push({ ...vraie, id: 'fausse', hlc: vraie.hlc.replace(n.siteId, app.store.siteId) });
    await importer(JSON.stringify(await sealMessage(n, p)));
    await lire('1 ligne qu’un LLM donnait au nom d’un autre membre a été écartée');
    expect(nomIci('fausse')).toBeUndefined();
    app.go('plan');
    await rendu();
    await ouvrirLePanneau();
    expect(page()).toContain('Des lignes d’un LLM sont écartées');
    app.go('sync');
    await rendu();
    expect(page()).toContain('Si cela se répète, radiez ce LLM.');
  }, 60_000);

  it('9 · une version d’avant que l’on n’a plus se dit, et ce que vaut la ligne aussi', () => {
    const v = { id: 'c', name: 'Loisirs', nature: 'expense', deleted_at: null };
    const d = direLeChangement({ table: 'categories', id: 'c' }, undefined, v, () => undefined);
    expect(d).toMatchObject({ quoi: 'Catégorie', nom: 'Loisirs', perdue: true });
    expect(d.colonnes.every((c) => c.avant === undefined)).toBe(true);
    expect(d.colonnes.map((c) => c.apres)).toContain('Loisirs');
    expect(direLeChangement({ table: 'categories', id: 'c' }, null, v, () => undefined)).toMatchObject({ perdue: false, sort: 'added' });
  });
});

describe('[niveau 3] #926 · ce qu’il a changé se lit, même long', () => {
  it('9 · longue liste : ses nombres d’abord, tout se déplie ; une ventilation se dit une fois, avec ses parts ; la ligne supprimée garde son nom', async () => {
    await ouvrir();
    const c = app.ledger.accounts[0]!.id;
    app.upsert('categories', { id: 'vieille', name: 'Vieille catégorie', nature: 'expense' });
    const n = await llmEntre('llm000000001', 'Comptable');
    for (let i = 0; i < 30; i++) n.upsert('operations', { id: `op${i}`, accountId: c, origin: 'imported', date: '2026-01-05', label: `CARTE EXEMPLE ${i}`, normalizedLabel: `CARTE EXEMPLE ${i}`, amount: -100 - i, state: 'untreated' });
    n.upsert('subOperations', { id: 'p1', operationId: 'op0', categoryId: 'ici', share: { kind: 'fixed', amount: -60 } });
    n.upsert('subOperations', { id: 'p2', operationId: 'op0', categoryId: 'vieille', share: { kind: 'variable' } });
    await sync(n);
    await synchroniser();
    expect(page()).toContain('31 lignes ajoutées');
    await presser('Ce que Comptable a changé');
    expect(page()).toContain('Opération : 30 lignes');
    expect(page()).toContain('Ventilation : 1 ligne');
    expect(page()).not.toContain('CARTE EXEMPLE 12');
    for (const d of tous<HTMLDetailsElement>('.qui details')) d.open = true;
    await rendu();
    await attendre(() => page().includes('CARTE EXEMPLE 29'), 'la liste dépliée');
    expect(page()).toMatch(/Ventilation « CARTE EXEMPLE 0[^»]*» ajoutée/);
    expect(page()).toContain('Part « Courses d’ici » ajoutée');
    expect(page()).toContain('Part « Vieille catégorie » ajoutée');
    expect(page()).toContain('Part : le reste');
    app.remove('subOperations', 'p2');
    app.remove('categories', 'vieille');
    await rendu();
    expect(page()).not.toMatch(/\bvieille\b/);
  }, 60_000);
});
