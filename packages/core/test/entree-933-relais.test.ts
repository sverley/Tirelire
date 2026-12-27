/**
 * Tests du codeur de #933 : commencer un groupe, entrer et se mettre à jour par un relais. Chaque nom porte le point du « Fait
 * quand » qu'il vérifie. Données et clés inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { beginGroupThroughRelay, cancelInvitation, currentInvitation, instanceIdentity, inviteThroughRelay, inviteToGroup, memberList, needsNewInvitation, pursueEntryThroughRelay, readEntryInvitation, refuseEntry, relayAddress, relayRoom, relaySync, requestEntry, serveEntryThroughRelay, type LedgerStore } from '../src/index.js';
import { roomOfKey } from '../src/enveloppe.js';
import { approuver, calmer, dAvant, parRelais, parTexte, rouvrir, vierge } from './entree-933-essai.js';
import { CLE, JEU } from './jeu-d-essai.js';
import { ecrire, lignes, noms, tout } from './membres-932-essai.js';
import { RelaisDEssai, type Requete } from './relais-d-essai.js';

let relais: RelaisDEssai;
beforeEach(async () => (relais = await new RelaisDEssai().demarrer()));
afterEach(() => relais.arreter());
const inviter = (h: LedgerStore, kind: 'appareil' | 'assistant' = 'appareil') => inviteThroughRelay(h, relais.adresse, { kind });
const salonDe = (cle: string) => `/r/${roomOfKey(cle)}`;
const secretDe = (invitation: string) => readEntryInvitation(invitation).secret;
const cle = (s: LedgerStore) => s.getLocal('dataset_key')!;
/** Le relais fait ce qu'on lui demande, mais sa réponse n'arrive pas, une fois. */
function reponsePerdue(quand: (r: Requete) => boolean) {
  let fait = false;
  relais.avant = (r) => {
    if (fait || !quand(r)) return undefined;
    fait = true;
    const chemin = new URL(r.chemin, relais.adresse).pathname;
    const s = relais.salons.get(chemin) ?? { generation: 'g', latest: 0, depots: [] };
    relais.salons.set(chemin, s);
    if (r.methode === 'DELETE') [s.depots, s.ferme] = [[], true];
    s.depots.push({ id: ++s.latest, ...r.corps! });
    return { code: 503 };
  };
}

