// @vitest-environment jsdom
/** #925, à l'écran, sans navigateur : inviter, demander, comparer, approuver ; par le relais. Tests du codeur. Données inventées (D84). */
import { describe, expect, it, vi } from 'vitest';
import {
  createInvitation, currentEntryRequest, enteredThroughMembers, entryRequestText, groupStanding, INVITATION_LIFE_MS, inviteThroughRelay, inviteToGroup, keyAnnouncementText, memberList,
  readEntryInvitation, readEntryReply, refuseEntry, currentInvitation, relaySync, removeMembers, requestEntry, serveEntryThroughRelay, setRelayAddress, syncGroup, type LedgerStore,
} from '@tirelire/core';
import { app, attendre, pause, rouvrirLApplication, rendu } from './ecran';
import { nommerLAppareil } from '../src/lib/nomDeLAppareil';
import { approuver, commencer, demander, ecrire, faireEntrer, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';
import { approuverIci, bouton, champ, confirmer, inviterPar, inviterSansRelais, lire, membres, montree, nombre, ouvrir, page, presser, remplir, valeur, vienne } from './groupeDEssai';

const parRelais = { kind: 'appareil', name: 'Ordinateur' } as const;
/** Un autre appareil, qui a tout déposé et invite. */
async function autre() {
  const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
  ecrire(a, 'chez-a');
  return { a, texte: await inviteThroughRelay(a, RELAIS.url, parRelais) };
}

describe('[niveau 4] #925 · inviter par le relais', () => {
  it('5, 6, 8 · l’invitation, le nombre, l’approbation confirmée, puis « Relié avec »', async () => {
    await ouvrir();
    expect(page()).not.toContain('Changer la clé');
    const texte = await inviterPar(RELAIS.url);
    expect(page()).toMatch(/ne donne accès à rien sans votre approbation.*un seul appareil, jusqu’à \d\d:\d\d/);
    const b = await neuf('bbbbbbbbbbbb');
    ecrire(b, 'de-b');
    // Un appareil qui a ses propres données ne rejoint pas : celui-ci est vierge.
    const c = await neuf('cccccccccccc');
    const n = await demander(c, texte, 'Portable');
    await vienne('« Portable » demande à entrer');
    expect(nombre()).toBe(n);
    expect(memberList(app.store)!.members).toHaveLength(1);
    await presser('Approuver');
    await confirmer('mauvais');
    await attendre(() => !!document.querySelector('[aria-label="Confirmer"] [role="alert"]'), 'le refus');
    // La passkey d'un autre profil n'est pas celle de celui-ci.
    await expect(app.confirmer({ passkey: new Uint8Array(32).fill(7) })).rejects.toThrow();
    expect(memberList(app.store)!.members).toHaveLength(1);
    await confirmer();
    await vienne('La réponse est au relais');
    expect(membres()).toContain('Portable');
    await syncGroup(c, RELAIS.url, { name: 'Portable' });
    await vienne('Relié avec Portable');
    expect(lignes(c)).toEqual(lignes(app.store));
    expect([montree(), bouton('Approuver')]).toEqual([undefined, undefined]);
  }, 40_000);
});

describe('[niveau 4] #925 · rejoindre par le relais', () => {
  it('10 à 12, 9 · rien avant « Rejoindre » ; le nombre se retrouve ; approuvé, tout arrive', async () => {
    const { a, texte } = await autre();
    await ouvrir(false);
    relais.requetes = [];
    app.invitationRecue = texte;
    await rendu();
    expect(page()).toMatch(/Ordinateur/);
    expect(page()).toContain('Ce qu’il ne voit jamais');
    expect(relais.requetes).toEqual([]);
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    const n = nombre();
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    await attendre(() => !!nombre(), 'le nombre');
    expect(nombre()).toBe(n);
    expect([app.aLaCle, app.relais]).toEqual([false, undefined]);
    await approuver(a);
    await vienne('Relié avec Ordinateur');
    await attendre(() => lignes(app.store).length === lignes(a).length, 'les lignes');
    await sync(a);
    expect(lignes(a)).toEqual(lignes(app.store));
    expect([app.relais, champ('Invitation reçue')?.value]).toEqual([RELAIS.url, '']);
  }, 40_000);

  it('12 · refusée : cela se dit, et tout est comme avant ; annulée, de même', async () => {
    const { a, texte } = await autre();
    await ouvrir(false);
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    await presser('Annuler la demande');
    await lire('tout est comme avant');
    expect([currentEntryRequest(app.store), app.aLaCle, bouton('Rejoindre')?.disabled]).toEqual([undefined, false, true]);
    app.invitationRecue = await inviteThroughRelay(a, RELAIS.url, parRelais);
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    await vienne('En attente d’être approuvé');
    for (let i = 0; i < 50 && !currentInvitation(a)?.asking; i++) {
      await pause();
      await serveEntryThroughRelay(a);
    }
    refuseEntry(a, currentInvitation(a)!.asking!);
    await serveEntryThroughRelay(a);
    await vienne('refusé');
    expect([app.aLaCle, app.relais, !!nombre()]).toEqual([false, undefined, false]);
  }, 40_000);

  it('12 · sans réponse après dix minutes, l’écran le dit, et propose de recommencer', async () => {
    const { texte } = await autre();
    await ouvrir(false);
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    vi.setSystemTime(Date.now() + INVITATION_LIFE_MS + 1000);
    app.lireDates();
    await rendu();
    expect([nombre(), !!bouton('Regarder encore une fois')]).toEqual(['', true]);
    await presser('Recommencer');
    await attendre(() => !!champ('Invitation reçue'), 'le champ');
    expect(currentEntryRequest(app.store)).toBeUndefined();
  }, 40_000);

  it('13 · un autre jeu s’ouvre à côté ; annulée, il s’en va, et celui d’avant se rouvre', async () => {
    const { a, texte } = await autre();
    await ouvrir();
    const premier = app.jeu;
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await attendre(() => app.jeu !== premier && !!nombre(), 'le jeu ajouté');
    await presser('Annuler la demande');
    await attendre(() => app.jeu === premier && app.ready, 'le retour');
    await attendre(() => app.jeux.length === 1, 'le retrait');
    expect(app.ledger.categories.map((c) => c.id)).toEqual(['ici']);
    await lire('tout est comme avant');
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await attendre(() => app.jeu !== premier && !!nombre(), 'le jeu ajouté');
    await attendre(() => (relais.requetes.filter((r) => r.methode === 'POST').length > 0), 'le dépôt');
    await new Promise((r) => setTimeout(r, 200));
    await approuver(a).catch(() => undefined);
    void a;
  }, 40_000);
});

describe('[niveau 4] #925 · 16. par texte seul', () => {
  it('l’application invite et approuve ; un texte au mauvais endroit se dit ; la suite mène aux paquets', async () => {
    await ouvrir();
    const texte = await inviterSansRelais();
    const b = await neuf('bbbbbbbbbbbb');
    requestEntry(b, readEntryInvitation(texte), { name: 'Portable' });
    await remplir('Demande de l’autre appareil', texte);
    await presser('Lire la demande');
    await attendre(() => !!document.querySelector('[role="alert"]'), 'le refus');
    await remplir('Demande de l’autre appareil', await entryRequestText(b));
    await presser('Lire la demande');
    await approuverIci();
    await presser('Copier la réponse');
    await attendre(() => !!valeur('Réponse (texte)'), 'la réponse');
    expect(await readEntryReply(b, valeur('Réponse (texte)')!)).toMatchObject({ accepted: true });
    await presser('C’est donné');
    await presser('Ouvrir les paquets, dans Réglages');
    await attendre(() => !!bouton('Exporter un paquet'), 'les paquets');
    expect(relais.requetes).toEqual([]);
  }, 40_000);

  it('l’application demande, et lit la réponse', async () => {
    const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
    ecrire(a, 'chez-a');
    await ouvrir(false);
    app.invitationRecue = inviteToGroup(a, { ...parRelais });
    await rendu();
    await presser('Rejoindre');
    await presser('Copier ma demande');
    await attendre(() => !!valeur('Votre demande (texte)'), 'la demande');
    const { readEntryRequest, approveEntry, entryReplyText } = await import('@tirelire/core');
    await readEntryRequest(a, valeur('Votre demande (texte)')!);
    expect(currentInvitation(a)!.asking!.number).toBe(nombre());
    approveEntry(a, currentInvitation(a)!.asking!);
    await remplir('Réponse de l’appareil qui invite', (await entryReplyText(a))!.text);
    await presser('Lire la réponse');
    await lire('Ouvrir les paquets, dans Réglages');
    expect([app.aLaCle, membres()?.length, relais.requetes]).toEqual([true, 2, []]);
  }, 40_000);
});

/** L'application et d'autres appareils, dans un même groupe, au calme. */
async function enGroupe(...noms: string[]): Promise<LedgerStore[]> {
  await ouvrir();
  nommerLAppareil('Téléphone');
  app.switchTab('plan');
  await rendu();
  app.go('sync');
  await rendu();
  commencer(app.store, 'Téléphone');
  setRelayAddress(app.store, RELAIS.url);
  const autres: LedgerStore[] = [];
  for (const [i, n] of noms.entries()) {
    const x = await neuf(`${'bcdef'[i]}`.repeat(12));
    await faireEntrer(app.store, x, n);
    autres.push(x);
  }
  for (let i = 0; i < 3; i++) for (const s of [app.store, ...autres]) await sync(s);
  app.reload();
  await rendu();
  return autres;
}

describe('[niveau 4] #925 · 17 à 24. les appareils du groupe', () => {
  it('17 et 18 · la liste : le nom, qui l’a fait entrer, vu ou non ; le nom de cet appareil suit chez les autres', async () => {
    const [b] = await enGroupe('Portable');
    expect(page()).toMatch(/cet appareil A commencé le groupe, le \d+ \S+ 2026/);
    expect(page()).toMatch(/Portable Approuvé par cet appareil, le .*Vu d’ici le/);
    await remplir('Nom de l\'appareil', 'Mon téléphone');
    await presser('Enregistrer');
    await presser('Synchroniser maintenant');
    await lire('lignes déposées');
    await sync(b!);
    expect(memberList(b!)!.members.map((m) => m.name)).toContain('Mon téléphone');
  }, 40_000);

  it('20, 21, 23 · radier : ce que cela fait, ceux qu’il a fait entrer, confirmé ; la coupure part seule, et les autres continuent', async () => {
    const [b, c] = await enGroupe('Portable', 'Tablette');
    const d = await neuf('dddddddddddd');
    await faireEntrer(b!, d, 'Vieux');
    for (let i = 0; i < 2; i++) for (const s of [b!, d, app.store, c!]) await sync(s);
    app.reload();
    await rendu();
    expect(enteredThroughMembers(app.store, [memberList(app.store)!.members.find((m) => m.name === 'Portable')!.id]).map((m) => m.name)).toEqual(['Vieux']);
    await presser('Radier Portable');
    expect(page()).toContain('Vieux');
    expect(document.querySelector<HTMLInputElement>('fieldset input')!.checked).toBe(false);
    await presser('Renoncer');
    expect(membres()).toHaveLength(4);
    await presser('Radier Portable');
    await presser('Radier cet appareil');
    await confirmer();
    await lire('« Portable » : radié. Vos autres appareils n’ont rien à refaire.');
    await lire('La coupure est finie');
    expect(membres()).toEqual(expect.arrayContaining(['Tablette', 'Vieux']));
    expect(membres()).toHaveLength(3);
    ecrire(app.store, 'apres');
    await sync(app.store);
    await sync(c!);
    await sync(d);
    await sync(b!);
    expect([lignes(c!), lignes(d)]).toEqual([lignes(app.store), lignes(app.store)]);
    expect([groupStanding(b!)?.status, b!.load().categories.some((x) => x.id === 'apres')]).toEqual(['removed', false]);
  }, 60_000);

  it('21 · le relais muet : de qui, à quel relais, et cela se redit ; une synchronisation suivante la finit', async () => {
    await enGroupe('Portable');
    relais.muet = true;
    await presser('Radier Portable');
    await presser('Radier cet appareil');
    await confirmer();
    await lire('« Portable » : radié');
    await attendre(() => app.groupe.cuts.length === 1, 'la coupure');
    expect(app.groupe.cuts[0]!.text).toMatch(/Portable.*relais\.exemple\.invalid/);
    app.switchTab('plan');
    await rendu();
    app.go('sync');
    await rendu();
    expect(page()).toContain(app.groupe.cuts[0]!.text.replace(/\s+/g, ' '));
    expect(page()).toContain('un appareil radié peut encore y lire');
    relais.muet = false;
    await presser('Synchroniser maintenant');
    await attendre(() => app.groupe.cuts.length === 0, 'la fin de la coupure');
  }, 40_000);

  it('22 et 24 · sans relais, l’annonce se copie et se colle ; le radié le dit en tête, et ne propose que d’être invité', async () => {
    const [b, c] = await enGroupe('Portable', 'Tablette');
    removeMembers(b!, [memberList(b!)!.members.find((m) => m.name === 'Tablette')!.id]);
    app.invitationRecue = await keyAnnouncementText(b!);
    await rendu();
    await presser('Lire l’annonce');
    await lire('cet appareil continue avec les autres');
    expect(membres()).toHaveLength(2);
    removeMembers(b!, [memberList(b!)!.members.find((m) => m.name !== 'Portable')!.id]);
    app.invitationRecue = await keyAnnouncementText(b!);
    await rendu();
    await presser('Lire l’annonce');
    await lire('Cet appareil a été radié du groupe');
    expect(['Synchroniser maintenant', 'Inviter un autre appareil', 'Radier Portable'].map(bouton)).toEqual([undefined, undefined, undefined]);
    expect(champ('Invitation reçue')).toBeTruthy();
    app.go('settings');
    await rendu();
    expect([bouton('Exporter un paquet'), page().includes('radié du groupe')]).toEqual([undefined, true]);
    void c;
  }, 40_000);
});

describe('[niveau 4] #925 · 1 à 3. un jeu d’avant', () => {
  it('le dit en tête, n’échange plus rien, et la première invitation avertit ; renoncer ne change rien ; continuer commence le groupe', async () => {
    await ouvrir();
    createInvitation(app.store);
    setRelayAddress(app.store, RELAIS.url);
    app.reload();
    app.lireDates();
    await rendu();
    expect(page()).toContain('Vos appareils sont à approuver, une fois');
    expect(bouton('Synchroniser maintenant')).toBeUndefined();
    app.go('settings');
    await rendu();
    expect(bouton('Exporter un paquet')).toBeUndefined();
    await presser('Ouvrir Synchronisation');
    await presser('Inviter un autre appareil');
    expect(page()).toContain('même si personne ne répond');
    await presser('Renoncer');
    expect([memberList(app.store), relais.requetes]).toEqual([undefined, []]);
    relais.muet = true;
    await presser('Inviter un autre appareil');
    await presser('Continuer');
    await attendre(() => !!bouton('Continuer sans relais'), 'l’échec');
    expect(memberList(app.store)).toBeUndefined();
    relais.muet = false;
    await presser('Réessayer');
    await attendre(() => !!montree(), 'l’invitation');
    expect([memberList(app.store)?.members.length, app.aApprouver]).toEqual([1, false]);
  }, 40_000);
});
