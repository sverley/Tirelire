// Harnais d'audit de #941 : niveau 0, cité en entier par le registre (I7 et I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; hors registre, au niveau 2 : `groupe-cli-941-regles-harnais.test.ts`.
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche. Par les seules commandes, avec un vrai relais local ; données et clés inventées (D84).
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cheminInstance } from '../bin/commandes.js';
import { setRelayAddress, sha256Hex } from '../src/index.js';
import { demanderParRelais, entrerParFichier, entrerParRelais, hote, nommer, paquet, secretsDe, type Poste } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

// Plusieurs appareils, chaque dépôt signé et chiffré : sur une machine chargée, cinq secondes n'y suffisent pas.
vi.setConfig({ testTimeout: 60_000 });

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

const tiennent = async (lignes: string[], ...tous: Poste[]) => {
  for (const p of tous) {
    expect(await p.lignes(), p.nom).toEqual(expect.arrayContaining(lignes));
    expect(p.cle(), p.nom).toBe(tous[0]!.cle());
    expect(p.membres().map((m) => m.name).sort(), p.nom).toEqual(tous.map((x) => x.nom).sort());
  }
};

const remettre = (p: Poste, contenu: Record<string, string>) => {
  for (const f of Object.keys(p.contenu())) rmSync(p.chemin(f));
  for (const [f, v] of Object.entries(contenu)) writeFileSync(p.chemin(f), Buffer.from(v, 'base64'));
};

/** Joue la commande d'un poste en la tuant à chacune de ses requêtes, traitée ou non par le relais, puis vérifie `suite`. */
async function tueePartout(tous: Poste[], acteur: Poste, args: string[], suite: () => Promise<void>): Promise<number> {
  const depart = tous.map((p) => p.contenu());
  const salons = structuredClone(relais.salons);
  const remettreTout = () => {
    tous.forEach((p, i) => remettre(p, depart[i]!));
    relais.salons = structuredClone(salons);
  };
  relais.requetes.length = 0;
  await acteur.fait(...args);
  const total = relais.requetes.length;
  await suite();
  for (const traitee of [true, false])
    for (let k = 1; k <= total; k++) {
      remettreTout();
      let tuee: Record<string, string> | undefined;
      let n = 0;
      relais.avant = () => {
        n++;
        if (n === k) tuee = acteur.contenu();
        return n > k || (n === k && !traitee) ? { code: 503 } : undefined;
      };
      await acteur.valider(...args);
      delete relais.avant;
      expect(tuee, `requête ${k}`).toBeDefined();
      remettre(acteur, tuee!);
      try {
        await suite();
      } catch (err) {
        throw new Error(`tuée à la requête ${k} sur ${total}, ${traitee ? 'traitée' : 'non traitée'}`, { cause: err });
      }
    }
  return total;
}

async function groupe(...autres: string[]): Promise<Poste[]> {
  const h = await hote('Salon', relais.adresse);
  const tous = [h];
  for (const nom of autres) {
    const p = await nommer(nom);
    await entrerParRelais(h, p);
    tous.push(p);
  }
  for (let i = 0; i < 2; i++) for (const p of tous) await p.synchro();
  return tous;
}

/** Tuée après avoir remplacé le fichier, et avant ce qui décrit l'instance ; `casse` : ce qui attendait n'y est pas. */
async function entreDeux(casse = false) {
  const h = await hote('Salon', relais.adresse);
  const n = await nommer('Bureau');
  await entrerParRelais(h, n);
  await h.ecrire('un');
  await h.synchro();
  const avant = n.lire('budget.sqlite.instance.json');
  await n.synchro();
  const apres = n.lire('budget.sqlite.instance.json');
  const instance = cheminInstance(n.fichier);
  if (!casse) renameSync(instance, `${instance}.ecriture-${sha256Hex(avant).slice(0, 16)}-1`);
  writeFileSync(instance, avant);
  const contenu = n.contenu();
  const vue = await n.bien('groupe');
  expect(vue['instance']).toBe((JSON.parse(apres) as { instance: { siteId: string } }).instance.siteId);
  expect(n.contenu()).toEqual(contenu);
  await n.synchro();
  expect(Object.keys(n.contenu()).filter((f) => f.includes('ecriture'))).toEqual([]);
  expect(n.instance().siteId).toBe(vue['instance']);
  // Un état d'attente qui ne dit pas ce fichier ne vaut rien.
  writeFileSync(`${instance}.ecriture-${sha256Hex(readFileSync(instance, 'utf8')).slice(0, 16)}-2`, avant.replace(/"fichier": "\w+"/, '"fichier": "autre"'));
  expect((await n.bien('groupe'))['instance']).toBe(vue['instance']);
}

