/**
 * Écrit, avec le code du tag `v0.5`, les états d'instance que la mise à jour au groupe reprend (#942) : des appareils reliés comme ils l'étaient, sans
 * liste de membres, et ce que leur relais gardait. Tout est inventé (D84). À relancer seulement pour changer ces états ; clés et identités y sont tirées au sort :
 *
 *     git worktree add <dossier> v0.5 && (cd <dossier> && pnpm install)
 *     node --experimental-transform-types --no-warnings --import <dossier>/packages/core/bin/resolution-ts.mjs \
 *       packages/core/test/version-precedente/ecrire-v0.5.mjs <dossier>/packages/core
 */
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { RelaisDEssai } from '../relais-d-essai.ts';

const v05 = resolve(process.argv[2]);
const c = await import(pathToFileURL(join(v05, 'src/index.ts')).href);
const SQL = await createRequire(join(v05, 'package.json'))('sql.js')();
if (c.startGroup || !c.createInvitation) throw new Error('Ce n’est pas la v0.5 : elle n’a pas de groupe, et invite en donnant la clé.');

export const RELAIS = 'https://relais.exemple.invalid';
const relais = await new RelaisDEssai().demarrer();
const vrai = globalThis.fetch;
let muet = false;
globalThis.fetch = (url, init) => (muet ? Promise.reject(new TypeError('réseau coupé')) : vrai(String(url).replace(RELAIS, relais.adresse), init));

let heure = Date.UTC(2026, 11, 1, 8);
const now = () => (heure += 1000);
const NOMS = { a: 'Téléphone', b: 'Ordinateur' };
const neuf = (x) => c.LedgerStore.create({ sqlJs: SQL, siteId: x.repeat(12), now });
const ecrire = (s, id) => s.upsert('categories', { id, name: id, nature: 'expense' });
const sync = (s) => c.relaySync(s, { url: RELAIS }, NOMS[s.siteId[0]]);
const lignes = (s) => s.load().categories.map((x) => x.id).sort().join();

/** Deux appareils reliés par une invitation qui portait la clé, au calme, avec les mêmes lignes. */
async function relies(parLeRelais) {
  relais.salons.clear();
  const [a, b] = [await neuf('a'), await neuf('b')];
  ecrire(a, 'commune');
  if (parLeRelais) {
    c.setRelayAddress(a, RELAIS);
    const invitation = c.readInvitation(c.createInvitation(a, { name: NOMS.a }));
    await sync(a);
    c.joinThroughRelay(b, invitation);
    for (const s of [b, a, b]) await sync(s);
  } else {
    c.joinWithoutRelay(b, c.readInvitation(c.createInvitation(a, { name: NOMS.a })));
    await c.receiveBundleFile(b, (await c.makeBundleFile(a, undefined, NOMS.a)).text);
    await c.receiveBundleFile(a, (await c.makeBundleFile(b, undefined, NOMS.b)).text);
  }
  if (lignes(a) !== lignes(b)) throw new Error('Les deux appareils ne sont pas au calme.');
  return [a, b];
}
const etat = (s) => ({ octets: deflateRawSync(s.export()).toString('base64'), instance: s.instanceState() });
const garder = (a, b) => ({ a: etat(a), b: etat(b), salons: Object.fromEntries(structuredClone(relais.salons)) });

const scenes = {};
{
  const [a, b] = await relies(true);
  ecrire(b, 'b déposé');
  await sync(b);
  ecrire(b, 'b gardé');
  ecrire(a, 'a gardé');
  scenes.relais = garder(a, b);
}
{
  const [a, b] = await relies(false);
  ecrire(a, 'a gardé');
  ecrire(b, 'b gardé');
  scenes.sansRelais = garder(a, b);
}
{
  // A change la clé quand le relais ne répond pas : l'ancien salon ne le sait pas, et B y dépose encore.
  const [a, b] = await relies(true);
  ecrire(a, 'a gardé');
  c.changeDatasetKey(a);
  muet = true;
  await sync(a).catch(() => undefined);
  muet = false;
  ecrire(b, 'b déposé');
  await sync(b);
  ecrire(b, 'b gardé');
  if (c.pendingKeyNotices(a).length !== 1) throw new Error('L’ancien salon devrait rester à prévenir.');
  scenes.aPrevenir = garder(a, b);
}
{
  // A change la clé, et B l'apprend : il lui faut une nouvelle invitation, que cette version lui aurait donnée.
  const [a, b] = await relies(true);
  c.changeDatasetKey(a);
  await sync(a);
  ecrire(b, 'b gardé');
  ecrire(a, 'a gardé');
  if (!(await sync(b)).keyReplaced || !c.needsNewInvitation(b)) throw new Error('B devrait savoir sa clé remplacée.');
  scenes.remplacee = garder(a, b);
}
await relais.arreter();
await writeFile(join(import.meta.dirname, 'groupe-v0.5.json'), `${JSON.stringify(scenes, null, 1)}\n`);
