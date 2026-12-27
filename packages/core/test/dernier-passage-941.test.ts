/**
 * Tests du codeur de #941, points 12 et 17 : le dernier passage connu d'un membre, au cœur et par la commande, et ce que dit une
 * instance hors du groupe, ou un assistant. Données et clés inventées (D84).
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { changeDatasetKey, groupView, instanceApresRemplacement, instanceIdentity, LedgerStore, makeBundleFile, memberList, receiveBundleFile, removeMembers, setRelayAddress, startGroup } from '../src/index.js';
import { noteStanding } from '../src/radier.js';
import { direct, ecrire, entrer, groupe, instance, SQL } from './membres-932-essai.js';
import { entrerParFichier, hote, nommer, paquet, Poste } from './groupe-941-essai.js';
import { Cercle } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

const vu = (s: LedgerStore, de: LedgerStore) => groupView(s).members!.find((m) => m.id === instanceIdentity(de).id)!.lastSeen;
const envoi = async (de: LedgerStore) => (await makeBundleFile(de)).text;

describe('[niveau 4] #941 · le dernier passage connu', () => {
  it('jamais lu, puis l’heure du message le plus récent, par fichier ; un message d’avant ne le recule pas, un écarté ne compte pas', async () => {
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

  it('une heure en avance vaut l’heure de sa lecture, et le même message relu plus tard n’avance rien', async () => {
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

  it('par le relais, en direct et par l’annonce d’une clé changée', async () => {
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

/** `b` entre dans le groupe de `a`, chacun à son heure. */
function groupeDe(a: LedgerStore, b: LedgerStore) {
  startGroup(a, 'a');
  entrer(a, b);
}

describe('[niveau 4] #941 · point 17 : hors du groupe, et un assistant', () => {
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
