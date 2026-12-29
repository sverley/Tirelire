// @vitest-environment jsdom
/**
 * #994 — à plusieurs, les signaux tiennent sur une ligne et se lisent dans un panneau. Le numéro de chaque test est
 * celui du point du « Fait quand ». La place à l'écran se mesure au navigateur (`navigateur/signaux-panneau-994.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { allerA, app, attendre, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

const ligne = () => document.querySelector<HTMLButtonElement>('main .signaux-ligne');
const panneau = () => document.querySelector<HTMLDialogElement>('main dialog');
const titres = (dans: string) => tous(`${dans} .signal-titre strong`).map(t);
const bouton = (texte: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === texte)!;

/** L'exemple, lu loin après sa dernière opération : l'historique en retard, la sauvegarde et la date de lecture. */
async function troisSignaux(): Promise<void> {
  await ouvrirLApplication();
  await app.startOver(true);
  app.switchTab('accueil');
  app.asOf = '2028-01-15';
  await rendu();
}

describe('#994, à plusieurs signaux', () => {
  it('[niveau 4] 3, 6 : une ligne dit leur nombre et la sauvegarde, rien ne s’ouvre seul', async () => {
    await troisSignaux();
    expect(t(ligne())).toBe('3 signaux, dont « Sauvegarde à faire » ›');
    expect(ligne()!.classList.contains('warn')).toBe(true);
    expect(tous('main .signal-titre')).toHaveLength(0);
    expect(panneau()).toBeNull();
  });

  it('[niveau 4] 4, 5 : le panneau les montre tous, et « Fermer », Échap ou un toucher hors de lui le ferment', async () => {
    await troisSignaux();
    for (const fermer of [
      () => presser(bouton('Fermer')),
      async () => (panneau()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), await rendu()),
      () => presser(panneau()!),
    ]) {
      await presser(ligne()!);
      expect(t(panneau()!.querySelector('h2'))).toBe('Signaux');
      expect(titres('dialog')).toHaveLength(3);
      expect(titres('dialog')[0]).toMatch(/^Dernière opération le /);
      await fermer();
      await attendre(() => !panneau() && document.activeElement === ligne(), 'la fermeture du panneau');
    }
  });

  it('[niveau 4] 2, 5 : un geste sur place le laisse ouvert, et sous deux signaux le dernier paraît sur sa ligne', async () => {
    await troisSignaux();
    await presser(ligne()!);
    for (const titre of tous<HTMLButtonElement>('dialog .signal-titre')) await presser(titre);
    await presser(bouton('Masquer'));
    expect(titres('dialog')).toHaveLength(2);
    expect(t(ligne())).toBe('2 signaux ›');
    await presser(bouton("Revenir à aujourd'hui"));
    expect(panneau()).toBeNull();
    expect(ligne()).toBeNull();
  });

  it('[niveau 4] 5, 6 : changer d’écran ferme le panneau, qui ne se rouvre pas', async () => {
    await troisSignaux();
    await presser(ligne()!);
    await presser(bouton('Saisie manuelle'));
    expect(app.view).toBe('entries');
    expect(panneau()).toBeNull();
    await allerA('Plan');
    expect(panneau()).toBeNull();
    expect(t(ligne())).toBe('2 signaux ›');
  });

  it('[niveau 4] 11 : la tabulation ne sort pas du panneau', async () => {
    await troisSignaux();
    await presser(ligne()!);
    const cibles = tous<HTMLButtonElement>('dialog button');
    expect(document.activeElement).toBe(cibles[0]);
    const tab = (shiftKey: boolean) => panneau()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    tab(true);
    expect(document.activeElement).toBe(cibles.at(-1));
    tab(false);
    expect(document.activeElement).toBe(cibles[0]);
  });
});