/** Un hôte dont la réponse attend au relais de l'invitation, qu'il a quitté depuis : pour `neuf`, ou pour aucun. */
async function relaisQuitte(neuf?: string): Promise<[Poste, Poste]> {
  const h = await hote('Salon', relais.adresse);
  const n = await nommer('Bureau');
  await demanderParRelais(h, n);
  await h.synchro();
  await h.fait('approuver');
  if (neuf) await h.parLeCoeur((s) => setRelayAddress(s, neuf));
  else await h.bien('arreter-relais');
  return [h, n];
}

/** Ce que laisse lire tout un parcours, au relais et par fichier, erreurs comprises ; `casse` : une commande a posé la clé dans un autre fichier. */
async function rienNeSort(casse = false) {
  const h = await hote('Salon', relais.adresse);
  const [b, c] = [await nommer('Bureau'), await nommer('Cuisine')];
  const secrets = new Set<string>();
  const noter = () => [h, b, c].forEach((p) => secretsDe(p).forEach((x) => secrets.add(x)));
  await demanderParRelais(h, b);
  noter();
  for (const reponse of [{ code: 503 }, { code: 302, entetes: { location: `${relais.adresse}/ailleurs` } }, { code: 200, texte: '<html>' }]) {
    relais.avant = () => reponse;
    for (const p of [h, b]) expect((await p.valider('synchroniser')).code).not.toBe(0);
    expect((await h.valider('inviter')).code).not.toBe(0);
  }
  delete relais.avant;
  await h.synchro();
  await h.fait('approuver');
  noter();
  await h.synchro();
  await b.synchro();
  await entrerParFichier(b, c);
  noter();
  await h.synchro();
  await b.fait('radier', '--membres', b.id('Cuisine'));
  await b.bien('annoncer-cle');
  noter();
  await b.synchro();
  await h.synchro();
  if (casse) writeFileSync(h.chemin('journal.txt'), h.cle()!);
  // Deux clés du jeu, trois identités, une invitation.
  expect(secrets.size).toBeGreaterThanOrEqual(6);
  const invitation = JSON.parse(Buffer.from(h.lire('budget.sqlite.invitation.txt').trim().replace(/^.*=/, ''), 'base64url').toString()) as object;
  expect(Object.keys(invitation).sort()).toEqual(['by', 'dataset', 'name', 'relay', 'secret', 'v']);
  const parti = JSON.stringify(relais.requetes);
  for (const x of secrets) {
    expect(parti.includes(x), 'une requête').toBe(false);
    for (const p of [h, b, c])
      for (const [f, v] of Object.entries(p.contenu())) if (!f.startsWith('budget.sqlite.instance.json')) expect(Buffer.from(v, 'base64').includes(x), `${p.nom} : ${f}`).toBe(false);
  }
}

