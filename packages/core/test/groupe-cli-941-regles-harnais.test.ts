// Harnais d'audit de #941, hors registre, au niveau 2 : les règles de chaque commande et le dernier passage connu. Le reste est dans `groupe-cli-941-harnais.test.ts`.
// Tests du codeur retenus et complétés par l'auditeur. Données et clés inventées (D84).
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche.
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeDatasetKey, groupView, instanceApresRemplacement, instanceIdentity, LedgerStore, makeBundleFile, memberList, receiveBundleFile, removeMembers, setRelayAddress, startGroup } from '../src/index.js';
import { noteStanding } from '../src/radier.js';
import { demanderParRelais, entrerParFichier, entrerParRelais, hote, nommer, paquet, Poste } from './groupe-941-essai.js';
import { direct, ecrire, entrer, groupe, instance, SQL } from './membres-932-essai.js';
import { Cercle } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

// Chaque commande ouvre et réécrit un fichier : sur une machine chargée, cinq secondes n'y suffisent pas.
vi.setConfig({ testTimeout: 60_000 });

let relais: RelaisDEssai;
beforeEach(async () => {
  relais = await new RelaisDEssai().demarrer();
});
afterEach(() => relais.arreter());

const vu = (s: LedgerStore, de: LedgerStore) => groupView(s).members!.find((m) => m.id === instanceIdentity(de).id)!.lastSeen;
const envoi = async (de: LedgerStore) => (await makeBundleFile(de)).text;

/** `b` entre dans le groupe de `a`, chacun à son heure. */
function groupeDe(a: LedgerStore, b: LedgerStore) {
  startGroup(a, 'a');
  entrer(a, b);
}

/** Recule de tant ce que l'instance garde de l'entrée, comme si l'heure avait passé. */
const vieillir = (p: Poste, ms: number) =>
  p.parLeCoeur((s) => {
    for (const cle of ['entry_invitation', 'entry_replies', 'entry_request']) {
      const v = s.getLocal(cle);
      if (v) s.setLocal(cle, v.replace(/"(at|until)":(\d{13})/g, (_, k: string, n: string) => `"${k}":${Number(n) - ms}`));
    }
  });

describe('[niveau 2] #941 · inviter, demander, approuver, refuser', () => {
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

  it('8. approuvée à temps, la réponse part et se lit encore une heure après', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await demanderParRelais(h, n);
    await h.synchro();
    await h.fait('approuver');
    for (const p of [h, n]) await vieillir(p, 3_600_000);
    expect((await h.synchro())['repliesLeft']).toEqual([]);
    expect((await n.synchro())['entry']).toMatchObject({ status: 'approved' });
    expect(await n.lignes()).toEqual(['de Salon']);
  });

  it('3. la proposition d’inviter ne dit partir que ce qui part : la réponse due à un autre attend synchroniser', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await demanderParRelais(h, n);
    await h.synchro();
    await h.fait('approuver');
    const { toSend } = await h.bien('inviter');
    await h.fait('inviter');
    expect((await h.bien('groupe'))['repliesLeft']).toMatchObject([{ name: 'Bureau' }]);
    expect(JSON.stringify(toSend)).not.toContain('La réponse, chiffrée');
  });

  it('3. la proposition d’inviter dit chaque relais où quelque chose part, avec son avertissement : une coupure peut rester à l’ancien', async () => {
    const h = await hote('Salon', relais.adresse);
    const c = await nommer('Cuisine');
    await entrerParRelais(h, c);
    await h.fait('radier', '--membres', h.id('Cuisine'));
    const neuf = await new RelaisDEssai().demarrer();
    try {
      await h.parLeCoeur((s) => setRelayAddress(s, neuf.adresse));
      const p = await h.bien('inviter');
      const avant = relais.requetes.length;
      await h.fait('inviter');
      expect(relais.requetes.length).toBeGreaterThan(avant);
      expect(p['toSend'].map((e: { relay: string }) => e.relay).sort()).toEqual([relais.adresse, neuf.adresse].sort());
      for (const ou of [neuf.adresse, relais.adresse]) expect(p['warning'].join(' '), ou).toContain(ou);
    } finally {
      await neuf.arreter();
    }
  });
});

