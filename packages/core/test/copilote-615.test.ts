/** Tests du codeur de #615, tour 2 : la clé du jeu ne sort pas, et un refus reste court quoi que porte l'appel. */
import { describe, expect, it } from 'vitest';
import { changeDatasetKey, keyId, relayAddress } from '../src/index.js';
import { datasetKey, roomOfKey } from '../src/enveloppe.js';
import { COMMANDES, executer } from '../bin/commandes.js';
import { jouer, page, PORTEE, reussi } from './copilote-615.js';
import { relier } from './jeu-d-essai.js';

describe('[niveau 4] #615 · la clé du jeu de données', () => {
  it('9 · ni la clé, ni son empreinte, ni son salon ne sont rendus, refus compris', async () => {
    const s = relier(await page());
    const cle = datasetKey(s)!;
    const secrets = [cle, keyId(s), roomOfKey(cle), relayAddress(s)].filter((x): x is string => !!x);
    expect(secrets.length).toBeGreaterThanOrEqual(3);
    const appels: Array<[string, string[]]> = [...COMMANDES.map((c): [string, string[]] => [c.nom, []]), ['ajouter-compte', ['--nom', 'A']], ['regler', ['--coussin', '900']], ['operation', ['--operation', 'x']]];
    for (const [nom, args] of appels) {
      const texte = JSON.stringify(await jouer(s, nom, args));
      for (const x of secrets) expect(texte.includes(x), `${nom} ${args.join(' ')}`).toBe(false);
    }
  });

  it('8 · changer la clé ne change que l’instance : la proposition se valide encore', async () => {
    const s = relier(await page());
    const r = reussi(await jouer(s, 'ajouter-compte', ['--nom', 'A']));
    changeDatasetKey(s);
    expect(r.proposition!.valider(s)).toEqual({ ok: true });
  });
});

describe('[niveau 4] #615 · un refus est court', () => {
  it('5 · un argument de 5 000 caractères, option ou valeur, ne se recopie que par son début', { timeout: 60_000 }, async () => {
    const s = await page();
    const long = 'x'.repeat(5000);
    const listes = Array.from({ length: 1000 }, (_, i) => `inconnu${i}`).join(',');
    for (const c of PORTEE) {
      const options = c.arguments.map((a) => /^--[\w-]+/.exec(a.forme)?.[0]).filter((o): o is string => !!o);
      for (const args of [[`--${long}`], [long], ...options.flatMap((o) => [[o, long], [o, listes]])]) {
        const r = await jouer(s, c.nom, args);
        if (!r.ok) expect(r.message.length, `${c.nom} ${args[0]!.slice(0, 40)} : ${r.message.slice(0, 200)}`).toBeLessThanOrEqual(1000);
      }
    }
    const r = await jouer(s, 'plan', [`--${long}`]);
    expect(r).toEqual({ ok: false, message: `Option inconnue : --${'x'.repeat(58)}….` });
  });

  it('11 · la ligne de commande garde son message entier', async () => {
    let erreur = '';
    await executer(['plan', '--exemple', `--${'x'.repeat(500)}`], { cwd: '/tmp', sortie: () => undefined, erreur: (t) => (erreur += t) });
    expect(erreur).toContain(`Option inconnue : --${'x'.repeat(500)}.`);
  });
});
