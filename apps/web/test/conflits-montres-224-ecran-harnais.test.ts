// @vitest-environment jsdom
// Harnais d'audit de #224, hors registre : niveau 2. Tests du codeur retenus et complétés ; niveaux 0 et 1, au
// registre : `packages/core/test/conflits-montres-224-harnais.test.ts`.
/**
 * #224 — L'application montre un conflit avant d'écrire : par le relais, en direct et par fichier. L'autre appareil
 * est un dépôt du cœur ; le relais et le transport direct sont en mémoire. Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { exampleLedger, inviteThroughRelay, inviteToGroup, LedgerStore, makeBundleFile, memoryTransportPair, setRelayAddress, welcomeDirect, type SyncOptions, type Transport } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, ouvrirLesSignaux, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { approuverIci, montree, vienne } from './groupeDEssai';
import { commencer, demander, ecrire, faireEntrer, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';

let ici: Transport;
vi.doMock('../src/lib/webrtc', () => ({
  WebRtcPeer: class {
    connected = Promise.resolve();
    acceptOffer = async () => ({ code: 'réponse inventée' });
    transport = () => ici;
    close() {}
  },
}));

const page = () => t(document.body);
const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom);
async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
const aLEcran = (id: string) => app.ledger.categories.find((c) => c.id === id)?.name;
const VUS = /Rien de ce qui a été reçu n'est encore écrit\..*retenu : (vu ici|vu par A)écarté : (vu ici|vu par A)/;

/** L'application reliée à A par le relais, au calme ; puis la même ligne modifiée des deux côtés, et l'écran Synchronisation. */
async function enConflit(): Promise<LedgerStore> {
  await ouvrirLApplication();
  const a = await neuf('aaaaaaaaaaaa');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  commencer(a, 'Tablette');
  await faireEntrer(a, app.store);
  for (const s of [a, app.store, a, app.store]) await sync(s);
  ecrire(a, 'un', 'vu par A');
  ecrire(a, 'neuve', 'Reçue avec');
  vi.setSystemTime(Date.now() + 60_000); // l'horloge des tests ne tourne pas : la version d'ici est la plus récente
  ecrire(app.store, 'un', 'vu ici');
  await sync(a);
  app.reload();
  app.go('sync');
  await rendu();
  await app.ecrireMaintenant();
  return a;
}
const fichier = (contenu: string) => ({ text: async () => contenu });
async function importer(contenu: string) {
  app.go('settings');
  await rendu();
  const champ = document.querySelector<HTMLInputElement>('input[type=file][accept^=".json"]')!;
  Object.defineProperty(champ, 'files', { configurable: true, value: [fichier(contenu)] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
/** « Rejoindre » en direct avec A, dont l'échange suit `opts`. */
async function enDirect(a: LedgerStore, opts: SyncOptions = {}, tel: (t: Transport) => Transport = (x) => x) {
  const [d, la] = memoryTransportPair();
  ici = d;
  app.invitationRecue = inviteToGroup(a, { kind: 'appareil', offer: 'offre inventée' });
  await rendu();
  const arret = new AbortController();
  const chezA = welcomeDirect(a, tel(la), { name: 'Tablette', signal: arret.signal, decide: () => Promise.reject(new Error('rien à décider')), ...opts });
  chezA.catch(() => undefined);
  await presser('Accepter la synchronisation');
  return { chezA, arret };
}
async function quitterEtRevenir() {
  app.switchTab('plan');
  await rendu();
  app.go('sync');
  await rendu();
}
const attend = () => attendre(() => !!app.aLire, 'le conflit à voir');
/** Rien de reçu : ni dans les données, ni sur les écrans, ni enregistré, ni appris. */
async function rienDeRecu(avant: ReturnType<typeof instantane>) {
  expect(instantane()).toEqual(avant);
  expect([aLEcran('un'), aLEcran('neuve')]).toEqual(['vu ici', undefined]);
}
/** Tout, sauf l'heure du dernier passage des autres (#941) : elle se retient dès qu'un message est lu, même si rien ne s'en écrit. */
const instantane = () => {
  const instance = app.store.instanceState();
  return { lignes: lignes(app.store), instance: { ...instance, local: { ...instance.local, last_seen: undefined } } };
};

describe('[niveau 2] #224 · l’application montre un conflit avant d’écrire', () => {
  it('1 à 3 et 7. par le relais : la liste, « Continuer », puis les mêmes comptes ; un dépôt refusé garde les conflits', async () => {
    const a = await enConflit();
    const [avant, depots] = [instantane(), relais.depots.length];
    await presser('Synchroniser maintenant');
    await attend();
    await rendu();
    expect(page()).toMatch(VUS);
    expect(page()).toContain('retenu : vu iciécarté : vu par A');
    expect([bouton('J’ai vu'), relais.depots.length]).toEqual([undefined, depots]);
    await rienDeRecu(avant);

    relais.accepte = 0;
    await presser('Continuer');
    await attendre(() => page().includes('Relais : 500'), 'le refus');
    expect(page()).toContain('Relais : 1 paquets reçus, 1 lignes mises à jour, 1 modifiées des deux côtés (ci-dessus). Relais : 500.');
    expect([app.conflicts.length, bouton('Continuer'), aLEcran('neuve')]).toEqual([1, undefined, 'Reçue avec']);
    relais.accepte = Infinity;
    await presser('Synchroniser maintenant');
    await attendre(() => /Relais : \d+ lignes déposées, 0 paquets reçus/.test(page()), 'le dépôt');
    await sync(a);
    expect(lignes(a)).toEqual(lignes(app.store));
    await presser('J’ai vu');
    expect(page()).not.toContain('écarté :');
  });

  it('5 et 2. l’écran quitté, le bandeau dit que la synchronisation attend et mène à la liste ; « Continuer » y dit la fin', async () => {
    await enConflit();
    await presser('Synchroniser maintenant');
    await attend();
    app.switchTab('plan');
    await rendu();
    await ouvrirLesSignaux();
    expect(page()).toContain('La synchronisation attend : une ligne modifiée des deux côtés');
    app.upsert('categories', { id: 'pendant', name: 'Pendant la lecture', nature: 'expense' });
    await rendu();
    await presser('Voir');
    expect(app.view).toBe('sync');
    expect(page()).toMatch(VUS);
    expect(bouton('Synchroniser maintenant')!.disabled).toBe(true);
    await presser('Continuer');
    await attendre(() => /Relais : \d+ lignes déposées, 1 paquets reçus, 1 lignes mises à jour, 1 modifiées des deux côtés/.test(page()), 'la fin');
    expect([aLEcran('neuve'), aLEcran('pendant')]).toEqual(['Reçue avec', 'Pendant la lecture']);
  });

  it('1, 2 et 6. par fichier : le bandeau mène à la liste ; abandonné par un rechargement, le paquet rouvert le montre encore', async () => {
    const a = await enConflit();
    const { text } = await makeBundleFile(a, undefined, 'Tablette');
    await importer(text);
    await attend();
    expect(page()).toContain('Rien n’est encore écrit.');
    const avant = lignes(app.store);
    await rouvrirLApplication();
    expect([app.aLire, app.conflicts]).toEqual([undefined, []]);
    expect(lignes(app.store)).toEqual(avant);
    await importer(text);
    await attend();
    await importer(text); // un import de plus prend la place du premier
    await pause();
    await attend();
    expect(page()).not.toContain('Import impossible');
    await presser('Voir');
    await presser('Continuer');
    await attendre(() => page().includes('Paquet de Tablette : 1 lignes mises à jour'), 'la fin de l’import');
    expect([app.conflicts.length, aLEcran('neuve')]).toEqual([1, 'Reçue avec']);
  });

  const INTERRUPTIONS: Record<string, () => Promise<unknown>> = {
    'la page rechargée': () => rouvrirLApplication(),
    'la main perdue': async () => {
      await (app as unknown as { perdreLaMain(): Promise<void> }).perdreLaMain();
      expect([app.page, app.aLire]).toEqual(['attente', undefined]);
      await rouvrirLApplication();
    },
  };
  for (const [nom, interrompre] of Object.entries(INTERRUPTIONS))
    it(`6. ${nom} : rien n’est écrit, et la synchronisation suivante montre le même conflit`, async () => {
      await enConflit();
      const avant = lignes(app.store);
      await presser('Synchroniser maintenant');
      await attend();
      await interrompre();
      expect([app.aLire, lignes(app.store)]).toEqual([undefined, avant]);
      app.go('sync');
      await rendu();
      await presser('Synchroniser maintenant');
      await attend();
      await rendu();
      expect(page()).toMatch(VUS);
    });

  it('6. les données remplacées, ou un autre jeu ouvert : la liste s’en va, et rien n’y entre', async () => {
    for (const remplacer of [() => app.eraseAll(), () => app.replaceWith(exampleLedger()), async () => app.importFile((await neuf('z')).export()), () => app.creerJeu({ nom: 'Autre', nomDuSeul: 'Premier' })]) {
      await enConflit();
      await presser('Synchroniser maintenant');
      await attend();
      const depots = relais.depots.length;
      await remplacer();
      await pause();
      await rendu();
      expect([app.aLire, app.conflicts, aLEcran('neuve'), relais.depots.length]).toEqual([undefined, [], undefined, depots]);
      expect(page()).not.toContain('À voir avant de continuer');
    }
  });

  it('6. l’écran quitté pendant une attente ou un échange direct : la liste s’en va, rien n’est écrit', async () => {
    const a = await enConflit();
    const avant = instantane();
    await enDirect(a, { show: () => new Promise(() => undefined) });
    await attend();
    app.switchTab('plan');
    await pause();
    await rendu();
    expect(app.aLire).toBeUndefined();
    await rienDeRecu(avant);

    // L'attente de l'arrivée d'un appareil approuvé relit le relais d'elle-même, et y trouve le conflit.
    app.go('sync');
    await rendu();
    await presser('Inviter un autre appareil');
    await attend();
    await presser('Continuer'); // l'échange qui précède l'invitation
    await attendre(() => !!montree(), 'l’invitation');
    await demander(await neuf('cccccccccccc'), montree()!, 'Ordinateur');
    await vienne('« Ordinateur » demande à entrer');
    await approuverIci();
    await vienne('La réponse est au relais');
    ecrire(a, 'neuve', 'vu par A');
    vi.setSystemTime(Date.now() + 60_000);
    app.upsert('categories', { id: 'neuve', name: 'vu ici', nature: 'expense' });
    await sync(a);
    await vi.waitFor(() => expect(app.aLire).toBeDefined(), { timeout: 10_000 });
    const attendu = instantane();
    app.switchTab('plan');
    await pause();
    expect([app.aLire, instantane()]).toEqual([undefined, attendu]);
  }, 20_000);

  // L'écran quitté puis rouvert : l'échange attend toujours, et rien n'y bloque plus les gestes du relais.
  for (const geste of ['Arrêter le relais', 'Rejoindre sans relais'])
    it(`15. « ${geste} » pendant la lecture : l’échange s’arrête, plus rien ne part, et le relais ne revient pas`, async () => {
      const a = await enConflit();
      const invitation = await inviteThroughRelay(a, RELAIS.url, { kind: 'appareil' });
      const [recu, depots] = [lignes(app.store), relais.depots.length];
      await presser('Synchroniser maintenant');
      await attend();
      if (geste === 'Rejoindre sans relais') app.invitationRecue = invitation;
      await quitterEtRevenir();
      await presser(geste);
      if (app.aLire) await presser('Continuer');
      for (let i = 0; i < 20; i++) await pause();
      await rendu();
      // Demander à entrer ne change pas le relais d'ici avant l'accord (#925, point 11).
      expect([app.relais, app.sansRelais, relais.depots.length]).toEqual([geste === 'Arrêter le relais' ? undefined : RELAIS.url, geste === 'Arrêter le relais', depots]);
      expect(lignes(app.store)).toEqual(recu);
    });

  it('15. « Arrêter le relais » avant que le relais ait répondu : rien ne se montre ni ne part, et le relais ne revient pas', async () => {
    await enConflit();
    const [avant, depots] = [lignes(app.store), relais.depots.length];
    const repondre = globalThis.fetch;
    let lacher!: () => void;
    const porte = new Promise<void>((ok) => (lacher = ok));
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      await porte;
      args[1]?.signal?.throwIfAborted();
      return repondre(...args);
    });
    await presser('Synchroniser maintenant');
    await quitterEtRevenir();
    await presser('Arrêter le relais');
    lacher();
    for (let i = 0; i < 20; i++) await pause();
    expect([app.aLire, app.relais, app.sansRelais, relais.depots.length]).toEqual([undefined, undefined, true, depots]);
    expect(lignes(app.store)).toEqual(avant);
    expect(page()).not.toMatch(/abort/i);
  });

  it('15. au premier relais, pas encore enregistré, « Relier sans relais » arrête l’échange qui attend', async () => {
    await enConflit();
    setRelayAddress(app.store, '');
    app.lireDates();
    await rendu();
    const [avant, depots] = [lignes(app.store), relais.depots.length];
    await presser('Activer un relais');
    await presser('Activer ce relais'); // l'adresse d'avant y est restée
    await attend();
    await quitterEtRevenir();
    await presser('Inviter un autre appareil');
    await presser('Relier sans relais');
    for (let i = 0; i < 20; i++) await pause();
    expect([app.aLire, app.relais, app.sansRelais, relais.depots.length]).toEqual([undefined, undefined, true, depots]);
    expect(lignes(app.store)).toEqual(avant);
  });

  it('1 et 2. un conflit sur une donnée que cette version ne connaît pas (#43) se montre avant d’écrire', async () => {
    const a = await enConflit();
    const alix = (s: LedgerStore, site: string, n: number, name: string) => {
      const hlc = `17880000000${n}:0000:${site}`;
      s.receive([{ t: 'persons', id: 'p', hlc, v: { name } }], { senderKnowledge: {}, learn: { [site]: hlc } });
    };
    alix(app.store, 'recente', 10, 'Alix');
    alix(a, 'autre', 20, 'Alex');
    await sync(a);
    const avant = instantane();
    await presser('Synchroniser maintenant');
    await attend();
    await rendu();
    expect(page()).toMatch(/persons « Alex ».*retenu : Alex.*écarté : Alix/);
    await rienDeRecu(avant);
    await presser('Continuer');
    await attendre(() => app.conflicts.length === 2, 'l’écriture');
    expect(app.store.query('SELECT id, data FROM extra_rows')).toEqual([{ id: 'p', data: '{"name":"Alex"}' }]);
  });

  it('8, 2 et 7. en direct : l’échange attend la lecture, puis se termine comme sans conflit', async () => {
    const a = await enConflit();
    let lire!: () => void;
    const { chezA } = await enDirect(a, { show: () => new Promise((lu) => (lire = lu)) });
    await attend();
    await rendu();
    expect(page()).toMatch(VUS);
    await presser('Continuer');
    await attendre(() => app.conflicts.length === 1, 'l’écriture');
    expect(page()).not.toContain('Relié avec');
    lire();
    await chezA;
    await attendre(() => page().includes('Relié avec Tablette'), 'la fin');
    expect(page()).toMatch(/1 lignes reçues, 1 envoyées, 1 modifiées des deux côtés \(ci-dessus\)/);
    expect(lignes(a)).toEqual(lignes(app.store));
    expect(app.conflicts).toHaveLength(1);
  });

  it('9 et 7. en direct, un échange qui échoue après avoir écrit le dit, avec le nombre de lignes, et l’écran les montre', async () => {
    const a = await enConflit();
    let envois = 0;
    let couper: (() => void) | undefined;
    // A ne dit pas « bye », puis se déconnecte.
    const { arret } = await enDirect(a, {}, (la) => {
      ici.onClose = (cb) => (couper = cb);
      return { ...la, send: (m) => (++envois > 3 ? undefined : la.send(m)) };
    });
    await attend();
    await presser('Continuer');
    await attendre(() => aLEcran('neuve') === 'Reçue avec', 'les données reçues');
    couper!();
    await attendre(() => page().includes('n’a pas abouti'), 'l’échec');
    expect(page()).toContain('Connexion directe : 1 lignes reçues, 1 modifiées des deux côtés (ci-dessus). L’échange n’a pas abouti.');
    expect([app.conflicts.length, page().includes('écarté : vu par A')]).toEqual([1, true]);
    arret.abort();
  });
});
