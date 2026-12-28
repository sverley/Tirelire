/**
 * La ligne de commande et les passkeys d'un groupe (#944, points 17 à 19) : elle les montre, les radie et reconnaît qui est entré par elles, sans en demander ni en accepter une. Données et
 * clés inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { aide } from '../bin/commandes.js';
import { addPasskey, LedgerStore } from '../src/index.js';
import { hote, nommer, entrerParRelais } from './groupe-941-essai.js';
import { essai, neuf, SECRET } from './passkey-944-essai.js';

const e = essai();

describe('[niveau 4] #944 · la ligne de commande et les passkeys', () => {
  it('18, 19. « groupe » montre la passkey et ceux qu’elle a fait entrer ; « synchroniser » nomme le nouveau et elle', async () => {
    const h = await hote('Ordi', e().relais.adresse);
    const n = await nommer('Tablette');
    await entrerParRelais(h, n);
    await h.parLeCoeur((s) => addPasskey(s, SECRET, 'iCloud'));
    const s = await h.ouvrir();
    await (await import('../src/index.js')).updateKeyring(s, SECRET);
    h.poser(s);
    s.close();
    await h.synchro();
    const tel: LedgerStore = await neuf('tel');
    expect(await e().entrer(tel, 'Téléphone')).toMatchObject({ entered: true, complete: true });

    const { arrived } = await h.synchro();
    expect(arrived).toEqual([{ id: expect.any(String), name: 'Téléphone', kind: 'appareil', enteredBy: { id: h.id('iCloud'), name: 'iCloud' } }]);
    const { members } = await h.bien('groupe');
    const passkey = members.find((m: any) => m.kind === 'passkey');
    expect(passkey).toMatchObject({ name: 'iCloud', enteredBy: { name: 'Ordi' }, lastSeen: null, letIn: [{ id: h.id('Téléphone'), name: 'Téléphone' }] });
    expect(passkey.lastSeenText).toMatch(/ne se synchronise pas/);
    expect(members.find((m: any) => m.name === 'Téléphone')).toMatchObject({ enteredBy: { name: 'iCloud' } });
    expect(members.find((m: any) => m.name === 'Téléphone')).not.toHaveProperty('letIn');

    // Radier un appareil : il pourrait rentrer par elle.
    const parAppareil = await h.bien('radier', '--membres', h.id('Tablette'));
    expect(parAppareil).toMatchObject({ passkeys: [{ id: h.id('iCloud'), name: 'iCloud' }], text: expect.stringMatching(/S’il porte une passkey du groupe, il peut rentrer par elle : « iCloud »/) });
    const lesDeux = await h.bien('radier', '--membres', `${h.id('Tablette')},${h.id('iCloud')}`);
    expect(lesDeux).not.toHaveProperty('passkeys');
    expect(lesDeux['text']).not.toMatch(/peut rentrer/);
    // Radier la passkey : ce qui ne la concerne pas ne se dit pas.
    const id = h.id('iCloud');
    const parPasskey = await h.bien('radier', '--membres', id);
    expect(parPasskey).toMatchObject({ removes: [{ name: 'iCloud', kind: 'passkey' }], enteredThrough: [{ name: 'Téléphone' }] });
    expect(parPasskey['text']).toMatch(/La clé change.*Téléphone/);
    expect(parPasskey['text']).not.toMatch(/déposé au relais|données qu’il a déjà reçues|se synchronise encore/);
    expect((await h.fait('radier', '--membres', id))['text']).toMatch(/« iCloud » : radiée\. La clé a changé/);
    await h.synchro();
    await n.synchro();
    expect(n.cle()).toBe(h.cle());
    expect((await n.bien('groupe'))['members'].map((m: any) => m.name).sort()).toEqual(['Ordi', 'Tablette', 'Téléphone']);
  }, 30_000);

  it('17, 19. aucune commande ne demande une passkey, ni ne nomme le trousseau', () => {
    expect(aide()).not.toMatch(/--passkey|--secret|trousseau/i);
  });
});
