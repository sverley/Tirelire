/**
 * Tests du codeur de #941 : par les seules commandes, un groupe se fait, échange, radie et se retrouve, par un relais local et par
 * fichier. Données et clés inventées (D84).
 */
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { demanderParRelais, entrerParFichier, entrerParRelais, hote, nommer, paquet, Poste } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
beforeEach(async () => {
  relais = await new RelaisDEssai().demarrer();
});
afterEach(() => relais.arreter());

const accordes = async (...tous: Poste[]) => {
  const lignes = await tous[0]!.lignes();
  for (const p of tous) {
    expect(await p.lignes(), p.nom).toEqual(lignes);
    expect(p.cle(), p.nom).toBe(tous[0]!.cle());
    expect(p.membres().map((m) => m.name).sort(), p.nom).toEqual(tous.map((x) => x.nom).sort());
  }
  return lignes;
};

describe('[niveau 4] #941 · entrer, échanger et radier par les commandes', () => {
  it('3 à 8, 10, 13 à 15. par le relais : deux entrent, écrivent chacun, l’un est radié, les autres convergent sans geste', async () => {
    const h = await hote('Salon', relais.adresse);
    const [b, c] = [await nommer('Bureau'), await nommer('Cuisine')];
    const p = await h.bien('inviter');
    expect(relais.requetes).toHaveLength(0);
    expect(p).toMatchObject({ written: false, relay: relais.adresse });
    expect(p['toSend'][0].relay).toBe(relais.adresse);
    expect(existsSync(h.chemin('budget.sqlite.invitation.txt'))).toBe(false);

    await entrerParRelais(h, b);
    expect(await b.lignes()).toEqual(['de Salon']);
    expect(h.droits('budget.sqlite.invitation.txt')).toBe('600');
    await entrerParRelais(h, c);
    // L'hôte voit arriver chacun une fois.
    expect((await h.synchro())['arrived'].map((m: { name: string }) => m.name)).toEqual(['Cuisine']);
    expect((await h.synchro())['arrived']).toEqual([]);

    for (const [x, id] of [[h, 'un'], [b, 'deux'], [c, 'trois']] as const) await x.ecrire(id);
    for (let i = 0; i < 2; i++) for (const x of [h, b, c]) await x.synchro();
    expect((await accordes(h, b, c)).filter((l) => !l.startsWith('de '))).toEqual(['deux', 'trois', 'un']);

    await h.ecrire('quatre');
    await b.ecrire('cinq');
    const avant = relais.requetes.length;
    const cle = h.cle();
    const propose = await h.bien('radier', '--membres', h.id('Cuisine'));
    expect(propose).toMatchObject({ removes: [{ name: 'Cuisine' }], enteredThrough: [] });
    expect(h.cle()).toBe(cle);
    const r = await h.fait('radier', '--membres', h.id('Cuisine'));
    expect(r['cuts']).toMatchObject([{ relay: relais.adresse, removed: ['Cuisine'] }]);
    expect(relais.requetes).toHaveLength(avant);
    expect((await h.bien('groupe'))['cuts']).toHaveLength(1);
    expect((await h.bien('synchroniser'))['cuts']).toHaveLength(1);
    expect((await h.synchro())['cuts']).toEqual([]);
    for (let i = 0; i < 2; i++) for (const x of [b, h]) await x.synchro();
    expect(await accordes(h, b)).toEqual(expect.arrayContaining(['quatre', 'cinq']));

    // Le radié l'apprend, et le dit ensuite à toute commande qui échange ou invite.
    await c.ecrire('six');
    const v = await c.valider('synchroniser');
    expect(v).toMatchObject({ code: 3, json: { completed: false, written: true, standing: { status: 'removed' } } });
    const etat = c.contenu();
    const n = relais.requetes.length;
    for (const args of [['synchroniser'], ['inviter'], ['inviter', '--sans-relais'], ['faire-paquet'], ['changer-cle'], ['radier', '--membres', c.id('Salon')], ['approuver'], ['refuser'], ['annoncer-cle'], ['arreter-relais', '--effacer']]) {
      const x = await c.jouer(...args);
      expect(x.code, args.join(' ')).toBe(1);
      expect(x.erreur, args.join(' ')).toContain('a été radié du groupe');
    }
    expect(c.contenu()).toEqual(etat);
    expect(relais.requetes).toHaveLength(n);
    expect((await c.bien('groupe'))['standing'].status).toBe('removed');
    await c.bien('regler', '--jour', '5');

    // Il revient sous une identité neuve, et garde ce qu'il avait écrit.
    await entrerParRelais(h, c);
    for (let i = 0; i < 2; i++) for (const x of [h, b, c]) await x.synchro();
    expect(await accordes(h, b, c)).toContain('six');

    const k = await b.fait('changer-cle');
    expect(k['invitation']).toBeUndefined();
    expect(k['text']).toContain('n’ont rien à refaire');
    for (let i = 0; i < 2; i++) for (const x of [b, h, c]) await x.synchro();
    expect(h.cle()).not.toBe(cle);
    await accordes(h, b, c);
  }, 60_000);

  it('2, 4, 5, 9, 13, 16. par fichier, sans aucune requête : entrer, échanger, radier, suivre la clé', async () => {
    const h = await hote('Salon');
    const [b, c] = [await nommer('Bureau'), await nommer('Cuisine')];
    await entrerParFichier(h, b);
    await entrerParFichier(h, c);
    for (const p of [b, c]) {
      await paquet(h, p);
      await p.ecrire(`de ${p.nom}`);
      await paquet(p, h);
    }
    await paquet(h, b);
    await paquet(h, c);
    expect(await accordes(h, b, c)).toEqual(['de Bureau', 'de Cuisine', 'de Salon']);
    for (const [p, f] of [[h, 'budget.sqlite.reponse.txt'], [b, 'budget.sqlite.demande.txt']] as const) expect(p.droits(f)).toBe('600');

    const r = await h.fait('radier', '--membres', h.id('Cuisine'));
    expect(r['cuts']).toEqual([]);
    const { announcement } = await h.bien('annoncer-cle');
    expect(await b.fait('suivre-cle', '--annonce', announcement as string)).toMatchObject({ outcome: 'followed' });
    expect(await b.fait('suivre-cle', '--annonce', announcement as string)).toMatchObject({ outcome: 'known' });
    expect(await c.fait('suivre-cle', '--annonce', announcement as string)).toMatchObject({ outcome: 'removed', standing: { status: 'removed' } });
    await b.ecrire('après');
    await paquet(b, h);
    await accordes(h, b);
  });

  it('9. un texte pris pour un autre se refuse, en disant lequel donner ; un chemin du dépôt n’est pas lu', async () => {
    const h = await hote('Salon');
    const n = await nommer('Bureau');
    const { invitation } = await h.bien('inviter');
    const d = await n.fait('rejoindre', '--invitation', invitation as string);
    for (const [p, args, dit] of [
      [n, ['rejoindre', '--invitation', d['request']], 'l’invitation que montre'],
      [n, ['rejoindre', '--reponse', invitation], 'la réponse que donne'],
      [h, ['approuver', '--demande', invitation], 'la demande que montre'],
      [h, ['suivre-cle', '--annonce', invitation], 'l’annonce que donne'],
    ] as Array<[Poste, string[], string]>) {
      const avant = p.contenu();
      const r = await p.jouer(...args);
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.erreur).toContain(dit);
      expect(p.contenu()).toEqual(avant);
    }
    expect((await h.jouer('approuver', '--demande', fileURLToPath(new URL('../package.json', import.meta.url)))).code).toBe(2);
    expect((await h.jouer('inviter', '--sortie', fileURLToPath(new URL('../i.txt', import.meta.url)))).code).toBe(2);
    for (const e of ['entree', 'accueil', 'cle', 'reponse', 'rejoindre']) {
      const secret = 'Zm9v'.repeat(12);
      const r = await h.jouer('approuver', '--demande', `#${e}=${secret}`);
      expect(r.code).toBe(2);
      expect(r.erreur).not.toContain(secret);
    }
  });
});

