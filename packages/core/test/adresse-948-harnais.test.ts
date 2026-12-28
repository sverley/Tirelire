// Harnais d'audit de #948 : niveau 2, hors registre. Tests du codeur retenus.
// La règle au cœur et par la ligne de commande ; la page et l'écran : `apps/web/test/adresse-948-harnais.test.ts`.
// Données inventées (D84).
/** #948 : une seule règle dit quelle adresse l'application appelle — relais, copilote, ligne de commande. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addressProblem, copilotAddressProblem, REFUS_IPV6, relayAddress, relayAddressProblem, setRelayAddress } from '../src/index.js';
import { hote } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

const ADMISES = ['https://maison.exemple.fr/tirelire', '  https://a.fr  ', 'https://[::1]', 'http://localhost', 'http://localhost:8787/r', 'http://127.0.0.1:1234', 'HTTP://LOCALHOST:1'];
const MAL_ECRITES = ['https://a b.fr', 'https://a.fr/b c', 'https://a.fr\\b', 'https:\\\\a.fr', 'https:/a.fr', 'https:a.fr', 'http:/localhost', 'http://local\thost'];

describe('[niveau 2] #948 · la règle', () => {
  it('1 à 3. relais et copilote admettent et refusent les mêmes adresses', () => {
    for (const a of ADMISES) expect([addressProblem(a), relayAddressProblem(a), copilotAddressProblem(a)], a).toEqual([undefined, undefined, undefined]);
    for (const a of MAL_ECRITES) {
      expect(addressProblem(a), a).toBe('invalid');
      expect(relayAddressProblem(a), a).toMatch(/n’est pas celle d’un site/);
      expect(copilotAddressProblem(a), a).toMatch(/n’est pas l’adresse d’un service/);
    }
  });

  it('2. http://[::1] est refusée, en disant d’écrire http://localhost', () => {
    expect(REFUS_IPV6).toContain('http://localhost');
    for (const a of ['http://[::1]', 'http://[::1]:8787/r', ' HTTP://[0:0:0:0:0:0:0:1]:8787 ']) expect([addressProblem(a), relayAddressProblem(a), copilotAddressProblem(a)], a).toEqual(['ipv6', REFUS_IPV6, REFUS_IPV6]);
  });
});

describe('[niveau 2] #948 · la ligne de commande', () => {
  let relais: RelaisDEssai;
  beforeEach(async () => {
    relais = await new RelaisDEssai().demarrer();
  });
  afterEach(() => relais.arreter());

  it('4 et 5. la même phrase, sans requête ; un relais retenu en [::1] reste retenu, et rien ne change', async () => {
    const a = await hote('a', relais.adresse);
    const donnee = await a.jouer('synchroniser', '--relais', 'http://[::1]:8787');
    expect([donnee.code, donnee.erreur.includes(REFUS_IPV6)]).toEqual([2, true]);
    await a.parLeCoeur((s) => setRelayAddress(s, 'http://[::1]:8787'));
    const avant = a.contenu();
    const retenue = await a.jouer('synchroniser');
    expect([retenue.code, retenue.erreur.includes(REFUS_IPV6)]).toEqual([1, true]);
    expect(a.contenu()).toEqual(avant);
    const s = await a.ouvrir();
    expect(relayAddress(s)).toBe('http://[::1]:8787');
    s.close();
  }, 60_000);
});
