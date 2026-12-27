// @vitest-environment jsdom
/**
 * Harnais d'audit de #866, points 1 à 3 (test du codeur, complété) : à l'écran Saisie, sur l'exemple, la phrase paraît dès que la nature ou le
 * compte changent, disparaît au retour à la valeur d'origine, et corriger un libellé garde le rapprochement.
 */
import { describe, expect, it } from 'vitest';
import { exempleSansReleve } from '../../../packages/core/test/exemple-sans-releve';
import { JOUR, app, attendre, champ, cliquerExactement, ouvrirLApplication, presser, rendu, saisir, t, tous } from './ecran';

const salaire = () => app.ledger.operations.find((o) => o.label.startsWith('VIR SALAIRE') && o.origin === 'manual')!;

describe('[niveau 0] #866 · l’écran Saisie dit ce qu’il va détacher', () => {
  it('[niveau 0] la phrase suit la nature et le compte ; un libellé corrigé garde l’occurrence', async () => {
    // Le salaire d'août saisi, avant qu'un relevé ne l'apporte.
    await ouvrirLApplication();
    await app.replaceWith(exempleSansReleve());
    await attendre(() => !!salaire(), `l’exemple au ${JOUR}`);
    app.go('entries');
    await rendu();
    const ligne = tous('.row').find((r) => t(r).includes('VIR SALAIRE AOUT'))!;
    await presser(tous('button', ligne).find((b) => t(b) === 'Modifier')!);
    const phrase = () => tous('form [role=status]').map(t).join('');
    const selection = (libelle: string) => champ(libelle).el as HTMLSelectElement;
    expect(phrase()).toBe('');
    const compte = selection('Compte').value;
    const autre = [...selection('Compte').options].find((o) => o.value !== compte)!.value;
    for (const [libelle, valeur, origine] of [['Nature', 'expense', 'income'], ['Compte', autre, compte]] as const) {
      await saisir(selection(libelle), valeur);
      expect(phrase()).toContain('28 août 2026');
      expect(phrase()).toContain(`« ${app.ledger.plannedFlows.find((f) => f.id === 'flow-salaire')!.name} »`);
      await saisir(selection(libelle), origine);
      expect(phrase()).toBe('');
    }
    await saisir(champ('Libellé').el as HTMLInputElement, 'Salaire d’août');
    expect(phrase()).toBe('');
    expect(await cliquerExactement('Enregistrer')).toBe(true);
    expect(app.store.load().operations.find((o) => o.label === 'Salaire d’août')).toMatchObject({ plannedFlowId: 'flow-salaire', plannedDate: '2026-08-28' });
  });
});
