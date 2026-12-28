// Harnais d'audit de #933, hors registre, au niveau 2 : les règles de l'entrée. Le reste est dans `entree-933-harnais.test.ts`.
// Tests du codeur retenus et complétés par l'auditeur. Données et clés inventées (D84).
// Le nom de chaque test commence par le point du « Fait quand » qu'il tranche.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  entryRequestText, inviteThroughRelay, makeBundleFile, memberList, pursueEntryThroughRelay, readEntryInvitation, readEntryReply, readEntryRequest, requestEntry, serveEntryThroughRelay,
  type LedgerStore,
} from '../src/index.js';
import { roomOfKey } from '../src/enveloppe.js';
import { approuver, dAvant, inviter, parRelais, parTexte, vierge } from './entree-933-essai.js';
import { instance, tout } from './membres-932-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

const lireKid = (f: { text: string }) => (JSON.parse(f.text) as { kid: string }).kid;
const salonDe = (secret: string) => `/r/${roomOfKey(secret)}`;
const secretDe = (invitation: string) => readEntryInvitation(invitation).secret;
let relais: RelaisDEssai;
beforeEach(async () => (relais = await new RelaisDEssai().demarrer()));
afterEach(() => relais.arreter());
const auRelais = (h: LedgerStore) => inviteThroughRelay(h, relais.adresse, { kind: 'appareil' });

describe('[niveau 2] #933 · les règles de l’entrée', () => {
  it('4. seul un appareil invite ; pas un assistant, ni qui sait sa clé remplacée', async () => {
    const h = await instance('h');
    const assistant = await vierge('l');
    await parTexte(h, assistant, { kind: 'assistant' });
    expect(() => inviter(assistant)).toThrow(/appareil de confiance/);
    h.setLocal('replaced_keys', JSON.stringify([lireKid(await makeBundleFile(h))]));
    expect(() => inviter(h)).toThrow(/clé/);
  });

  it('17. la nature est celle qu’a choisie l’hôte ; un assistant réapprouvé en appareil le reste, et garde son entrée', async () => {
    const h = await instance('h');
    const n = await vierge('n');
    await parTexte(h, n, { kind: 'assistant' });
    const entree = memberList(h)!.members.find((m) => m.site === n.siteId)!;
    expect(entree.kind).toBe('assistant');
    await parTexte(h, n);
    expect(memberList(h)!.members.find((m) => m.id === entree.id)).toMatchObject({ kind: 'assistant', at: entree.at, by: entree.by });
  });

  it('23. un relais qui ne sait pas fermer : la réponse y est un dépôt, l’entrée reste unique', async () => {
    relais.sachantFermer = false;
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    const invitation = await auRelais(h);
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
    const invitation = await auRelais(h);
    requestEntry(n, readEntryInvitation(invitation), { relay: true });
    await pursueEntryThroughRelay(n);
    await serveEntryThroughRelay(h);
    const s = relais.salons.get(salonDe(secretDe(invitation)))!;
    [s.depots, s.ferme] = [[{ id: ++s.latest, site: 'pirate', envelope: { rien: 1 } }], true];
    expect((await pursueEntryThroughRelay(n)).status).toBe('closed');
    approuver(h);
    expect((await serveEntryThroughRelay(h)).closed).toHaveLength(1);
    expect((await parRelais(h, n, await auRelais(h))).accepted).toBe(true);
  });

  it('28. un texte pris pour un autre se refuse en disant lequel coller', async () => {
    const h = await instance('h');
    const n = await vierge('n');
    const invitation = inviter(h);
    requestEntry(n, readEntryInvitation(invitation));
    const demande = await entryRequestText(n);
    const avant = [tout(h), tout(n)];
    await expect(readEntryRequest(h, invitation)).rejects.toThrow(/est une invitation\. Collez ici, en entier, la demande/);
    await expect(readEntryReply(n, demande)).rejects.toThrow(/est une demande d’entrer\. Collez ici, en entier, la réponse/);
    expect(() => readEntryInvitation(demande)).toThrow(/Collez ici, en entier, l’invitation/);
    await expect(readEntryReply(n, (await makeBundleFile(h)).text)).rejects.toThrow(/est un paquet/);
    expect([tout(h), tout(n)]).toEqual(avant);
  });
});
