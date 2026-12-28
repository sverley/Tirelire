// @vitest-environment jsdom
/**
 * Autoriser un LLM, dire ce qu'il a changé, revenir en arrière (#926), sans navigateur : ce que l'écran Synchronisation montre et fait. Le LLM est une instance
 * qui ne se sert que du cœur, par un relais en mémoire ou par des textes. Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import {
  assistantChanges, COMMAND_LINE_ADDRESS, currentInvitation, entryRequestText, LLM_AS_DEVICE_WARNING, LLM_WARNINGS, makeBundleFile, memberList, pursueEntryThroughRelay, readEntryInvitation, readEntryReply, receiveBundleFile, requestEntry,
  inviteThroughRelay, serveEntryThroughRelay, type LedgerStore,
} from '@tirelire/core';
import { app, attendre, rendu, rouvrirLApplication, t, tous } from './ecran';
import { approuverIci, bouton, champ, confirmer, inviterPar, lire, montree, nombre, ouvrir, page, presser, remplir, valeur, vienne } from './groupeDEssai';
import { approuver, demander, ecrire, neuf, relais, RELAIS, sync } from './salonDEssai';

vi.doMock('../src/lib/attente', async (vrai) => ({ ...(await vrai<typeof import('../src/lib/attente')>()), CADENCE: 150 }));

const nomIci = (id: string) => {
  const c = app.ledger.categories.find((x) => x.id === id);
  return c?.deletedAt ? 'supprimée' : c?.name;
};
const carte = (nom: string) => document.querySelector<HTMLElement>(`[aria-label="${nom}"]`);

/** « Autoriser un LLM », par le relais saisi ; rend l'invitation. */
async function autoriser(): Promise<string> {
  await presser('Autoriser un LLM');
  await presser('Continuer');
  if (!montree()) {
    await attendre(() => !!montree() || !!bouton('Utiliser une autre adresse'), 'la suite');
    if (bouton('Utiliser une autre adresse')) {
      await presser('Utiliser une autre adresse');
      await remplir('Adresse du relais', RELAIS.url);
      await presser('Utiliser ce relais');
    }
  }
  await attendre(() => !!montree(), 'l’invitation');
  return montree()!;
}
/** Un LLM entré par le relais, qui a reçu ces données. */
async function llmEntre(site: string, nom?: string): Promise<LedgerStore> {
  const texte = await autoriser();
  const n = await neuf(site);
  await demander(n, texte, nom);
  await approuverIci();
  await vienne('est approuvé');
  await attendre(() => !app.groupe.replies.length, 'la réponse partie');
  await pursueEntryThroughRelay(n);
  await sync(n);
  expect(page()).toContain(`${nom ?? 'un LLM sans nom'} · un LLM`);
  return n;
}
const synchroniser = async () => {
  await presser('Synchroniser maintenant');
  await attendre(() => !!bouton('Synchroniser maintenant') && !bouton('Synchroniser maintenant')!.disabled, 'la fin de l’échange');
};
/** Le retour montré, une fois calculé. */
const planMontre = async () => {
  await attendre(() => /Confirmer|Rien n’est à défaire/.test(page()) && !page().includes('Calcul du retour'), 'le retour');
  return t(document.querySelector('[aria-label^="Revenir en arrière sur"].card'));
};

