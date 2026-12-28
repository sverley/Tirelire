// Harnais d'audit de #741, hors registre : les messages, demander, répondre, et la ligne de commande (tests du codeur
// retenus, et complétés). Au registre (I8), niveaux 0 et 1 : `demande-et-lignes-741-harnais.test.ts`, à côté.
// L'écran : `apps/web/test/donnees-demandees-741-ecran-harnais.test.ts`.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { cheminInstance, executer } from '../bin/commandes.js';
import { awaitingRest, exportBundle, FORMAT_VERSION, importBundle, lastDepositRead, LedgerStore, makeBundleFile, memoryTransportPair, nextDeposit, openMessage, receiveDeposits, requestRest, runSync, sealMessage, type StateBundle, type SyncMessage } from '../src/index.js';
import { dansSonJeu, relierLeFichier } from './jeu-d-essai.js';
import { direct, ecrire, etat, hote, invite, lignes, ouvrir, Salon, signe, types, unTrou, voyage } from './salon-d-essai.js';

const SQL = await initSqlJs();

describe('[niveau 2] #741 · 1 et 2. les messages', () => {
  it('l’en-tête, un champ inconnu ignoré, et ce qui se refuse sans rien écrire', async () => {
    const a = await hote('a');
    ecrire(a, 'un');
    const b = await invite(a, 'b');
    const p = voyage(exportBundle(a, undefined, 'Téléphone'));
    expect(Object.keys(p).sort()).toEqual(['appareils', 'base', 'dataset', 'format', 'knowledge', 'min', 'name', 'rows', 'sentAt', 'site', 'type', 'version']);
    expect(p).toMatchObject({ format: 'tirelire-etat', version: FORMAT_VERSION, min: FORMAT_VERSION, type: 'lignes', base: {} });
    const avant = etat(b);
    const { min: _, ...sansMin } = p;
    const refus: Array<[string, unknown, RegExp]> = [
      ['min trop grand', { ...p, version: FORMAT_VERSION + 2, min: FORMAT_VERSION + 1 }, /plus récente.*mettez à jour Tirelire sur cet appareil/],
      ['version plus ancienne', { ...p, version: FORMAT_VERSION - 1, min: FORMAT_VERSION - 1 }, /antérieure.*sur l’autre appareil/],
      ['un paquet de #740', { ...sansMin, type: 'paquet' }, /antérieure.*sur l’autre appareil/],
      ['un ancien type', { ...p, type: 'changes' }, /complet/],
      ['une demande par fichier', { ...p, type: 'demande' }, /complet/],
      ['un savoir illisible', { ...p, knowledge: { a: 'x' } }, /complet/],
      ['une horloge d’une autre instance', { ...p, base: { z: p.knowledge['a'] } }, /complet/],
    ];
    for (const [nom, m, dit] of refus) {
      expect(() => importBundle(b, m as StateBundle), nom).toThrow(dit);
      expect(etat(b), nom).toEqual(avant);
      // Au relais, le dépôt en cause se passe, ou arrête la lecture s'il est trop récent ; rien n'en est écrit (#673).
      const c = await invite(a, `c ${nom}`);
      const vierge = etat(c);
      const trop = nom === 'min trop grand';
      const lu = receiveDeposits(c, [{ id: 1, signed: signe(a, nom.startsWith('une demande') ? { ...p, type: 'demande', knowledge: 3 } : m) }]);
      expect([lu.skipped, lu.tooRecent, lu.applied, lastDepositRead(c)], nom).toEqual(trop ? [0, true, 0, 0] : [1, false, 0, 1]);
      expect(etat(c), nom).toEqual(vierge);
    }
    // Une version plus récente qu'on sait lire, avec un champ de plus.
    expect(importBundle(b, { ...p, version: FORMAT_VERSION + 1, inconnu: 1 } as never).applied).toBe(1);
  });
});

describe('[niveau 2] #741 · 2. en direct', () => {
  it('un message d’avant ces messages se refuse en le disant à l’autre', async () => {
    const a = await hote('a');
    const b = await invite(a, 'b');
    const [x, y] = memoryTransportPair();
    const recus: SyncMessage[] = [];
    y.onMessage((e) => void openMessage(a, e).then((m) => recus.push(m as SyncMessage)));
    const rendu = runSync(a, x).catch((e: Error) => e.message);
    await y.send(await sealMessage(b, { format: 'tirelire-etat', version: FORMAT_VERSION, dataset: a.datasetId, site: 'b', type: 'hello', knowledge: {} }));
    expect(await rendu).toMatch(/version antérieure/);
    await expect.poll(() => recus.at(-1)).toMatchObject({ type: 'bye', refused: expect.stringMatching(/version antérieure/) });
  });
});

