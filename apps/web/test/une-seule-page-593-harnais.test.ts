// @vitest-environment jsdom
/**
 * Harnais d'audit de #593, deuxième fichier : C4, niveau 0, au registre. Le point 4, sans navigateur : aucune
 * page n'écrase un état plus récent que celui qu'elle a lu, verrou ou non (point 8), et elle dit ce qu'elle n'a
 * pas pu enregistrer. Une page est une copie neuve des modules ; toutes partagent le stockage d'`ecran.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIN_ACCOUNT_ID } from '@tirelire/core';
import { profilSuivi } from './garde';
import { app, attendre, ouvrirLApplication, pause, t, tous } from './ecran';

async function page() {
  vi.resetModules();
  // Le verrou ouvert, comme le fait l'application (D107).
  (await import('../src/lib/profil')).tenirLeProfil(profilSuivi());
  return import('../src/lib/db');
}
const op = (id: string) => ({ id, accountId: MAIN_ACCOUNT_ID, origin: 'manual', date: '2026-09-01', label: id, normalizedLabel: id, amount: -100, state: 'untreated' }) as never;
/** Les opérations qu'une page neuve relit. */
const relues = async () => (await (await page()).openStore()).store.load().operations.map((o) => o.id).sort();

function verifierEtatGarde(lu: string[], attendu: string[]): void {
  expect(lu, 'une page a écrit par-dessus un état plus récent que celui qu’elle avait lu').toEqual(attendu);
}

describe('[niveau 0] C4 · #593 · 4. aucune page n’écrase un état plus récent que celui qu’elle a lu', () => {
  beforeEach(() => ouvrirLApplication());

  it.each([
    ['une saisie', (_p, a) => a.flush()],
    ['un fichier restauré ou importé', (p, a) => p.openStore(a.store.export())],
    ['un effacement, un départ à neuf', (p) => p.eraseStore()],
  ] as Array<[string, (p: Awaited<ReturnType<typeof page>>, a: Awaited<ReturnType<Awaited<ReturnType<typeof page>>['openStore']>>) => Promise<unknown>]>)('%s : refusé, et l’état plus récent reste entier', async (_quoi, ecrire) => {
    const [pa, pb] = [await page(), await page()];
    const [a, b] = [await pa.openStore(), await pb.openStore()];
    b.store.upsert('operations', op('de-b'));
    await b.flush();
    a.store.upsert('operations', op('de-a'));
    await expect(ecrire(pa, a)).rejects.toBeInstanceOf(pa.EtatPlusRecent);
    verifierEtatGarde(await relues(), ['de-b']);
  });

  it('la main retirée à une page qui ne répondait pas : ce qu’elle écrit à son réveil se refuse, même si rien ne s’est écrit depuis', async () => {
    const [pa, pb] = [await page(), await page()];
    const a = await pa.openStore();
    a.store.upsert('operations', op('avant'));
    await a.flush();
    await pb.scellerLEtat();
    const b = await pb.openStore();
    a.store.upsert('operations', op('au-reveil'));
    await expect(a.flush()).rejects.toBeInstanceOf(pa.EtatPlusRecent);
    b.store.upsert('operations', op('de-b'));
    await b.flush();
    verifierEtatGarde(await relues(), ['avant', 'de-b']);
  });

  it('8 · sans verrou dans le navigateur, l’application s’ouvre ; dépassée par une autre page, elle s’arrête et dit que ses saisies manquent', async () => {
    expect((navigator as { locks?: unknown }).locks).toBeUndefined();
    expect(app.page).toBe('active');
    const b = await (await page()).openStore();
    b.store.upsert('operations', op('de-b'));
    await b.flush();
    app.setSetting('periodStartDay', 5);
    await attendre(() => app.page === 'attente' && app.saisiesNonEnregistrees, 'le message');
    expect(t(document.body)).toContain("Vos dernières saisies ici n'ont pas été enregistrées");
    expect(tous('input')).toHaveLength(0);
    await pause(500);
    verifierEtatGarde(await relues(), ['de-b']);
  });

  it.fails('témoin rouge · une page dépassée qui réécrit le fichier entier', () => {
    verifierEtatGarde(['de-a'], ['de-b']);
  });
});