describe('[niveau 4] #926 · autoriser un LLM par le relais, voir ce qu’il a changé, revenir en arrière', () => {
  it('2 à 7, 9 à 13 · les avertissements avant toute invitation ; un texte et rien d’autre ; ce qu’il a changé se dit, se lit et se défait ; radié, on peut encore', async () => {
    await ouvrir();
    // 2 · avant l'invitation, et renoncer ne change rien.
    await presser('Autoriser un LLM');
    for (const l of LLM_WARNINGS) expect(page()).toContain(l);
    expect(document.querySelector(`a[href="${COMMAND_LINE_ADDRESS}"]`)).not.toBeNull();
    expect([currentInvitation(app.store), memberList(app.store), relais.requetes.length]).toEqual([undefined, undefined, 0]);
    await presser('Renoncer');
    expect([currentInvitation(app.store), memberList(app.store)]).toEqual([undefined, undefined]);

    // 3 · le texte, sans QR code ni adresse à ouvrir.
    const texte = await autoriser();
    expect(texte).toMatch(/^#rejoindre=/);
    expect(document.querySelector('main img')).toBeNull();
    expect(page()).toContain('Ne donnez jamais à un LLM votre code, votre passkey ni une clé');
    expect(!!champ('Demande du LLM')).toBe(true);
    // 4 · la demande : son nom, sa nature, le nombre.
    const n = await neuf('llm000000001');
    const vu = await demander(n, texte);
    await vienne('« un LLM sans nom » demande à entrer, comme LLM');
    expect(nombre()).toBe(vu);
    expect(page()).toContain('Il lira toutes ces données, son fournisseur les recevra, et il pourra les modifier.');
    expect(memberList(app.store)!.members).toHaveLength(1);
    await presser('Approuver');
    expect(memberList(app.store)!.members).toHaveLength(1);
    await confirmer();
    await vienne('est approuvé');
    await attendre(() => !app.groupe.replies.length, 'la réponse partie');
    await pursueEntryThroughRelay(n);
    await sync(n);
    // 5 · la liste le dit tel.
    expect(page()).toContain('un LLM sans nom · un LLM');

    // 7, 9 · il change une ligne et en ajoute une.
    ecrire(n, 'ici', 'Marché');
    ecrire(n, 'neuve', 'Loisirs');
    await sync(n);
    await synchroniser();
    expect(page()).toContain('Le LLM « un LLM sans nom » a changé vos données : 1 ligne ajoutée, 1 ligne modifiée.');
    expect(page()).toContain('2 lignes changées par lui et pas récrites depuis');
    app.go('settings');
    await rendu();
    expect(page()).toContain('Un LLM a changé vos données');
    app.go('sync');
    await rendu();
    await presser('Voir ce que ce LLM a changé');
    expect(page()).toContain('Catégorie « Marché » modifiée');
    expect(page()).toContain('avant Courses d’ici, maintenant Marché');
    expect(page()).toContain('Catégorie « Loisirs » ajoutée');
    await presser('J’ai vu');
    expect(page()).not.toContain('a changé vos données');

    // 10 à 13 · tout défaire.
    await presser('Revenir en arrière sur un LLM sans nom');
    const plan = await planMontre();
    expect(plan).toContain('1 ligne sera remise');
    expect(plan).toContain('maintenant Marché, redeviendra Courses d’ici');
    expect(plan).toContain('1 ligne sera retirée');
    expect(plan).toContain('Ce LLM est encore autorisé');
    expect(plan).toContain('le retour lui-même : il ne s’annule pas');
    expect(nomIci('ici')).toBe('Marché');
    await presser('Confirmer');
    await lire('1 remise, 1 retirée, 0 laissée'.replace('1 remise', '1 ligne remise'));
    expect([nomIci('ici'), nomIci('neuve')]).toEqual(['Courses d’ici', 'supprimée']);
    expect(document.querySelector('[aria-label="Confirmer"]')).toBeNull();
    await presser('Radier ce LLM…');
    // 6 · ce que radier ne reprend pas.
    expect(page()).toContain('son fournisseur et la conversation ont gardé ne se reprend pas');
    await presser('Radier ce LLM');
    await confirmer();
    await attendre(() => memberList(app.store)!.members.length === 1, 'la radiation');
    expect(carte('LLM qui ne sont plus du groupe')).toBeNull();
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

  it('12 · les données changent entre montrer et confirmer : rien ne s’écrit, le nouveau retour se montre', async () => {
    await ouvrir();
    const n = await llmEntre('llm000000001', 'Comptable');
    ecrire(n, 'ici', 'Marché');
    ecrire(n, 'neuve', 'Loisirs');
    await sync(n);
    await synchroniser();
    await presser('Revenir en arrière sur Comptable');
    await planMontre();
    app.upsert('categories', { id: 'ici', name: 'À moi', nature: 'expense' });
    await rendu();
    await presser('Confirmer');
    await lire('rien n’est écrit. Voici le retour tel qu’il serait maintenant');
    expect([nomIci('ici'), nomIci('neuve')]).toEqual(['À moi', 'Loisirs']);
    const plan = await planMontre();
    expect(plan).toContain('1 ligne restera');
    expect(plan).toContain('changée depuis sur un appareil');
    await presser('Confirmer');
    await lire('C’est fait');
    expect([nomIci('ici'), nomIci('neuve')]).toEqual(['À moi', 'supprimée']);
    // 10 · rien à défaire ne se confirme pas.
    await presser('Terminé');
    await presser('Revenir en arrière sur Comptable');
    expect(await planMontre()).toContain('Rien n’est à défaire');
    expect(bouton('Confirmer')).toBeUndefined();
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

  it('8, 9 · longue liste : ses nombres d’abord, tout se déplie ; une ventilation se dit une fois, avec ses parts ; la ligne supprimée garde son nom', async () => {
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

describe('[niveau 4] #926 · sans relais : par des textes et des paquets', () => {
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
});
