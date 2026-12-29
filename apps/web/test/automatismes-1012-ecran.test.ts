// @vitest-environment jsdom
/** Tests du codeur de #1012 : l'écran Automatismes, sur l'exemple (D108). */
import { describe, expect, it } from 'vitest';
import { alive, automationsByRank, readAutomations } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const lignes = () => tous('main [data-automatisme]');
const bouton = (e: Element, texte: string) => tous<HTMLButtonElement>('button', e).find((b) => t(b).startsWith(texte))!;
const choisir = async (e: Element, rang: number) => {
  const liste = e.querySelector('select')!;
  liste.value = String(rang);
  liste.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
};

async function ouvrirLesAutomatismes(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await allerA('Opérations');
  await presser(tous('main .entrees-historique button').find((b) => t(b).startsWith('Automatismes'))!);
}

describe('[niveau 4] #1012 · « L’écran Automatismes »', () => {
  it('chaque automatisme en clair, sa liste, le rang montré puis validé ou annulé', async () => {
    await ouvrirLesAutomatismes();
    const lus = readAutomations(projet());
    expect(lignes().length).toBe(lus.length);
    expect(lus.length).toBeGreaterThan(1);
    expect(t(document.querySelector('main'))).toContain('celui du haut de la liste (rang 1) l’emporte');
    for (const [i, r] of lus.entries()) {
      expect(t(lignes()[i]!)).toContain(`${r.title} Rang ${r.rank} sur ${lus.length}`);
      expect(t(lignes()[i]!)).toContain(`→ ${r.effect}`.replace(/\s+/g, ' '));
      expect(t(lignes()[i]!)).not.toContain('expression régulière');
    }
    const i = lus.findIndex((r) => r.classified.length);
    await presser(bouton(lignes()[i]!, `${lus[i]!.classified.length} opération`));
    expect(tous('.operations .row', lignes()[i]!).length).toBe(Math.min(50, lus[i]!.classified.length));
    await presser(bouton(lignes()[i]!, `${lus[i]!.classified.length} opération`));
    expect(tous('.operations .row', lignes()[i]!).length).toBe(0);

    const ordre = () => automationsByRank(projet()).map((a) => a.id);
    const avant = ordre();
    const dernier = () => lignes().at(-1)!;
    await choisir(dernier(), 1);
    expect(t(dernier().querySelector('.panneau'))).toContain('au rang 1 ?');
    await presser(bouton(dernier(), 'Annuler'));
    expect(ordre()).toEqual(avant);
    await choisir(dernier(), 1);
    await presser(bouton(dernier(), 'Valider'));
    expect(ordre()).toEqual([avant.at(-1), ...avant.slice(0, -1)]);
    expect(document.querySelector('main .panneau')).toBeNull();
    await choisir(lignes()[0]!, 1);
    expect(t(lignes()[0]!.querySelector('.panneau'))).toContain('déjà au rang 1');
  });
});
