// @vitest-environment jsdom
/**
 * Harnais d'audit de #25, à l'écran, sans navigateur : diviser le virement permanent d'un compte depuis « Détail »,
 * ranger, regrouper. L'écran à 375 px : `navigateur/diviser-ordre-25-harnais.test.ts`. Données inventées (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Ledger } from '@tirelire/core';
import { allerA, app, cliquerExactement, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';
import { LECTURE_844, ranges } from './ordres-844-donnees';

fixerLeJour(LECTURE_844);
window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

/** Un ordre de 300 € pour Taxe et Vacances. */
function unSeul(): Ledger {
  const l = ranges([{ id: 'taxe', nom: 'Taxe', demande: 10000, vire: 30000 }, { id: 'vacances', nom: 'Vacances', demande: 20000 }]);
  const f = l.plannedFlows.find((x) => x.id === 'ordre-taxe')!;
  Object.assign(f, { name: 'Virement Livret', labelPattern: 'TIRELIRE LIVRET', action: { allocation: [['taxe', 10000], ['vacances', 20000]].map(([tirelireId, m]) => ({ tirelireId: tirelireId as string, share: { kind: 'fixed', amount: -(m as number) } })) } });
  return l;
}
const carte = () => document.querySelector<HTMLElement>('[data-compte-plan="livret"]')!;
const panneau = () => document.querySelector<HTMLFormElement>('[data-division="livret"]');
const bouton = (texte: string, dans: ParentNode = carte()) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const choix = (id: string) => panneau()!.querySelector<HTMLSelectElement>(`[data-element="${id}"] select`)!;
const ordres = () => projet().plannedFlows.filter((f) => f.kind === 'transfer' && !f.deletedAt);
async function poser(l: Ledger) {
  await app.replaceWith(l);
  await rendu();
  await allerA('Plan');
}
async function ouvrir() {
  // Un compte en place se réduit à une ligne, qui rouvre sa carte (#1029).
  const ligne = carte().querySelector<HTMLButtonElement>('.ligne-compte[aria-expanded="false"]');
  if (ligne) await presser(ligne);
  await presser(bouton('Détail')!);
  await presser(bouton('Diviser en plusieurs ordres')!);
}
beforeEach(async () => {
  await ouvrirLApplication();
});

