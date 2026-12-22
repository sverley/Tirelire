// @vitest-environment jsdom
/** #593 — ce que l'écran montre quand une autre page tient la main, et quand un état plus récent est enregistré. */
import { describe, expect, it } from 'vitest';
import { app, attendre, ouvrirLApplication, pause, presser, t, tous } from './ecran';

/** Une autre page tient la main et ne la rend pas : le verrou n'est jamais libre, sauf retiré. */
function tenueAilleurs(): void {
  const request = (_n: string, o: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }, tenir: (v: unknown) => unknown) =>
    new Promise((_r, refuser) => {
      if (o.steal) tenir({});
      else if (o.ifAvailable) tenir(null);
      else o.signal?.addEventListener('abort', () => refuser(new DOMException('délai', 'AbortError')));
    });
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
}
const libre = () => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });

describe('[niveau 4] #593 · l’écran', () => {
  it('en attente : le message et son seul bouton, ni champ, ni onglet ; le geste ouvre l’application et lit le budget de l’adresse', async () => {
    tenueAilleurs();
    try {
      await ouvrirLApplication('/#budget=nimporte');
      expect(t(document.body)).toContain('Tirelire est déjà ouvert ailleurs dans ce navigateur');
      expect(t(document.body)).toContain('un formulaire ouvert, un assistant que vous n’avez pas validé'.replace('’', "'"));
      expect(tous('button, a, input, select, textarea').map(t)).toEqual(['Utiliser Tirelire ici']);
      expect(window.location.hash).toBe('#budget=nimporte');
      await presser(tous('button')[0]!);
      await pause(3100); // la page active ne répond pas : la main lui est retirée au délai
      await attendre(() => app.ready, 'l’application');
      expect(tous('.tabbar button').length).toBeGreaterThan(0);
      expect(t(document.body)).toContain("Le budget de l'adresse n'a pas été importé");
      expect(window.location.hash).toBe('');
    } finally {
      libre();
    }
  });

  it('sans verrou : un état plus récent enregistré ailleurs arrête la page, qui dit que ses saisies manquent', async () => {
    await ouvrirLApplication();
    expect(app.page).toBe('active');
    const magasin = await new Promise<IDBObjectStore>((r) => {
      const o = indexedDB.open('tirelire', 1);
      o.onsuccess = () => r(o.result.transaction('files', 'readwrite').objectStore('files'));
    });
    magasin.put('une-autre-page', 'marque');
    app.setSetting('periodStartDay', 5);
    await attendre(() => app.page === 'attente' && app.saisiesNonEnregistrees, 'le message');
    expect(t(document.body)).toContain("Vos dernières saisies ici n'ont pas été enregistrées");
    expect(tous('input')).toHaveLength(0);
    expect(app.arret.aborted).toBe(true);
    expect(() => app.store).toThrow();
  });
});