describe('[niveau 4] #941 · demander, approuver, refuser, annuler', () => {
  it('4, 5. la demande ne change que ce qui est à côté du fichier ; annulée ou refusée, il est comme avant', async () => {
    const h = await hote('Salon');
    const n = await nommer('Bureau');
    const [fichier, etat] = [n.lire('budget.sqlite'), n.instance()];
    const { invitation } = await h.bien('inviter');
    const propose = await n.bien('rejoindre', '--invitation', invitation as string);
    expect(propose['text']).toContain('approuvé');
    expect(propose['number']).toBeUndefined();
    expect(n.instance()).toEqual(etat);
    const un = await n.fait('rejoindre', '--invitation', invitation as string);
    expect(un['number']).toMatch(/^\d{4} ?\d{4}$/);
    const deux = await n.fait('rejoindre', '--invitation', invitation as string);
    expect(deux).toMatchObject({ number: un['number'], alreadyAsked: true });
    expect((await n.bien('groupe'))['request']).toMatchObject({ number: un['number'], host: 'Salon' });
    expect(n.lire('budget.sqlite')).toBe(fichier);
    await n.bien('rejoindre', '--annuler');
    expect([n.lire('budget.sqlite'), n.instance()]).toEqual([fichier, etat]);

    const trois = await n.fait('rejoindre', '--invitation', invitation as string);
    const refus = await h.fait('refuser', '--demande', trois['request'] as string);
    expect(await n.fait('rejoindre', '--reponse', refus['reply'] as string)).toMatchObject({ accepted: false });
    expect([n.lire('budget.sqlite'), n.instance()]).toEqual([fichier, etat]);
    expect(h.membres()).toHaveLength(1);
  });

  it('4. un chemin sans fichier en reçoit un, vierge, qui garde sa demande jusqu’à l’accord', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = new Poste('neuf');
    await entrerParRelais(h, n);
    expect(await n.lignes()).toEqual(['de Salon']);
    expect((await h.bien('groupe'))['members'].map((m: { name: string }) => m.name).sort()).toEqual(['Salon', 'un appareil sans nom']);
  });

  it('7. ce qui se valide est la demande montrée ; deux demandeurs, une invitation annulée : rien ne s’approuve', async () => {
    const h = await hote('Salon');
    const [b, c] = [await nommer('Bureau'), await nommer('Cuisine')];
    const { invitation } = await h.bien('inviter');
    const [db, dc] = [await b.fait('rejoindre', '--invitation', invitation as string), await c.fait('rejoindre', '--invitation', invitation as string)];
    writeFileSync(h.chemin('d.txt'), b.lire('budget.sqlite.demande.txt'));
    const p = await h.bien('approuver', '--demande', 'd.txt');
    expect(p['asking']).toMatchObject({ name: 'Bureau', kind: 'appareil', number: db['number'], alreadyMember: null, removed: false });
    expect(p['asking'].text).toContain('N’approuvez que si');
    writeFileSync(h.chemin('d.txt'), c.lire('budget.sqlite.demande.txt'));
    const avant = h.contenu();
    expect((await h.jouer('approuver', '--demande', 'd.txt', '--valider', p['proposal'] as string)).code).toBe(1);
    expect(h.contenu()).toEqual(avant);
    // L'hôte lit les deux : la première est retenue, la seconde le brouille.
    await h.parLeCoeur(() => undefined);
    const { readEntryRequest } = await import('../src/index.js');
    const s = await h.ouvrir();
    await readEntryRequest(s, b.lire('budget.sqlite.demande.txt'));
    const etat = s.instanceState();
    await h.parLeCoeur((x) => x.setLocal('entry_invitation', etat.local!['entry_invitation']));
    const deux = await h.jouer('approuver', '--demande', dc['request'] as string);
    expect(deux.code).toBe(1);
    expect(deux.erreur).toContain('Deux appareils différents');
    await h.bien('inviter', '--annuler');
    const fini = await h.jouer('approuver', '--demande', db['request'] as string);
    expect(fini.erreur).toContain('annulée');
    expect(h.membres()).toHaveLength(1);
  });

  it('8, 11. la réponse attend son relais, et part à un appel suivant', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await demanderParRelais(h, n);
    await h.synchro();
    expect((await h.fait('approuver'))['next']).toContain('prochaine synchronisation');
    expect((await h.bien('groupe'))['repliesLeft']).toMatchObject([{ name: 'Bureau', accepted: true, relay: relais.adresse }]);
    relais.avant = () => ({ code: 503 });
    expect((await h.valider('synchroniser')).code).not.toBe(0);
    delete relais.avant;
    expect((await h.synchro())['repliesLeft']).toEqual([]);
    expect((await n.synchro())['entry'].status).toBe('approved');
    expect(await n.lignes()).toEqual(['de Salon']);
  });

  it('3. le relais ne répond pas : pas d’invitation, et cela se dit ; --sans-relais ne lui demande rien', async () => {
    const h = await hote('Salon', relais.adresse);
    relais.avant = () => ({ code: 503 });
    const r = await h.valider('inviter');
    expect(r.code).toBe(1);
    expect(r.erreur).toContain('Aucune invitation n’est faite');
    expect(existsSync(h.chemin('budget.sqlite.invitation.txt'))).toBe(false);
    const n = relais.requetes.length;
    expect(await h.bien('inviter', '--sans-relais')).toMatchObject({ written: true });
    expect(relais.requetes).toHaveLength(n);
  });

  it('16, 18. une invitation périmée ne sert plus, et la première commande qui écrit en oublie le secret', async () => {
    const h = await hote('Salon');
    const n = await nommer('Bureau');
    const { invitation } = await h.bien('inviter');
    const d = await n.fait('rejoindre', '--invitation', invitation as string);
    await h.parLeCoeur((s) => {
      const v = JSON.parse(s.getLocal('entry_invitation')!) as { current: { at: number; until: number } };
      v.current.at -= 3_600_000;
      v.current.until -= 3_600_000;
      s.setLocal('entry_invitation', JSON.stringify(v));
    });
    expect((await h.jouer('approuver', '--demande', d['request'] as string)).erreur).toContain('périmée');
    expect(h.instance().local['entry_invitation']).toContain('secret');
    await h.bien('appareil', '--nom', 'Salon');
    expect(h.instance().local['entry_invitation']).not.toContain('secret');
  });
});
