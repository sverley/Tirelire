/**
 * Tests du codeur de #941, point 20 : tuée à n'importe quelle requête, ou entre deux fichiers, une commande du groupe laisse de quoi reprendre,
 * sans ligne perdue ni appareil coupé. Tuer se joue en remettant le dossier tel qu'il était quand le relais a reçu la requête. Données et clés inventées (D84).
 */
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cheminInstance } from '../bin/commandes.js';
import { sha256Hex } from '../src/index.js';
import { demanderParRelais, entrerParRelais, hote, nommer, type Poste } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
beforeEach(async () => {
  relais = await new RelaisDEssai().demarrer();
});
afterEach(() => relais.arreter());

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

const accordes = async (lignes: string[], ...tous: Poste[]) => {
  for (const p of tous) {
    expect(await p.lignes(), p.nom).toEqual(expect.arrayContaining(lignes));
    expect(p.cle(), p.nom).toBe(tous[0]!.cle());
    expect(p.membres().map((m) => m.name).sort(), p.nom).toEqual(tous.map((x) => x.nom).sort());
  }
};

describe('[niveau 4] #941 · point 20 : tuée n’importe où, une commande reprend', () => {
  it('synchroniser après une radiation : les lignes du radié et celles de chacun restent, la clé reste commune', async () => {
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
      await accordes(['de Cuisine', 'de Bureau', 'd’ici'], h, b);
      expect((await h.bien('groupe'))['cuts']).toEqual([]);
    });
    expect(total).toBeGreaterThan(3);
  }, 120_000);

  it('synchroniser qui remet la réponse, puis celle qui la reçoit', async () => {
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
      await accordes(['de Salon', 'de Bureau'], h, n);
    };
    await tueePartout([h, n], h, ['synchroniser'], suite);
  }, 120_000);

  it('synchroniser de qui vient d’être approuvé', async () => {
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
      await accordes(['de Salon', 'de Bureau'], h, n);
    });
  }, 120_000);

  it('inviter par le relais', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await tueePartout([h, n], h, ['inviter'], async () => {
      await entrerParRelais(h, n);
      await h.synchro();
      await accordes(['de Salon'], h, n);
    });
  }, 120_000);

  it('entre le fichier et ce qui décrit l’instance : l’ouverture suivante prend l’état écrit avec le fichier', async () => {
    const h = await hote('Salon', relais.adresse);
    const n = await nommer('Bureau');
    await entrerParRelais(h, n);
    await h.ecrire('un');
    await h.synchro();
    const avant = n.lire('budget.sqlite.instance.json');
    await n.synchro();
    const apres = n.lire('budget.sqlite.instance.json');
    const instance = cheminInstance(n.fichier);
    renameSync(instance, `${instance}.ecriture-${sha256Hex(avant).slice(0, 16)}-1`);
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
  });

  it('devant un fichier changé pendant l’échange : code 3, rien d’écrit par-dessus, et la suite reprend', async () => {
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
    await accordes(['un', 'entre-temps'], h, n);
  });
});
