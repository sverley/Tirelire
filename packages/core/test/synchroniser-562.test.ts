/** Tests du codeur, #562, tour 2 : une ligne datée à l'ouverture dont le dépôt n'a pas de réponse, et ce que dit le code 3. Données inventées (D84). */
import { writeFileSync } from 'node:fs';
import { announceKeyChange, changeDatasetKey, createInvitation } from '../src/index.js';
import { describe, expect, it, vi } from 'vitest';
import { application, contenu, ecrire, JOUR, lignes, memes, paire, relais, relais2, retenir, sync, terminal } from './synchroniser-562-essai.js';

/** Écrit dans le fichier une ligne sans horloge, comme un fichier fabriqué (D58). */
async function fabriquer(t: ReturnType<typeof terminal>) {
  const s = await t.ouvrir();
  ecrire(s, 'fabriquee', 'ancien');
  s.query(`UPDATE categories SET hlc = '' WHERE id = 'fabriquee'`);
  writeFileSync(t.fichier, s.export());
  s.close();
}
const relances = (texte: string) => texte.match(/Relancez/g)?.length ?? 0;

describe('[niveau 4] #562 · 6. une ligne datée à l’ouverture, partie sans réponse du relais', () => {
  it('le dépôt est rangé et sa réponse perdue : la ligne s’écrit avec l’horloge sous laquelle elle est partie, et la correction faite ailleurs l’emporte', async () => {
    const { app, t } = await paire();
    await fabriquer(t);
    relais.avant = (r) => {
      if (!r.corps) return;
      const salon = relais.salons.get(r.chemin)!;
      salon.depots.push({ id: ++salon.latest, ...r.corps });
      return { code: 502 };
    };
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r).toMatchObject({ code: 3, erreur: expect.stringMatching(/commencé sans aboutir.*502/) });
    expect(r.json()).toMatchObject({ written: true, completed: false, pushed: 0 });
    delete relais.avant;
    await sync(app);
    await memes(t, app);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + JOUR });
    ecrire(app, 'fabriquee', 'corrige');
    await sync(app);
    vi.setSystemTime(Date.now() + JOUR);
    const suite = await t.valider('synchroniser', 'budget.sqlite');
    expect(suite.json()).toMatchObject({ completed: true, conflicts: [] });
    await sync(app);
    await memes(t, app);
    expect(lignes(app).find((l) => l.id === 'fabriquee')?.v['name']).toBe('corrige');
  });

  it('aucune lecture n’a abouti : rien n’est parti, rien n’est écrit, code 1', async () => {
    const { t } = await paire();
    await fabriquer(t);
    const avant = contenu(t.cwd);
    relais.avant = () => ({ code: 502 });
    expect(await t.valider('synchroniser', 'budget.sqlite')).toMatchObject({ code: 1, sortie: '' });
    expect(contenu(t.cwd)).toEqual(avant);
  });
});

describe('[niveau 4] #562 · 7 et 8. le code 3 dit une fois de relancer, et comment', () => {
  it('l’adresse donnée n’est pas retenue : relancer se dit avec --relais ; retenue, sans', async () => {
    const app = await application('aaaaaaaaaaaa', relais2.adresse);
    const t = terminal();
    await t.rejoindre(createInvitation(app), '--sans-relais');
    relais2.avant = (r) => (r.corps ? { code: 500 } : undefined);
    const r = await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse);
    expect(r.code).toBe(3);
    expect(r.erreur).toContain(`Relancez synchroniser avec --relais ${relais2.adresse}, que`);
    expect(relances(r.erreur)).toBe(1);
    delete relais2.avant;
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse)).code).toBe(0);
    ecrire(app, 'deux');
    await sync(app, relais2);
    await t.regler(500);
    relais2.avant = (q) => (q.corps ? { code: 500 } : undefined);
    const s = await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse);
    expect(s).toMatchObject({ code: 3, erreur: expect.stringMatching(/Relancez synchroniser : elle/) });
    expect(relances(s.erreur)).toBe(1);
  });

  it.each([true, false])('le fichier change pendant l’échange : relancer se dit une fois ; avec --relais donné, non retenu : %s', async (donne) => {
    const { app, t } = await paire();
    const r2 = donne ? relais2 : relais;
    ecrire(app, 'deux');
    await sync(app, r2);
    let fait = false;
    r2.avant = async () => {
      if (fait) return;
      fait = true;
      await t.regler(700);
    };
    const r = await t.valider('synchroniser', 'budget.sqlite', ...(donne ? ['--relais', relais2.adresse] : []));
    expect(r).toMatchObject({ code: 3, erreur: expect.stringMatching(/a changé pendant l’échange/) });
    expect(relances(r.erreur)).toBe(1);
    expect(r.erreur).toContain(donne ? `synchroniser avec --relais ${relais2.adresse}, que` : 'synchroniser : elle');
  });

  it('la clé remplacée et le fichier changé pendant l’échange : rien n’est retenu, donc relancer se dit, une fois', async () => {
    const { app, t } = await paire();
    changeDatasetKey(app);
    retenir(app);
    expect(await announceKeyChange(app)).toBe(true);
    let fait = false;
    relais.avant = async () => {
      if (fait) return;
      fait = true;
      await t.regler(700);
    };
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r).toMatchObject({ code: 3, erreur: expect.stringMatching(/clé de ce jeu a été remplacée/) });
    expect(relances(r.erreur)).toBe(1);
  });
});
