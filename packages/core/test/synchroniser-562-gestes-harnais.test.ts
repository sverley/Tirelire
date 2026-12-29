/**
 * Harnais d'audit de #562, second fichier, hors registre : niveaux 2 et 3 (points 2, 4 à 7, 9 à 12 et 15).
 * Le premier, au registre : `synchroniser-562-harnais.test.ts`. Tests du codeur retenus et complétés.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { COMMANDES, aide, cheminInstance } from '../bin/commandes.js';
import { approveEntry, entryReplyText, LedgerStore, openMessage, readEntryRequest, relaySync, syncGroup, UNANSWERED_REQUEST_TEXT } from '../src/index.js';
import { application, contenu, ecrire, faireEntrer, JOUR, memes, paire, rejoindre, relais, relais2, relaisNeufs, sqlJs, sync, terminal } from './synchroniser-562-essai.js';

relaisNeufs();

const RETENTION = 90;

describe('[niveau 2] #562 · 2 et 4 à 7. proposer, échanger, et ce qui se rend et se garde', () => {
  it('2 · la proposition dit une demande, et une donnée qui manque depuis plus de 90 jours', async () => {
    const app = await application();
    relais.salons.clear();
    const t = terminal();
    await t.entrer(app);
    expect((await t.jouer('synchroniser', 'budget.sqlite')).json()).toMatchObject({ toDeposit: { rows: 0, request: true, text: expect.stringMatching(/une demande aux autres/) }, missing: false });
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.json()).toMatchObject({ completed: true, missing: true, missingText: expect.stringMatching(/Il manque encore des données/) });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + (RETENTION + 1) * JOUR });
    expect((await t.jouer('synchroniser', 'budget.sqlite')).json()).toMatchObject({ missing: true, missingText: UNANSWERED_REQUEST_TEXT });
  });

  it('4 · validée deux jours plus tard, l’heure est celle de l’échange : personne n’est signalé, dans aucun sens', async () => {
    const { app, t } = await paire();
    await t.regler(500);
    const p = (await t.jouer('synchroniser', 'budget.sqlite')).json()['proposal'] as string;
    const apres = Date.now() + 2 * JOUR;
    vi.useFakeTimers({ toFake: ['Date'], now: apres });
    ecrire(app, 'plus-tard');
    await sync(app);
    relais.requetes = [];
    const r = await t.jouer('synchroniser', 'budget.sqlite', '--valider', p);
    expect(r.json()).toMatchObject({ completed: true, clocksAhead: [], applied: 1 });
    for (const q of relais.requetes.filter((x) => x.corps)) expect(((await openMessage(app, q.corps!.envelope)) as { sentAt: string }).sentAt.slice(0, 10)).toBe(new Date(apres).toISOString().slice(0, 10));
    expect((await sync(app)).heard.filter((h) => h.clockAhead)).toEqual([]);
    expect((await t.jouer('reglages', 'budget.sqlite')).json()['lastSync']).toEqual({ date: new Date(apres).toLocaleDateString('sv'), means: 'relais' });
  });

  it('5 · les lignes, les conflits comme recevoir-paquet, l’heure en avance, les dépôts passés et trop récents, les appareils qui demandent', async () => {
    const { app, t } = await paire();
    app.setSetting('principalCushion', 111);
    await t.regler(222);
    const tablette = await LedgerStore.create({ sqlJs, siteId: 'cccccccccccc' });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3 * JOUR + 60_000 });
    await faireEntrer(app, tablette, relais.adresse, 'Tablette');
    await sync(app);
    vi.useRealTimers();
    await relaySync(tablette, { url: relais.adresse }, 'Tablette');
    const [salon] = [...relais.salons.values()];
    salon!.depots.push({ id: ++salon!.latest, site: 'z', envelope: { ...(salon!.depots[0]!.envelope as object), blob: 'abime' } });
    salon!.depots.push({ id: ++salon!.latest, site: 'z', envelope: { ...(salon!.depots[0]!.envelope as object), v: 99, blob: 'futur' } });
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.code, r.erreur).toBe(0);
    const j = r.json();
    expect(j).toMatchObject({
      written: true, completed: true, bundles: expect.any(Number), clocksAhead: [{ site: app.siteId, name: 'Téléphone', days: 3 }], asking: [{ site: tablette.siteId, name: 'Tablette' }], missing: true, keyNoticesLeft: [],
      toKnow: [expect.stringMatching(/illisible/), expect.stringMatching(/version plus récente/)],
    });
    expect(j['conflicts']).toEqual([expect.objectContaining({ table: 'settings', id: 'principalCushion', kept: expect.anything(), discarded: expect.anything(), differences: expect.objectContaining({ columns: expect.any(Array) }) })]);
  });

  it('6 · rien reçu : le fichier reste le même, octet pour octet ; l’adresse donnée ne se retient que si l’échange aboutit', async () => {
    const { t } = await paire();
    await t.regler(500);
    const octets = readFileSync(t.fichier);
    relais2.avant = () => ({ code: 503 });
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse)).code).toBe(1);
    expect(t.instance().local['relay_address']).toBe(relais.adresse);
    delete relais2.avant;
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', `${relais2.adresse}/`)).code).toBe(0);
    expect(t.instance().local['relay_address']).toBe(`${relais2.adresse}/`);
    expect(readFileSync(t.fichier).equals(octets)).toBe(true);
  });

  it('7 · rien reçu ni déposé : code 1, rien n’est écrit, et la même proposition se valide encore', async () => {
    const { app, t } = await paire();
    await t.regler(500);
    const avant = contenu(t.cwd);
    const p = (await t.jouer('synchroniser', 'budget.sqlite')).json()['proposal'] as string;
    relais.avant = (r) => (r.corps ? { code: 500 } : undefined);
    expect(await t.jouer('synchroniser', 'budget.sqlite', '--valider', p)).toMatchObject({ code: 1, sortie: '' });
    relais.avant = () => ({ code: 200, texte: '<html>' });
    expect(await t.jouer('synchroniser', 'budget.sqlite', '--valider', p)).toMatchObject({ code: 1, erreur: expect.stringMatching(/ne répond pas comme un relais/) });
    expect(contenu(t.cwd)).toEqual(avant);
    delete relais.avant;
    expect((await t.jouer('synchroniser', 'budget.sqlite', '--valider', p)).code).toBe(0);
    await sync(app);
    await memes(t, app);
  });
});

describe('[niveau 2] #562 · 9 à 12. les refus, et les autres commandes', () => {
  it('9, 10 · chaque refus se dit dès la proposition, sans requête ni écriture', async () => {
    const t = terminal();
    const s = await LedgerStore.create({ sqlJs });
    ecrire(s, 'un');
    writeFileSync(t.fichier, s.export());
    const refus = async (code: number, dit: RegExp, ...args: string[]) => {
      const avant = contenu(t.cwd);
      expect(await t.jouer('synchroniser', 'budget.sqlite', ...args), String(dit)).toMatchObject({ code, sortie: '', erreur: expect.stringMatching(dit) });
      expect([contenu(t.cwd), relais.requetes]).toEqual([avant, []]);
    };
    await refus(1, /pas de clé.*inviter, ou rejoindre/, '--relais', relais.adresse);
    await t.jouer('inviter', 'budget.sqlite');
    await refus(1, /Aucun relais n’est retenu.*--relais/);
    await refus(2, /commence par http:\/\//, '--relais', 'http://relais.exemple.invalid');
    await refus(2, /n’est pas celle d’un site/, '--relais', 'relais');
    await refus(2, /pas celle d’un salon/, '--relais', `${relais.adresse}/r/${'A'.repeat(43)}`);
    expect((await t.jouer('synchroniser')).code).toBe(2);
    expect((await t.jouer('synchroniser', 'absent.sqlite')).code).toBe(2);
    s.query(`DELETE FROM meta WHERE key = 'dataset_id'`);
    writeFileSync(t.fichier, s.export());
    await refus(1, /ne porte pas l’identité/, '--relais', relais.adresse);
  });

  it('11 · arreter-relais oublie l’adresse et retient le choix, sans requête et sans toucher au fichier', async () => {
    const { t } = await paire();
    const octets = readFileSync(t.fichier);
    const r = await t.jouer('arreter-relais', 'budget.sqlite');
    expect(r.json()).toMatchObject({ relay: relais.adresse, text: expect.stringMatching(/s’effacera de lui-même, 90 jours après/) });
    expect([t.instance().local['relay_address'], t.instance().local['relay_declined'], readFileSync(t.fichier).equals(octets), relais.requetes]).toEqual([undefined, 'oui', true, []]);
    expect(await t.jouer('synchroniser', 'budget.sqlite')).toMatchObject({ code: 1, erreur: expect.stringMatching(/sans relais/) });
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', relais.adresse)).code).toBe(0);
    expect(t.instance().local['relay_declined']).toBeUndefined();
  });

  it('12 · rejoindre n’envoie rien ; la première synchronisation dépose une demande, une fois, même déjà reliée ; rien ne manque', async () => {
    const { app, t } = await paire();
    expect(await rejoindre(app, t)).toMatchObject({ relay: relais.adresse, next: expect.stringMatching(/synchroniser/) });
    expect(relais.requetes).toEqual([]);
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, entry: { status: 'waiting' } });
    const vue = (await syncGroup(app, relais.adresse, { name: 'Téléphone' })).host!.invitation!;
    approveEntry(app, vue.asking!);
    await syncGroup(app, relais.adresse, { name: 'Téléphone' });
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, missing: false });
    expect((await sync(app)).asking).toHaveLength(1);
    await t.valider('synchroniser', 'budget.sqlite');
    expect((await sync(app)).asking).toEqual([]);
  });

  it('12 · --sans-relais ne retient aucun relais ; une adresse écartée se remplace, et l’appareil se voit arriver', async () => {
    const app = await application();
    const t = terminal();
    const demande = await rejoindre(app, t, relais.adresse, '--sans-relais');
    expect(demande).toMatchObject({ next: expect.stringMatching(/--reponse/), text: expect.not.stringMatching(/relais/) });
    approveEntry(app, (await readEntryRequest(app, readFileSync(demande['request'], 'utf8'))).asking!);
    writeFileSync(join(t.cwd, 'r.txt'), (await entryReplyText(app))!.text);
    expect((await t.valider('rejoindre', 'budget.sqlite', '--reponse', 'r.txt')).json()).toMatchObject({ accepted: true, next: expect.stringMatching(/paquet/) });
    expect(t.instance().local).not.toHaveProperty('relay_address');
    const u = terminal();
    const ecartee = await rejoindre(app, u, 'http://relais.exemple.invalid');
    expect(ecartee).toMatchObject({ relayRefused: expect.any(String), request: expect.any(String) });
    approveEntry(app, (await readEntryRequest(app, readFileSync(ecartee['request'], 'utf8'))).asking!);
    writeFileSync(join(u.cwd, 'r.txt'), (await entryReplyText(app))!.text);
    await u.valider('rejoindre', 'budget.sqlite', '--reponse', 'r.txt');
    await sync(app); // approuver, puis synchroniser : la liste neuve est au relais
    expect((await u.valider('synchroniser', 'budget.sqlite', '--relais', relais.adresse)).json()).toMatchObject({ completed: true, applied: 1 });
    expect((await sync(app)).asking).toHaveLength(1);
    expect((await u.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, missing: false });
  });
});

describe('[niveau 3] #562 · 15. l’aide', () => {
  it('15 · l’aide dit quelles commandes sortent : synchroniser, arreter-relais avec --effacer, inviter dans un groupe qui a un relais (#941), essayer-copilote (#790), et cinq vers Enable Banking (#1000)', () => {
    expect(COMMANDES.filter((c) => c.sort).map((c) => c.nom)).toEqual(['inviter', 'synchroniser', 'arreter-relais', 'essayer-copilote', 'banques', 'demander-accord', 'terminer-accord', 'lire-banque', 'retirer-banque']);
    expect(aide()).toMatch(/Neuf commandes sortent de la machine, chacune seulement sur validation. Trois vers le relais : synchroniser.*arreter-relais avec --effacer.*inviter, seulement dans un groupe qui a un relais.*Une, essayer-copilote.*Cinq vers Enable Banking.*banques, demander-accord, terminer-accord, lire-banque et retirer-banque/);
    expect(aide()).toMatch(/sa proposition ne montre pas les lignes à recevoir/);
  });
});