describe('[niveau 2] #941 · radier, et ce qui reste à couper', () => {
  it('7, 13. la proposition nomme ceux que le radié a fait entrer, sans les radier ; radié, il ne peut qu’être refusé', async () => {
    const h = await hote('Salon');
    const [b, c, d] = [await nommer('Bureau'), await nommer('Cuisine'), await nommer('Grenier')];
    await entrerParFichier(h, b);
    await entrerParFichier(b, c);
    await entrerParFichier(c, d);
    await paquet(c, b);
    await paquet(b, h);
    const p = await h.bien('radier', '--membres', h.id('Bureau'));
    expect(p['enteredThrough'].map((m: { name: string }) => m.name).sort()).toEqual(['Cuisine', 'Grenier']);
    for (const dit of ['ne reprend pas', '« Cuisine »', '« Grenier »']) expect(p['text']).toContain(dit);
    for (const m of [h.id('Salon'), 'inconnu']) expect((await h.jouer('radier', '--membres', m)).code).toBe(1);
    await h.fait('radier', '--membres', h.id('Bureau'));
    expect(h.membres().map((m) => m.name).sort()).toEqual(['Cuisine', 'Grenier', 'Salon']);

    const { invitation } = await h.bien('inviter');
    const { request } = await b.fait('rejoindre', '--invitation', invitation as string);
    const avant = h.contenu();
    const r = await h.jouer('approuver', '--demande', request as string);
    expect(r).toMatchObject({ code: 1 });
    expect(r.erreur).toContain('ne peut qu’être refusé');
    expect(h.contenu()).toEqual(avant);
    expect((await h.bien('refuser', '--demande', request as string))['asking']).toMatchObject({ name: 'Bureau', removed: true });
  });

  it('14. arreter-relais --effacer dit la coupure qui reste et la finit d’abord : le radié n’y lit plus rien', async () => {
    const [h, c] = [await hote('Salon', relais.adresse), await nommer('Cuisine')];
    await entrerParRelais(h, c);
    await h.synchro();
    await h.fait('radier', '--membres', h.id('Cuisine'));
    const avant = relais.requetes.length;
    const p = await h.bien('arreter-relais', '--effacer');
    expect(p['cuts']).toMatchObject([{ relay: relais.adresse, removed: ['Cuisine'] }]);
    expect(relais.requetes).toHaveLength(avant);
    const f = await h.fait('arreter-relais', '--effacer');
    expect(f).toMatchObject({ erased: true });
    expect((await h.bien('groupe'))['cuts']).toEqual([]);
    expect((await c.valider('synchroniser')).json).toMatchObject({ standing: { status: 'removed' } });
  }, 60_000);
});