describe('[niveau 4] #933 · entrer par le relais', () => {
  it('22, 23. l’hôte fermé après la réponse, le nouveau a tout ; le salon de rencontre ne garde que la réponse, fermé', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    const invitation = await inviter(h);
    expect(relais.salons.get(salonDe(cle(h)))!.depots.length).toBeGreaterThan(0);
    expect(await parRelais(h, n, invitation)).toMatchObject({ accepted: true, effect: 'join' });
    const rencontre = relais.salons.get(salonDe(secretDe(invitation)))!;
    expect([rencontre.ferme, rencontre.depots.length]).toEqual([true, 1]);
    expect(relayAddress(n)).toBe(relais.adresse);
    await relaySync(n, { url: relais.adresse });
    expect(noms(n)).toEqual(['de h']);
    expect((await relaySync(h, { url: relais.adresse })).asking.map((x) => x.site)).toEqual([n.siteId]);
    expect(currentInvitation(h)).toMatchObject({ status: 'served' });
  });

  it('22. ce que l’hôte avait déposé a expiré : il redépose tout avant d’inviter', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    await inviter(h);
    ecrire(h, 'plus tard');
    await relaySync(h, { url: relais.adresse });
    relais.salons.get(salonDe(cle(h)))!.depots.shift();
    const n = await vierge('n');
    await parRelais(h, n, await inviter(h));
    await relaySync(n, { url: relais.adresse });
    expect(noms(n)).toEqual(['de h', 'plus tard']);
  });

  it('24. le relais ne voit ni le jeu, ni un nom, ni un id, ni rien qui lie les deux salons', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    relais.requetes = [];
    await parRelais(h, n, await inviter(h));
    await relaySync(n, { url: relais.adresse });
    const vu = JSON.stringify(relais.requetes);
    for (const secret of [JEU, cle(h), instanceIdentity(h).id, instanceIdentity(n).id, n.siteId]) expect(vu).not.toContain(secret);
    const parSalon = new Map<string, Set<string>>();
    for (const r of relais.requetes) {
      const u = new URL(r.chemin, relais.adresse);
      const s = parSalon.get(u.pathname) ?? new Set();
      parSalon.set(u.pathname, s);
      for (const x of [u.searchParams.get('site'), r.corps?.site, r.corps?.envelope['kid'] as string | undefined]) if (x) s.add(x);
    }
    const [neuf, rencontre] = [parSalon.get(salonDe(cle(h)))!, [...parSalon].find(([p]) => p !== salonDe(cle(h)) && p !== salonDe(CLE))![1]];
    expect([...neuf].filter((x) => rencontre.has(x))).toEqual([]);
  });

  it('21, 24. interrompue à chaque étape, l’approbation se reprend ; jamais la clé sans être dans la liste déposée', async () => {
    for (const etape of ['avant tout', 'liste non déposée', 'réponse du relais perdue']) {
      const [h0] = (await dAvant(relais, 'h')) as [LedgerStore];
      const n = await vierge('n');
      requestEntry(n, readEntryInvitation(await inviter(h0)), { relay: true });
      await pursueEntryThroughRelay(n);
      await serveEntryThroughRelay(h0);
      approuver(h0);
      if (etape === 'liste non déposée') {
        relais.avant = (r) => (r.methode === 'POST' ? { code: 503 } : undefined);
        await expect(serveEntryThroughRelay(h0)).rejects.toThrow();
        expect((await pursueEntryThroughRelay(n)).status).toBe('waiting');
      }
      if (etape === 'réponse du relais perdue') {
        reponsePerdue((r) => r.methode === 'DELETE');
        await expect(serveEntryThroughRelay(h0)).rejects.toThrow(/essai suivant/);
      }
      delete relais.avant;
      const h = await rouvrir(h0, () => Date.now() + 3_600_000);
      expect(await serveEntryThroughRelay(h)).toMatchObject({ closed: [] });
      expect(h.getLocal('entry_replies')).toBeUndefined();
      const { reply } = await pursueEntryThroughRelay(n);
      expect([etape, reply?.accepted]).toEqual([etape, true]);
      await relaySync(n, { url: relais.adresse });
      expect(noms(n)).toEqual(['de h']);
      await relais.arreter();
      relais = await new RelaisDEssai().demarrer();
    }
  });

  it('23. un relais qui ne sait pas fermer : la réponse y est un dépôt, l’entrée reste unique', async () => {
    relais.sachantFermer = false;
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    const invitation = await inviter(h);
    expect((await parRelais(h, n, invitation)).accepted).toBe(true);
    const x = await vierge('x');
    requestEntry(x, readEntryInvitation(invitation), { relay: true });
    await pursueEntryThroughRelay(x);
    expect((await serveEntryThroughRelay(h)).invitation).toMatchObject({ status: 'served' });
    expect(memberList(h)!.members).toHaveLength(2);
  });

  it('23. fermé sans réponse valable : le nouveau et l’hôte l’apprennent, et une nouvelle invitation le répare', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    const invitation = await inviter(h);
    requestEntry(n, readEntryInvitation(invitation), { relay: true });
    await pursueEntryThroughRelay(n);
    await serveEntryThroughRelay(h);
    const s = relais.salons.get(salonDe(secretDe(invitation)))!;
    [s.depots, s.ferme] = [[{ id: ++s.latest, site: 'pirate', envelope: { rien: 1 } }], true];
    expect((await pursueEntryThroughRelay(n)).status).toBe('closed');
    approuver(h);
    expect((await serveEntryThroughRelay(h)).closed).toHaveLength(1);
    expect((await parRelais(h, n, await inviter(h))).accepted).toBe(true);
  });

  it('9, 11, 16. refusé par le relais ; deux demandeurs au salon, puis par texte', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    const avant = tout(n);
    requestEntry(n, readEntryInvitation(await inviter(h)), { relay: true });
    await pursueEntryThroughRelay(n);
    refuseEntry(h, (await serveEntryThroughRelay(h)).invitation!.asking!);
    await serveEntryThroughRelay(h);
    expect((await pursueEntryThroughRelay(n)).reply).toMatchObject({ accepted: false, reason: 'refuse' });
    expect(tout(n)).toBe(avant);
    const invitation = await inviter(h);
    const x = await vierge('x');
    for (const s of [n, x]) {
      requestEntry(s, readEntryInvitation(invitation), { relay: true });
      await pursueEntryThroughRelay(s);
    }
    expect((await serveEntryThroughRelay(h)).invitation?.status).toBe('several');
    cancelInvitation(h);
    expect((await serveEntryThroughRelay(h)).invitation?.status).toBe('cancelled');
  });

  it('27. par texte pour une invitation qui porte un relais : le nouveau n’en prend pas le relais', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    const { entryRequestText, readEntryRequest, entryReplyText, readEntryReply } = await import('../src/index.js');
    requestEntry(n, readEntryInvitation(await inviter(h)));
    relais.requetes = [];
    await readEntryRequest(h, await entryRequestText(n));
    approuver(h);
    await readEntryReply(n, (await entryReplyText(h))!.text);
    expect([relais.requetes, relayAddress(n)]).toEqual([[], undefined]);
  });
});