describe('[niveau 2] #741 · 5 à 8. recevoir, demander, répondre', () => {
  it('couvert, ou en attente : lus ensemble, un paquet que les autres rendent applicable s’applique, quel que soit l’ordre', async () => {
    const a = await hote('a');
    const b = await invite(a, 'b');
    ecrire(a, 'un');
    const p1 = voyage(exportBundle(a));
    const k1 = a.getKnowledge();
    ecrire(a, 'deux');
    const p2 = voyage(exportBundle(a, k1));
    expect(receiveDeposits(b, [{ id: 1, signed: signe(a, p2) }, { id: 2, signed: signe(a, p1) }]).applied).toBe(2);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('ce qui attend sans rien porter de nouveau n’est pas un manque', async () => {
    const { salon, a, b } = await unTrou(false);
    const c = await invite(a, 'c');
    ecrire(c, 'de-c');
    // C répond à une demande d'A que B n'a pas les moyens d'appliquer, mais dont elle sait déjà tout le savoir.
    await direct(b, c);
    const message = { ...exportBundle(c, a.getKnowledge()), knowledge: c.getKnowledge() };
    receiveDeposits(b, [{ id: salon.dernier + 1, signed: signe(c, message) }]);
    expect(nextDeposit(b)?.message.type).toBe('lignes'); // l'écho de ce qu'elle tient de C
    nextDeposit(b)!.accepted(salon.dernier + 2);
    expect(nextDeposit(b)).toBeUndefined();
  });

  it('la demande se dépose en rejoignant, après ses propres changements ; elle survit à la fermeture, et une réponse sans ligne suffit', async () => {
    const salon = new Salon();
    const a = await hote('a');
    ecrire(a, 'un');
    expect(types(salon.synchroniser(a).deposes)).toEqual(['lignes']); // qui invite ne demande rien
    const d = await ouvrir(a.export());
    d.setLocal('dataset_key', undefined);
    dansSonJeu(d); // le fichier ouvert ailleurs, qui prend la clé
    ecrire(d, 'de-d');
    expect(types(salon.synchroniser(d).deposes)).toEqual(['lignes', 'demande']);
    const d2 = await LedgerStore.create({ sqlJs: SQL, bytes: d.export(), instance: voyage(d.instanceState()) });
    expect(d2.siteId).toBe(d.siteId);
    expect(awaitingRest(d2)).toBe(true);
    expect(salon.synchroniser(d2).deposes).toEqual([]);
    salon.synchroniser(a);
    salon.synchroniser(d2);
    expect(awaitingRest(d2)).toBe(false);
    // Rien de plus à dire : la réponse part quand même, vide.
    requestRest(d2);
    expect(types(salon.synchroniser(d2).deposes)).toEqual(['demande']);
    const vide = salon.synchroniser(a).deposes;
    expect(vide).toEqual([expect.objectContaining({ type: 'lignes', rows: [], base: d2.getKnowledge() })]);
    salon.synchroniser(d2);
    expect(awaitingRest(d2)).toBe(false);
  });

  it('une demande perdue se redépose dès qu’un dépôt d’une autre instance l’a suivie', async () => {
    const { salon, a, b } = await unTrou();
    salon.synchroniser(b);
    salon.perdreLeDernier();
    expect(salon.synchroniser(a).deposes).toEqual([]);
    expect(salon.synchroniser(b).deposes).toEqual([]);
    ecrire(a, 'encore');
    salon.synchroniser(a);
    expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
    salon.synchroniser(a);
    salon.synchroniser(b);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('une seule répond quand la première sait tout ; interrompue avant de répondre, une instance répond à la synchronisation suivante', async () => {
    const { salon, a, b } = await unTrou();
    const c = await invite(a, 'c');
    await direct(a, c);
    for (const s of [c, a, c, b, a, c]) salon.synchroniser(s);
    requestRest(b);
    salon.synchroniser(b);
    salon.lire(a);
    expect(types(salon.synchroniser(c).deposes)).toEqual(['lignes']);
    // A, interrompue après sa lecture, lit la réponse de C : elle n'a plus à répondre.
    expect(salon.synchroniser(a).deposes).toEqual([]);

    salon.synchroniser(b);
    requestRest(b);
    expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
    salon.lire(a);
    const a2 = await LedgerStore.create({ sqlJs: SQL, bytes: a.export(), instance: voyage(a.instanceState()) });
    expect(types(salon.synchroniser(a2).deposes)).toEqual(['lignes']);
    // Sa réponse n'a pas déplacé le départ de ses dépôts ordinaires.
    ecrire(a2, 'ensuite');
    const [ordinaire] = salon.synchroniser(a2).deposes as StateBundle[];
    expect(ordinaire!.rows.map((r) => r.id)).toEqual(['ensuite']);
  });
});

describe.each(['direct', 'fichier'])('[niveau 2] #741 · 19. ce qui attend ne s’oublie pas, et s’éteint (%s)', (voie) => {
  const echange = async (b: LedgerStore, autre: LedgerStore) => {
    if (voie === 'direct') await direct(b, autre);
    else importBundle(b, voyage(exportBundle(autre)));
  };

  it.each([false, true])('celle qui l’apporte l’éteint (demande déjà déposée : %s)', async (deposee) => {
    const { salon, a, b } = await unTrou();
    if (deposee) salon.synchroniser(b);
    else salon.lire(b);
    await echange(b, a);
    expect(lignes(b)).toEqual(lignes(a));
    expect(awaitingRest(b)).toBe(false);
    expect(types(salon.synchroniser(b).deposes)).not.toContain('demande');
  });

  it('ce que plus personne n’a ne se redemande pas sans fin : la réponse au relais éteint le besoin', async () => {
    const { salon, a, b } = await unTrou();
    const c = await invite(a, 'c');
    salon.synchroniser(c);
    salon.lire(b);
    await echange(b, c); // A n'est plus jamais ouverte
    expect(types(salon.synchroniser(b).deposes)).toContain('demande');
    for (const s of [c, b, c, b]) salon.synchroniser(s);
    expect(awaitingRest(b)).toBe(false);
    for (const s of [c, b]) expect(salon.synchroniser(s).deposes).toEqual([]);
    expect(lignes(b)).toEqual(lignes(c));
  });
});

describe('[niveau 2] #741 · 4 et 16. la ligne de commande', () => {
  it('recevoir-paquet refuse, code 1 et sans rien écrire, un paquet qui suppose connu ce que le fichier n’a pas ; un de toutes les données passe', async () => {
    const a = await hote('a');
    ecrire(a, 'un');
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-741-'));
    const fichier = join(dossier, 'budget.sqlite');
    writeFileSync(fichier, a.export());
    await relierLeFichier(fichier, [a]);
    ecrire(a, 'perdu');
    a.notePeer('b', a.getKnowledge());
    ecrire(a, 'suite');
    writeFileSync(join(dossier, 'partiel.json'), (await makeBundleFile(a, 'b')).text);
    writeFileSync(join(dossier, 'tout.json'), (await makeBundleFile(a)).text);
    const recevoir = async (paquet: string, ...suite: string[]) => {
      let [sortie, erreur] = ['', ''];
      const code = await executer(['recevoir-paquet', fichier, '--paquet', join(dossier, paquet), ...suite], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, sortie, erreur };
    };
    const tel = () => [fichier, cheminInstance(fichier)].map((f) => readFileSync(f).toString('base64'));
    const avant = tel();
    const refus = await recevoir('partiel.json');
    expect([refus.code, refus.sortie]).toEqual([1, '']);
    expect(refus.erreur).toMatch(/Rien n’a été écrit\. Demandez à l’autre appareil un paquet de toutes les données/);
    expect(tel()).toEqual(avant);
    const propose = await recevoir('tout.json');
    expect(propose.code, propose.erreur).toBe(0);
    expect(JSON.parse(propose.sortie)).toMatchObject({ applied: 2, ignored: 1 });
    expect((await recevoir('tout.json', '--valider', (JSON.parse(propose.sortie) as { proposal: string }).proposal)).code).toBe(0);
    expect(lignes(await ouvrir(new Uint8Array(readFileSync(fichier))))).toEqual(lignes(a));
  });
});
