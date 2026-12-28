// @vitest-environment jsdom
/**
 * Harnais d'audit de #926, par l'écran, sans navigateur : I7, I8 et I10, niveau 0, au registre — composé des tests du codeur, complétés.
 * Autoriser un LLM, dire ce qu'il a changé, montrer un retour et n'écrire que lui ; la ligne de commande est l'autre appareil, et le LLM. Les niveaux 2 et 3 sont
 * dans `llm-926-ecran-harnais.test.ts`, les commandes seules dans `packages/core/test/llm-926-harnais.test.ts`. Données inventées (D84).
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  assistantChanges, COMMAND_LINE_ADDRESS, currentInvitation, LLM_WARNINGS, memberList, planRollback, pursueEntryThroughRelay, rollBack,
} from '@tirelire/core';
// En premier : l'écran donne à sql.js son binaire, qu'emploie aussi la ligne de commande.
import { app, attendre, rendu, rouvrirLApplication, t } from './ecran';
import { executer } from '../../../packages/core/bin/commandes';
import { hote, Poste } from '../../../packages/core/test/groupe-941-essai';
import { bouton, champ, confirmer, inviterPar, lire, montree, nombre, ouvrir, page, presser, vienne } from './groupeDEssai';
import { autoriser, carte, llmEntre, nomIci, planMontre, synchroniser } from './llmDEssai';
import { demander, ecrire, neuf, relais, RELAIS, sync } from './salonDEssai';

vi.setConfig({ testTimeout: 60_000 });
vi.doMock('../src/lib/attente', async (vrai) => ({ ...(await vrai<typeof import('../src/lib/attente')>()), CADENCE: 150 }));

/** La ligne de commande, ici, tourne sur la machine, et non dans la page. */
vi.mock('../../../packages/core/bin/machine-page', async () => {
  const fs = await import('node:fs/promises');
  // Des octets de Node ne sont pas ceux de jsdom : ils se copient.
  const readFile = async (chemin: string, code?: BufferEncoding) => (code ? fs.readFile(chemin, code) : new Uint8Array(await fs.readFile(chemin)));
  return { ...fs, readFile, ...(await import('node:path')), DEPOT: resolve(process.cwd(), '../..') };
});
/** Un poste de la ligne de commande. Pendant qu'il joue, l'écran d'à côté peut interroger le relais : ce qui part n'est pas ici ce que l'on juge. */
class Session extends Poste {
  override async jouer(commande: string, ...args: string[]) {
    let [sortie, erreur] = ['', ''];
    const code = await executer([commande, 'budget.sqlite', ...args], { cwd: this.cwd, sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, json: sortie ? (JSON.parse(sortie) as Record<string, any>) : {} };
  }
}
const valeurs = (s: typeof app.store) => s.rowsNewerThan({}).map(({ t, id, v }) => JSON.stringify([t, id, v])).sort();

/**
 * Un autre appareil autorise le LLM ; l'application, qui ne l'a pas approuvé, dit ce qu'il a changé, y revient, puis le radie. `sourd` : une version cassée,
 * dont le retour ne quitterait pas l'écran.
 */
async function unAutreLAApprouve(sourd = false) {
  const h = await hote('Salon', RELAIS.url);
  Object.setPrototypeOf(h, Session.prototype);
  await ouvrir(false);
  const { invitation } = await h.fait('inviter');
  app.invitationRecue = h.lire(invitation.split('/').at(-1) as string);
  await rendu();
  await presser('Rejoindre');
  await attendre(() => !!nombre(), 'le nombre');
  for (let i = 0; i < 100 && !(await h.synchro())['askingToEnter'].length; i++) await new Promise((r) => setTimeout(r, 50));
  await h.fait('approuver');
  await h.synchro();
  await vienne('Appareils et LLM', 20_000);
  await attendre(() => nomIci('de Salon') === 'Salon', 'les données');

  // Le LLM entre chez l'autre : son invitation passe par la conversation.
  const n = new Session('Comptable');
  const deLlm = await h.fait('inviter', '--llm');
  writeFileSync(n.chemin('i.txt'), h.lire((deLlm['invitation'] as string).split('/').at(-1)!));
  const { number } = await n.fait('rejoindre', '--invitation', 'i.txt', '--nom', 'Comptable');
  await n.synchro();
  expect((await h.synchro())['askingToEnter']).toMatchObject([{ kind: 'assistant', number }]);
  await h.fait('approuver');
  await h.synchro();
  expect((await n.synchro())['entry']).toMatchObject({ status: 'approved', kind: 'assistant' });
  await n.parLeCoeur((s) => {
    s.upsert('categories', { id: 'de Salon', name: 'Renommée', nature: 'expense' });
    s.upsert('categories', { id: 'neuve', name: 'Loisirs', nature: 'expense' });
  });
  await n.synchro();

  await synchroniser();
  expect(page()).toContain('Le LLM « Comptable » a changé vos données : 1 ligne ajoutée, 1 ligne modifiée.');
  expect(page()).toContain('Comptable · un LLM');
  // 16 · sur les mêmes données, la commande dit et écrit ce que dit et écrit l'écran.
  const jumeau = new Session('Jumeau');
  jumeau.poser(app.store);
  const [vu] = assistantChanges(app.store);
  const [lu] = (await jumeau.bien('changements-llm'))['llms'];
  expect([lu.id, lu.count, lu.oldest]).toEqual([vu!.id, vu!.lines.length, vu!.oldest]);
  await jumeau.fait('revenir-en-arriere', '--llm', vu!.id);
  await presser('Revenir en arrière sur Comptable');
  expect(await planMontre()).toMatch(/1 ligne sera remise.*1 ligne sera retirée/);
  await presser('Confirmer');
  await lire('C’est fait');
  const alaCommande = await jumeau.ouvrir();
  expect(valeurs(app.store)).toEqual(valeurs(alaCommande));
  alaCommande.close();
  // Le retour est gardé : l'application rouverte l'a encore.
  await rouvrirLApplication();
  app.go('sync');
  await rendu();
  expect([nomIci('de Salon'), nomIci('neuve')]).toEqual(['Salon', 'supprimée']);
  if (!sourd) await synchroniser();
  for (const p of [h, n]) {
    await p.synchro();
    const s = await p.ouvrir();
    expect(valeurs(s), p.nom).toEqual(valeurs(app.store));
    s.close();
  }
  // 6 · radié d'ici : l'autre appareil suit sans geste, et le LLM l'apprend.
  await presser('Radier Comptable');
  await presser('Radier ce LLM');
  await confirmer();
  await lire('« Comptable » : radié');
  await attendre(() => !app.groupe.cuts.length, 'la coupure');
  await h.ecrire('après');
  await h.synchro();
  await synchroniser();
  expect(nomIci('après')).toBe('après');
  expect((await n.jouer('changements-llm')).code).toBe(1);
  expect(h.membres().map((m) => m.kind)).toEqual(['appareil', 'appareil']);
}

/** Les données changent entre montrer et confirmer. `sansRemontrer` : une version cassée, qui écrirait le nouveau retour sans l'avoir montré. */
async function changeesEntreTemps(sansRemontrer = false) {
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
  if (sansRemontrer) {
    await attendre(() => !page().includes('Calcul du retour'), 'le calcul');
    rollBack(app.store, planRollback(app.store, { assistant: assistantChanges(app.store)[0]!.id }));
    app.reload();
  }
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
}

describe('[niveau 0] #926 · I8 · un LLM entre, écrit, se défait et se radie, par l’écran et la ligne de commande', () => {
  it('3 à 7, 10 à 18 · l’application, qui ne l’a pas approuvé, revient sur ce qu’il a écrit, comme le ferait la commande ; tous convergent, puis elle le radie', () => unAutreLAApprouve());
  it.fails('témoin rouge · un retour qui ne quitte pas l’écran', () => unAutreLAApprouve(true));
});

describe('[niveau 0] #926 · I10 · l’écran dit ce qu’un LLM a changé, montre le retour, et n’écrit que lui', () => {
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

  it('10, 12 · les données changent entre montrer et confirmer : rien ne s’écrit, le nouveau retour se montre ; rien à défaire ne se confirme pas', () => changeesEntreTemps());
  it.fails('témoin rouge · un autre retour que celui qui est montré, écrit sans le dire', () => changeesEntreTemps(true));
});

describe('[niveau 0] #926 · I7 · à l’écran, aucune invitation de LLM sans l’avertissement', () => {
  it('2 · après avoir renoncé à autoriser un LLM, « Synchroniser en direct, sans le relais » invite un appareil, et non un LLM', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await presser('Annuler l’invitation');
    await presser('Autoriser un LLM');
    await presser('Renoncer');
    await presser('Synchroniser en direct, sans le relais');
    await attendre(() => !!montree(), 'l’invitation');
    expect(currentInvitation(app.store)).toMatchObject({ status: 'waiting', kind: 'appareil' });
    // Le QR code se fait ensuite : sans l'attendre, il se dessinerait une fois le test fini.
    await attendre(() => !!document.querySelector('img[alt="QR code de l\'invitation"]'), 'le QR code');
  });
});