describe('[niveau 2] #941 · la liste et le dernier passage connu', () => {
  it('12. jamais lu, puis l’heure du message le plus récent, par fichier ; un message d’avant ne le recule pas, un écarté ne compte pas', async () => {
    let t = Date.parse('2026-05-01T10:00:00.000Z');
    const [a, b] = [await instance('a', () => t), await instance('b', () => t)];
    groupeDe(a, b);
    expect(vu(a, b)).toBeUndefined();
    expect(vu(a, a)).toBeUndefined();
    ecrire(b, 'un');
    const un = await envoi(b);
    const heure = t;
    t += 60_000;
    const deux = await envoi(b);
    t += 3_600_000;
    await receiveBundleFile(a, deux);
    expect(vu(a, b)).toBe(heure + 60_000);
    await receiveBundleFile(a, un);
    expect(vu(a, b)).toBe(heure + 60_000);
    const trois = JSON.parse(await envoi(b)) as { blob: string };
    await expect(receiveBundleFile(a, JSON.stringify({ ...trois, blob: `A${trois.blob.slice(1)}` }))).rejects.toThrow();
    expect(vu(a, b)).toBe(heure + 60_000);
    // Rouverte, puis restaurée : il reste. Il n'est ni dans le fichier, ni dans un paquet.
    const octets = a.export();
    const rouverte = await LedgerStore.create({ sqlJs: SQL, bytes: octets, instance: a.instanceState(), now: () => t });
    expect(vu(rouverte, b)).toBe(heure + 60_000);
    const restauree = await LedgerStore.create({ sqlJs: SQL, bytes: octets, instance: instanceApresRemplacement(a.instanceState()), now: () => t });
    expect(vu(restauree, b)).toBe(heure + 60_000);
    expect(new TextDecoder('latin1').decode(octets)).not.toContain('last_seen');
    // Un autre jeu l'oublie.
    const autre = await LedgerStore.create({ sqlJs: SQL, instance: a.instanceState() });
    expect(autre.getLocal('last_seen')).toBeUndefined();
  });

  it('12. une heure en avance vaut l’heure de sa lecture, et le même message relu plus tard n’avance rien', async () => {
    let t = Date.parse('2026-05-01T10:00:00.000Z');
    const avance = 3 * 86_400_000;
    const [a, b] = [await instance('a', () => t), await instance('b', () => t + avance)];
    groupeDe(a, b);
    const m = await envoi(b);
    await receiveBundleFile(a, m);
    expect(vu(a, b)).toBe(t);
    const lu = t;
    t += 86_400_000;
    await receiveBundleFile(a, m);
    expect(vu(a, b)).toBe(lu);
    await receiveBundleFile(a, await envoi(b));
    expect(vu(a, b)).toBe(t);
    // L'heure d'ici recule : jamais plus tard qu'elle.
    t -= 3 * 86_400_000;
    expect(vu(a, b)).toBe(t);
  });

  it('12. par le relais, en direct et par l’annonce d’une clé changée', async () => {
    const relais = await new RelaisDEssai().demarrer();
    try {
      const cercle = new Cercle(relais);
      const [a, b, c] = (await cercle.groupe('a', 'b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
      for (const s of [b, c]) expect(vu(a, s)).toBeTypeOf('number');
      for (const s of [a, b, c]) s.setLocal('last_seen', undefined);
      removeMembers(b, [instanceIdentity(c).id]);
      await cercle.sync(b);
      await cercle.sync(a);
      expect(vu(a, b)).toBeTypeOf('number');
      expect(groupView(a).members!.some((m) => m.id === instanceIdentity(c).id)).toBe(false);
      for (const s of [a, b]) s.setLocal('last_seen', undefined);
      await direct(a, b);
      expect(vu(a, b)).toBeTypeOf('number');
      expect(vu(b, a)).toBeTypeOf('number');
    } finally {
      await relais.arreter();
    }
  });

  it('11. la commande groupe rend la liste, sans rien écrire', async () => {
    const h = await hote('Salon');
    const n = await nommer('Bureau');
    await entrerParFichier(h, n);
    const [salon, bureau] = (await h.bien('groupe'))['members'] as Array<Record<string, any>>;
    expect(salon).toMatchObject({ name: 'Salon', kind: 'appareil', here: true, started: true, lastSeen: null });
    expect(bureau).toMatchObject({ name: 'Bureau', here: false, started: false, enteredBy: { id: salon!['id'], name: 'Salon' }, lastSeen: null, lastSeenText: 'Jamais lu par cette instance.' });
    expect(bureau!['enteredOn']).toMatch(/^\d{4}-\d\d-\d\d$/);
    await paquet(h, n);
    await paquet(n, h);
    const avant = h.contenu();
    const vue = await h.bien('groupe');
    expect(vue['members'][1].lastSeen).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(vue).toMatchObject({ request: null, cuts: [], standing: null, repliesLeft: [] });
    expect(h.contenu()).toEqual(avant);
    const seul = await nommer('Seul');
    expect(await seul.bien('groupe')).toMatchObject({ members: null, invitation: null });
  });
});

describe('[niveau 2] #941 · 17. hors du groupe, et un assistant', () => {
  const postesDe = async (etat: (s: LedgerStore) => void) => {
    const [a, b] = (await groupe('a'.repeat(12), 'b'.repeat(12))) as [LedgerStore, LedgerStore];
    setRelayAddress(b, 'http://127.0.0.1:9');
    etat(b);
    const p = new Poste('b');
    p.poser(b);
    writeFileSync(p.chemin('vide.json'), '{}');
    return { p, autre: instanceIdentity(a).id };
  };
  const commandes = (autre: string) => [['inviter'], ['inviter', '--sans-relais'], ['approuver'], ['radier', '--membres', autre], ['changer-cle'], ['annoncer-cle']];

  for (const [status, dit] of [['removed', 'a été radié du groupe'], ['approve', 'faites-le approuver de nouveau']] as const)
    it(`${status} : toute commande du groupe le dit, code 1, sans rien écrire`, async () => {
      const { p, autre } = await postesDe((s) => noteStanding(s, { status }));
      const avant = p.contenu();
      for (const args of [...commandes(autre), ['synchroniser'], ['faire-paquet'], ['recevoir-paquet', '--paquet', 'vide.json'], ['arreter-relais', '--effacer']]) {
        const r = await p.jouer(...args);
        expect(r.code, args.join(' ')).toBe(1);
        expect(r.erreur, args.join(' ')).toContain(dit);
      }
      expect(p.contenu()).toEqual(avant);
      expect((await p.bien('groupe'))['standing'].status).toBe(status);
      expect((await p.valider('regler', '--jour', '7')).code).toBe(0);
    });

  it('closed : rien ne s’échange, mais un appareil peut inviter sous une clé neuve', async () => {
    const { p } = await postesDe((s) => noteStanding(s, { status: 'closed' }));
    for (const args of [['synchroniser'], ['faire-paquet'], ['approuver']]) expect((await p.jouer(...args)).code, args[0]).toBe(1);
    const cle = p.cle();
    await p.fait('inviter', '--sans-relais');
    expect(p.cle()).not.toBe(cle);
  });

  it('waiting : synchroniser va lire la clé que lui remettra qui l’avait fait entrer ; d’ici là, elle le dit, code 1', async () => {
    const relais = await new RelaisDEssai().demarrer();
    try {
      const cercle = new Cercle(relais);
      const [a, b] = (await cercle.groupe('a'.repeat(12), 'b'.repeat(12))) as [LedgerStore, LedgerStore];
      const c = await instance('c'.repeat(12));
      entrer(a, c);
      setRelayAddress(c, relais.adresse);
      changeDatasetKey(b);
      await cercle.sync(b);
      await cercle.sync(c);
      const p = new Poste('c');
      p.poser(c);
      expect((await p.bien('groupe'))['standing'].status).toBe('waiting');
      const avant = p.contenu();
      const depots = () => relais.requetes.filter((r) => r.corps).length;
      const n = depots();
      const r = await p.valider('synchroniser');
      expect(r.code).toBe(1);
      expect(r.erreur).toContain('La nouvelle clé arrivera sans rien faire');
      expect(p.contenu()).toEqual(avant);
      expect(depots()).toBe(n);
      expect((await p.jouer('faire-paquet')).code).toBe(1);
      await cercle.sync(a);
      expect((await p.synchro())['standing']).toBeUndefined();
      expect(p.cle()).toBe(a.getLocal('dataset_key'));
    } finally {
      await relais.arreter();
    }
  });

  it('un assistant ne fait entrer ni ne radie personne, et ne change pas la clé', async () => {
    const { p, autre } = await postesDe((s) => {
      const list = memberList(s)!;
      const ici = instanceIdentity(s).id;
      s.setLocal('members', JSON.stringify({ ...list, members: list.members.map((m) => (m.id === ici ? { ...m, kind: 'assistant' } : m)) }));
    });
    const avant = p.contenu();
    for (const args of commandes(autre)) {
      const r = await p.jouer(...args);
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.erreur, args.join(' ')).toContain('appareil de confiance');
    }
    expect(p.contenu()).toEqual(avant);
  });
});
