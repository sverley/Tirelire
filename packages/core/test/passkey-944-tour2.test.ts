// Tests du codeur de #944, second tour : le trousseau après un relais qui a tout perdu, et celui que tient le nouveau. Secrets, données et clés inventés (D84).
import { describe, expect, it } from 'vitest';
import { changeDatasetKey, enterByPasskey, findByPasskey, keyringStatus, updateKeyring } from '../src/index.js';
import { keyringRoom } from '../src/trousseau.js';
import { essai, idPasskey, neuf, SECRET } from './passkey-944-essai.js';
import { cle, id, radier } from './radier-923-essai.js';

const e = essai();
/** Deux appareils tiennent le trousseau, passé au rang 1 par `a` seul. */
async function auRang1() {
  const [a, b, c] = await e().groupe('a', 'b', 'c');
  await e().passkey(a!, b!, c!);
  await updateKeyring(c!, SECRET);
  radier(a!, b!);
  await e().calmer(a!, c!);
  await updateKeyring(a!, SECRET);
  return [a!, c!] as const;
}

describe('[niveau 4] #944 · le relais a tout perdu, le trousseau au rang 1', () => {
  it('le dépôt refusé, l’appareil le dit déjà ; ensuite aussi, d’une synchronisation à l’autre', async () => {
    const [a] = await auRang1();
    e().relais.salons.clear();
    e().relais.avant = (r) => (r.methode === 'POST' && r.chemin.includes(keyringRoom(SECRET, 1)) ? { code: 507 } : undefined);
    await e().syncer(a);
    expect(e().statut(a)).toMatchObject({ upToDate: false, waiting: ['room'] });
    delete e().relais.avant;
    for (let i = 0; i < 2; i++) {
      await e().syncer(a);
      expect(e().statut(a)).toMatchObject({ upToDate: false, waiting: ['room'] });
    }
    expect(e().rang(1)!.latest).toBe(1);
  });

  it('interrompue à chaque requête, la réparation se reprend, et rien n’est dit à jour avant', async () => {
    const [a] = await auRang1();
    e().relais.salons.clear();
    await e().syncer(a);
    for (let coupe = 1; ; coupe++) {
      let n = 0;
      e().relais.avant = () => (++n >= coupe ? { code: 503 } : undefined);
      const fini = await updateKeyring(a, SECRET).then(() => true, () => false);
      delete e().relais.avant;
      const lisible = (await e().trouver()).status === 'found';
      if (!lisible) expect(e().statut(a).upToDate, `coupé à la requête ${coupe}`).toBe(false);
      if (fini) break;
      expect(coupe).toBeLessThan(30);
    }
    expect((await e().unSeul()).effect).toBe('join');
    expect([e().rang(0)!.ferme, e().rang(1)!.latest]).toEqual([true, 1]);
    // Réparé, rien ne se dépose plus.
    const depart = e().relais.requetes.length;
    await updateKeyring(a, SECRET);
    expect(e().relais.requetes.slice(depart).filter((r) => r.methode !== 'GET')).toEqual([]);
  });

  it('un autre appareil a redéposé l’ancien au rang 0 : le rang se ferme de nouveau', async () => {
    const [a, c] = await auRang1();
    e().relais.salons.clear();
    await e().syncer(c);
    await e().syncer(a);
    expect([e().rang(0)!.latest, e().rang(1)!.latest]).toEqual([1, 1]);
    await updateKeyring(a, SECRET);
    expect(e().rang(0)!.ferme).toBe(true);
    expect((await e().unSeul()).effect).toBe('join');
    expect(e().statut(a)).toMatchObject({ upToDate: true, waiting: [] });
  });

  it('le salon seulement vidé, le redéposer suffit', async () => {
    const [a] = await auRang1();
    e().rang(1)!.depots = [];
    await e().syncer(a);
    expect(e().statut(a)).toMatchObject({ upToDate: true, waiting: [] });
    expect((await e().unSeul()).effect).toBe('join');
  });
});

describe('[niveau 4] #944 · le nouveau tient le trousseau', () => {
  it('entré en suivant une annonce, il met la clé d’aujourd’hui au trousseau, et sa propre entrée', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const avant = cle(a!);
    changeDatasetKey(a!);
    await e().syncer(a!);
    const n = await neuf('n');
    await e().entrer(n);
    e().salon(avant)!.depots = [];
    const m = await neuf('m');
    expect(await e().entrer(m)).toMatchObject({ entered: true, complete: true });
    expect(cle(m)).toBe(cle(a!));
    expect(id(m)).not.toBe(id(n));
  });

  it('le trousseau refusé, il est entré quand même, le dit, et le refait la passkey donnée de nouveau', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const n = await neuf('n');
    const trouve = await e().unSeul([n]);
    e().relais.avant = (r) => (r.chemin.includes(keyringRoom(SECRET, 0)) ? { code: 503 } : undefined);
    expect(await enterByPasskey(n, SECRET, trouve, { name: 'n' })).toMatchObject({ entered: true, complete: true });
    expect(keyringStatus(n)).toMatchObject({ passkey: idPasskey(a!), member: true, upToDate: false, waiting: ['never'] });
    delete e().relais.avant;
    const de = (await findByPasskey(SECRET, e().relais.adresse, [n])).datasets[0]!;
    expect(await enterByPasskey(n, SECRET, de)).toMatchObject({ entered: false, effect: 'member' });
    expect(keyringStatus(n)).toMatchObject({ upToDate: true, waiting: [] });
  });
});