describe('[niveau 0] #941 · I8 · par les seules commandes, entrer, échanger et radier sans perte', () => {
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

  it('10, 13. deux appareils radient chacun un autre, sans se le dire : ils s’accordent sans geste, et aucune ligne ne manque', async () => {
    const [h, b, c, d] = (await groupe('Bureau', 'Cuisine', 'Grenier')) as [Poste, Poste, Poste, Poste];
    for (const [p, id] of [[h, 'un'], [b, 'deux'], [c, 'trois'], [d, 'quatre']] as const) await p.ecrire(id);
    for (const p of [c, d]) await p.synchro();
    await h.fait('radier', '--membres', h.id('Cuisine'));
    await b.fait('radier', '--membres', b.id('Grenier'));
    for (let i = 0; i < 3; i++) for (const p of [h, b]) await p.valider('synchroniser');
    for (const p of [h, b]) {
      expect(await p.lignes(), p.nom).toEqual(['de Salon', 'deux', 'quatre', 'trois', 'un']);
      expect(p.membres().map((m) => m.name).sort(), p.nom).toEqual(['Bureau', 'Salon']);
      expect((await p.bien('groupe'))['cuts']).toEqual([]);
    }
    expect(b.cle()).toBe(h.cle());
    for (const p of [c, d]) expect((await p.valider('synchroniser')).json['standing']).toMatchObject({ status: 'removed' });
  }, 60_000);

  it('20. tuée à chaque requête, synchroniser après une radiation : les lignes du radié et celles de chacun restent, la clé reste commune', async () => {
    const h = await hote('Salon', relais.adresse);
    const [b, c] = [await nommer('Bureau'), await nommer('Cuisine')];
    await entrerParRelais(h, b);
    await entrerParRelais(h, c);
    for (const p of [h, b, c, h]) await p.synchro();
    await c.ecrire('de Cuisine');
    await c.synchro();
    await b.ecrire('de Bureau');
    await h.ecrire('d’ici');
    await h.fait('radier', '--membres', h.id('Cuisine'));
    const total = await tueePartout([h, b, c], h, ['synchroniser'], async () => {
      for (let i = 0; i < 2; i++) for (const p of [h, b]) await p.synchro();
      await tiennent(['de Cuisine', 'de Bureau', 'd’ici'], h, b);
      expect((await h.bien('groupe'))['cuts']).toEqual([]);
    });
    expect(total).toBeGreaterThan(3);
  }, 120_000);

  it('10, 20. tuée à chaque requête, synchroniser qui réunit deux radiations sous une clé tirée au sort : nul n’est coupé', async () => {
    const [h, b, c, d] = (await groupe('Bureau', 'Cuisine', 'Grenier')) as [Poste, Poste, Poste, Poste];
    for (const [p, id] of [[h, 'un'], [b, 'deux'], [c, 'trois'], [d, 'quatre']] as const) await p.ecrire(id);
    for (const p of [c, d]) await p.synchro();
    await h.fait('radier', '--membres', h.id('Cuisine'));
    await b.fait('radier', '--membres', b.id('Grenier'));
    await h.synchro();
    const [ici, la] = [h.cle(), b.cle()];
    await tueePartout([h, b], b, ['synchroniser'], async () => {
      for (let i = 0; i < 2; i++) for (const p of [b, h]) await p.synchro();
      await tiennent(['un', 'deux', 'trois', 'quatre'], h, b);
      expect([ici, la]).not.toContain(h.cle());
    });
  }, 120_000);

  it('20. tuée à chaque requête, synchroniser qui remet la réponse, puis celle qui la reçoit', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await demanderParRelais(h, n);
    await h.synchro();
    await h.fait('approuver');
    const suite = async () => {
      await h.synchro();
      await n.synchro();
      await n.ecrire('de Bureau');
      for (const p of [n, h, n]) await p.synchro();
      await tiennent(['de Salon', 'de Bureau'], h, n);
    };
    await tueePartout([h, n], h, ['synchroniser'], suite);
  }, 120_000);

  it('20. tuée à chaque requête, synchroniser de qui vient d’être approuvé', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await demanderParRelais(h, n);
    await h.synchro();
    await h.fait('approuver');
    await h.synchro();
    await tueePartout([h, n], n, ['synchroniser'], async () => {
      await n.synchro();
      await n.ecrire('de Bureau');
      for (const p of [n, h, n]) await p.synchro();
      await tiennent(['de Salon', 'de Bureau'], h, n);
    });
  }, 120_000);

  it('20. tuée à chaque requête, inviter par le relais', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await tueePartout([h, n], h, ['inviter'], async () => {
      await entrerParRelais(h, n);
      await h.synchro();
      await tiennent(['de Salon'], h, n);
    });
  }, 120_000);

  it('20. devant un fichier changé pendant l’échange : code 3, rien d’écrit par-dessus, et la suite reprend', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await entrerParRelais(h, n);
    await n.synchro();
    await h.ecrire('un');
    await h.synchro();
    const { proposal } = await n.bien('synchroniser');
    let ailleurs: Record<string, string> | undefined;
    relais.avant = async () => {
      if (ailleurs) return;
      ailleurs = {};
      await n.ecrire('entre-temps');
      ailleurs = n.contenu();
    };
    const r = await n.jouer('synchroniser', '--valider', proposal as string);
    delete relais.avant;
    expect(r.code).toBe(3);
    expect(n.contenu()).toEqual(ailleurs);
    for (const p of [n, h]) await p.synchro();
    await tiennent(['un', 'entre-temps'], h, n);
  });
  it('20. tuée entre le fichier et ce qui décrit l’instance : l’ouverture suivante prend l’état écrit avec le fichier', () => entreDeux());
  it.fails('témoin rouge · un fichier réécrit sans ce qui décrit son instance', () => entreDeux(true));
});

describe('[niveau 0] #941 · I7 · rien ne sort qui n’ait été demandé et validé', () => {
  it('18, 19. aucun secret dans une sortie, une erreur, une requête ou un fichier non demandé ; aucune requête sans validation', () => rienNeSort());
  it.fails('témoin rouge · une commande qui pose la clé dans un fichier non demandé', () => rienNeSort(true));

  for (const cas of ['arrêté', 'changé'])
    it(`8, 20. un relais ${cas} où une réponse attendait ne redevient pas celui des données, même tuée à une requête`, async () => {
      const neuf = cas === 'changé' ? await new RelaisDEssai().demarrer() : undefined;
      try {
        const [h, n] = await relaisQuitte(neuf?.adresse);
        await tueePartout([h, n], h, ['synchroniser'], async () => expect(h.instance().local['relay_address']).toBe(neuf?.adresse));
      } finally {
        await neuf?.arreter();
      }
    }, 60_000);
});
