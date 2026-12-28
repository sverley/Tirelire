// Harnais d'audit de #932, hors registre, au niveau 2 : l'identité dans le temps. Le reste est dans `membres-932-harnais.test.ts`.
// Test du codeur retenu et complété par l'auditeur. Données et clés inventées (D84).
import { describe, expect, it } from 'vitest';
import { instanceApresRemplacement, instanceIdentity, LedgerStore, memberList, startGroup } from '../src/index.js';
import { CLE } from './jeu-d-essai.js';
import { groupe, instance, restaurer, SQL } from './membres-932-essai.js';

describe('[niveau 2] #932 · l’identité dans le temps', () => {
  it('3. gardée d’une ouverture à l’autre ; une par instance et par jeu ; 22. oubliée quand le jeu change ; 21. absente d’un fichier ouvert ailleurs', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const id = instanceIdentity(a);
    expect(instanceIdentity(b).id).not.toBe(id.id);
    const rouverte = await LedgerStore.create({ sqlJs: SQL, bytes: a.export(), instance: JSON.parse(JSON.stringify(a.instanceState())) });
    expect(instanceIdentity(rouverte)).toEqual(id);
    expect(memberList(rouverte)).toEqual(memberList(a));
    const ailleurs = await LedgerStore.create({ sqlJs: SQL, bytes: a.export() });
    expect(memberList(ailleurs)).toBeUndefined();
    expect(instanceIdentity(ailleurs).id).not.toBe(id.id);
    // 22. Tout effacer, ou un autre jeu à la place : l'état ne nomme plus ce jeu.
    const efface = await LedgerStore.create({ sqlJs: SQL, instance: instanceApresRemplacement(a.instanceState()) });
    expect([memberList(efface), efface.getLocal('identity_secret'), efface.getLocal('unknown_authors')]).toEqual([undefined, undefined, undefined]);
    // Un autre jeu, ou l'exemple, à la place : le fichier qui s'ouvre n'est pas celui que nomme l'état.
    const autre = await LedgerStore.create({ sqlJs: SQL });
    const change = await LedgerStore.create({ sqlJs: SQL, bytes: autre.export(), verifier: true, instance: instanceApresRemplacement(a.instanceState()) });
    expect([memberList(change), change.getLocal('identity_secret')]).toEqual([undefined, undefined]);
    // Une copie du même jeu, elle, garde tout.
    const meme = await restaurer(a, a.export(), 'a2');
    expect([instanceIdentity(meme), memberList(meme)]).toEqual([id, memberList(a)]);
    const vierge = await instance('z');
    startGroup(vierge);
    vierge.joinDataset('11111111-7a4d-4e6b-9c05-1d2e3f4a5b6c', CLE);
    expect([memberList(vierge), vierge.getLocal('identity_secret')]).toEqual([undefined, undefined]);
  });
});