describe('[niveau 4] #933 · commencer et se mettre à jour', () => {
  it('30, 33. trois instances d’avant, modifiées chacune de son côté, convergent sans perte ; l’annonce est en v 1', async () => {
    const [a, b, c] = (await dAvant(relais, 'a', 'b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(b, 'b déposé');
    await relaySync(b, { url: relais.adresse });
    ecrire(b, 'b gardé');
    ecrire(c, 'c gardé');
    ecrire(a, 'a gardé');
    const invitation = await inviter(a);
    expect(noms(a)).toContain('b déposé');
    const ancien = relais.salons.get(salonDe(CLE))!;
    expect([ancien.ferme, ancien.depots.map((d) => (d.envelope as { v: number }).v)]).toEqual([true, [1]]);
    for (const s of [b, c]) {
      expect((await relaySync(s, { url: relais.adresse })).keyReplaced).toBe(true);
      expect(needsNewInvitation(s)).toBe(true);
    }
    expect(await parRelais(a, b, invitation)).toMatchObject({ effect: 'key' });
    expect((await parTexte(b, c)).accepted).toBe(true); // approuvé par un autre, sans relais
    await calmer(relais, a, b, c);
    expect(noms(a)).toEqual(['a gardé', 'b déposé', 'b gardé', 'c gardé', 'de a', 'de b', 'de c']);
    for (const s of [b, c]) expect(lignes(s)).toEqual(lignes(a));
  });

  it('31. le relais muet, ou la clé remplacée ailleurs : rien ne commence ; la réponse perdue, on réessaie', async () => {
    const [a, b] = (await dAvant(relais, 'a', 'b')) as [LedgerStore, LedgerStore];
    const etat = () => [cle(a), memberList(a), currentInvitation(a), a.getLocal('rooms_to_notify')];
    const avant = etat();
    relais.avant = (r) => (r.methode === 'DELETE' ? { code: 503 } : undefined);
    await expect(inviter(a)).rejects.toThrow(/Rien n’a commencé/);
    expect(etat()).toEqual(avant);
    reponsePerdue((r) => r.methode === 'DELETE');
    await expect(inviter(a)).rejects.toThrow(/Rien n’a commencé/);
    expect(etat()).toEqual(avant);
    delete relais.avant;
    const rouvert = await rouvrir(a);
    await inviter(rouvert);
    expect(memberList(rouvert)!.members).toHaveLength(1);
    // B arrive second.
    await expect(inviter(b)).rejects.toThrow(/clé/);
    expect([cle(b), memberList(b), needsNewInvitation(b)]).toEqual([CLE, undefined, true]);
  });

  it('30, 31. un dépôt trop récent, ou un conflit pas encore vu : rien ne commence ; ce qui a été lu reste acquis', async () => {
    const [a, b] = (await dAvant(relais, 'a', 'b')) as [LedgerStore, LedgerStore];
    ecrire(b, 'commun', 'b');
    await relaySync(b, { url: relais.adresse });
    ecrire(a, 'commun', 'a');
    let vus = 0;
    await expect(inviteThroughRelay(a, relais.adresse, { kind: 'appareil', show: async (x) => ((vus += x.conflicts.length), Promise.reject(new Error('quitté'))) })).rejects.toThrow('quitté');
    expect([vus, cle(a), memberList(a), relais.salons.get(salonDe(CLE))!.ferme]).toEqual([1, CLE, undefined, undefined]);
    const s = relais.salons.get(salonDe(CLE))!;
    s.depots.push({ id: ++s.latest, site: 'z', envelope: { ...(s.depots[0]!.envelope as object), v: 9, iv: 'AAAAAAAAAAAAAAAA' } });
    ecrire(b, 'avant lui');
    await expect(inviter(a)).rejects.toThrow(/plus récente.*Rien n’a commencé/);
    expect([cle(a), memberList(a), s.ferme]).toEqual([CLE, undefined, undefined]);
    expect(noms(a)).toContain('de b');
  });

  it('31. deux appareils commencent en même temps : le premier à fermer l’emporte', async () => {
    const [a, b] = (await dAvant(relais, 'a', 'b')) as [LedgerStore, LedgerStore];
    let fait = false;
    relais.avant = async (r) => {
      if (fait || r.methode !== 'DELETE') return;
      fait = true;
      await beginGroupThroughRelay(b);
    };
    await expect(inviter(a)).rejects.toThrow(/clé/);
    expect([memberList(a), needsNewInvitation(a), !!memberList(b)]).toEqual([undefined, true, true]);
    delete relais.avant;
    ecrire(a, 'à a');
    await parRelais(b, a, await inviter(b));
    await calmer(relais, a, b);
    expect(noms(b)).toEqual(['de a', 'de b', 'à a'].sort());
  });

  it('32. commencé sans le relais : rien ne part ; l’ancien salon se ferme à la synchronisation suivante, en v 1', async () => {
    const [a, b] = (await dAvant(relais, 'a', 'b')) as [LedgerStore, LedgerStore];
    relais.requetes = [];
    inviteToGroup(a, { kind: 'appareil', withoutRelay: true });
    expect(relais.requetes).toEqual([]);
    await relaySync(a, { url: relais.adresse });
    expect(relais.salons.get(salonDe(CLE))!.depots.map((d) => (d.envelope as { v: number }).v)).toEqual([1]);
    expect((await relaySync(b, { url: relais.adresse })).keyReplaced).toBe(true);
    expect(relayRoom(a)).toBe(roomOfKey(cle(a)));
  });
});