describe('[niveau 2] #25 · le panneau de la carte du Plan', () => {
  it('[niveau 1] points 1 et 2, I4 : rien hors de « Détail » ; le panneau nomme le compte, et Annuler rend l’état d’avant', async () => {
    await poser(unSeul());
    expect(t(carte())).not.toContain('Diviser');
    const avant = JSON.stringify(ordres());
    await ouvrir();
    expect(t(panneau()!.querySelector('.titre-panneau'))).toBe('Diviser en plusieurs ordres — Livret');
    await presser(bouton('Ajouter un ordre')!);
    await saisir(choix('vacances'), 'nouveau-1');
    await presser(bouton('Annuler', panneau()!)!);
    expect(panneau()).toBeNull();
    expect(JSON.stringify(ordres())).toBe(avant);
  });

  it('[niveau 1] points 3 à 5 et 13, I10 : ranger, puis Enregistrer dit ce qui est à faire chez la banque avant d’écrire ; le Plan montre les deux ordres au budget', async () => {
    await poser(unSeul());
    await ouvrir();
    await presser(bouton('Ajouter un ordre')!);
    await saisir(choix('vacances'), '');
    await presser(bouton('Enregistrer', panneau()!)!);
    expect(t(panneau()!.querySelector('[role="alert"]'))).toContain('« Vacances »');
    expect(t(panneau()!.querySelector('[data-somme]'))).toBe('Le budget demande 300,00 € par période vers ce compte, dont 200,00 € à ranger.');
    await saisir(choix('vacances'), 'nouveau-1');
    const champs = tous<HTMLInputElement>('input', panneau()!).map((i) => i.value);
    expect(champs).toEqual(['100,00', '200,00', '1', 'TIRELIRE VACANCES']);
    await presser(bouton('Enregistrer', panneau()!)!);
    const dit = t(panneau());
    expect(dit).toContain('Passer l’ordre « Virement Livret » de 300,00 € à 100,00 €, libellé « TIRELIRE LIVRET »');
    expect(dit).toContain('Créer un ordre de 200,00 €, le 1er de chaque mois');
    expect(dit).toContain('TIRELIRE VACANCES');
    expect(ordres()).toHaveLength(1);
    await presser(bouton('Revenir', panneau()!)!);
    expect(choix('vacances').value).toBe('nouveau-1');
    await presser(bouton('Enregistrer', panneau()!)!);
    await presser(bouton('Tout enregistrer', panneau()!)!);
    expect(panneau()).toBeNull();
    expect(ordres().map((f) => f.amount).sort()).toEqual([-10000, -20000]);
    expect(tous('[data-ordre-plan]').map((e) => t(e).includes('au montant du budget'))).toEqual([true, true]);

    // Point 13 : regrouper le montre avant d'enregistrer.
    await presser(bouton('Diviser en plusieurs ordres')!);
    await presser(bouton('Regrouper en un seul ordre')!);
    expect(tous<HTMLInputElement>('input', panneau()!).map((i) => i.value)).toEqual(['300,00']);
    await presser(bouton('Enregistrer', panneau()!)!);
    expect(t(panneau())).toContain('Supprimer l’ordre « Virement Vacances » de 200,00 €');
    await presser(bouton('Tout enregistrer', panneau()!)!);
    expect(tous('[data-ordre-plan]')).toHaveLength(0);
    expect(t(carte())).toContain('au montant du budget');
  });

  it('point 4 : un montant tapé se garde, un montant qui ne laisse rien se refuse', async () => {
    await poser(unSeul());
    await ouvrir();
    const montant = () => panneau()!.querySelector<HTMLInputElement>('input[aria-label^="Montant"]')!;
    await saisir(montant(), '50');
    await presser(bouton('Enregistrer', panneau()!)!);
    expect(t(panneau()!.querySelector('[role="alert"]'))).toContain('« Vacances »');
    expect(montant().value).toBe('50');
  });

  it('point 16 : une tirelire dans aucun ordre porte « Ranger », qui ouvre le panneau, où elle est à ranger', async () => {
    await poser(ranges([{ id: 'taxe', nom: 'Taxe', demande: 10000, vire: 10000 }, { id: 'vacances', nom: 'Vacances', demande: 20000, vire: 20000 }, { id: 'noel', nom: 'Noël', demande: 3000 }]));
    expect(await cliquerExactement('Ranger')).toBe(true);
    expect(choix('noel').value).toBe('');
    expect(choix('taxe').value).toBe('ordre-taxe');
    await saisir(choix('noel'), 'ordre-taxe');
    await presser(bouton('Enregistrer', panneau()!)!);
    await presser(bouton('Tout enregistrer', panneau()!)!);
    expect(document.querySelector('.dans-aucun-ordre')).toBeNull();
    expect(ordres().find((f) => f.id === 'ordre-taxe')!.amount).toBe(-13000);
  });

  it('point 5 : si le budget change après « Enregistrer », rien ne s’écrit que le panneau n’ait dit', async () => {
    await poser(unSeul());
    await ouvrir();
    await presser(bouton('Ajouter un ordre')!);
    await saisir(choix('vacances'), 'nouveau-1');
    await presser(bouton('Enregistrer', panneau()!)!);
    expect(t(panneau())).toContain('Créer un ordre de 200,00 €');
    // Une synchronisation apporte une demande plus haute.
    app.upsert('needs', { ...projet().needs.find((n) => n.tirelireId === 'vacances')!, amount: 25000 });
    await rendu();
    if (!t(panneau()).includes('250,00 €')) await presser(bouton('Tout enregistrer', panneau()!)!);
    expect(ordres().map((f) => f.amount)).not.toContain(-25000);
  });

  it('point 17 : une tirelire dans deux ordres se dit, et le panneau permet de la ranger', async () => {
    const l = ranges([{ id: 'taxe', nom: 'Taxe', demande: 10000, vire: 10000 }, { id: 'vacances', nom: 'Vacances', demande: 20000, vire: 20000 }]);
    l.plannedFlows.push({ ...l.plannedFlows.find((f) => f.id === 'ordre-vacances')!, id: 'ordre-vacances-2', name: 'Virement Vacances 2' });
    await poser(l);
    expect(t(carte())).toContain('Cette tirelire est dans plusieurs ordres');
    await ouvrir();
    expect(choix('vacances').value).toBe('');
    await saisir(choix('vacances'), 'ordre-vacances');
    await presser(bouton('Enregistrer', panneau()!)!);
    await presser(bouton('Tout enregistrer', panneau()!)!);
    expect(tous('[data-ordre-plan]').map((e) => t(e).includes('au montant du budget'))).toEqual([true, true]);
  });
});
