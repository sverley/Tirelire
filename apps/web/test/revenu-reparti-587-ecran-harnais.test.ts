// @vitest-environment jsdom
/**
 * Harnais d'audit de #587, côté écran — composé des tests du codeur : l'écran Flux prévus et l'étape de
 * l'assistant, sans navigateur. Données inventées (D84) : l'exemple de référence de l'issue.
 *
 * Niveaux (D83) : 2, ce que l'écran demande, propose, dit et écrit (points 1, 2, 7 et 9).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, arriverAuxComptes, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous, validerTelQuel } from './ecran';

const etiquette = (libelle: string, dans: ParentNode) => tous('label', dans).find((l) => t(l).startsWith(libelle));
async function poser(e: HTMLInputElement | HTMLSelectElement, valeur: string | boolean) {
  if (typeof valeur === 'boolean') (e as HTMLInputElement).checked = valeur;
  else e.value = valeur;
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
const champDe = (libelle: string, dans: ParentNode) => etiquette(libelle, dans)?.querySelector<HTMLInputElement>('input, select') ?? undefined;
const mettre = (libelle: string, valeur: string | boolean, dans: ParentNode) => poser(champDe(libelle, dans)!, valeur);
const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).includes(texte));
/** Le formulaire d'ajout d'un revenu : le premier de l'écran, comme de l'étape. */
const formulaire = () => tous<HTMLFormElement>('main form').find((f) => etiquette('Combien', f))!;
async function envoyer() {
  formulaire().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}
async function saisirLaPrime() {
  await mettre('Quoi', 'Prime', formulaire());
  await mettre('Combien', '2400', formulaire());
  await poser(formulaire().querySelector<HTMLSelectElement>('select')!, 'year');
}
const repartition = () => document.querySelector<HTMLElement>('main .repartition')!;
const vivants = <T extends { deletedAt?: string }>(x: T[]) => x.filter((r) => !r.deletedAt);

describe('[niveau 2] #587 — l’écran Flux prévus', () => {
  beforeAll(async () => {
    fixerLeJour('2026-01-05');
    await ouvrirLApplication();
    app.upsert('accounts', { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
    await rendu();
    await ecran('Flux prévus');
    await presser(bouton('Ajouter un revenu')!);
  });

  it('points 1 et 2 — à un autre rythme, la date remplace le jour ; la case dit la part, décochée', async () => {
    expect(champDe('Vers le (jour)', formulaire())).toBeDefined();
    expect(champDe('Prochaine date', formulaire())).toBeUndefined();
    expect(champDe('Le répartir', formulaire())).toBeUndefined();
    await saisirLaPrime();
    expect(champDe('Vers le (jour)', formulaire())).toBeUndefined();
    await mettre('Prochaine date', '2026-06-15', formulaire());
    expect(champDe('Le répartir', formulaire())!.checked).toBe(false);
    expect(t(formulaire())).toContain('Soit 200,00 € par période');
    // Ajouté par l'auditeur : vide, la date est refusée en le disant, et rien ne s'ajoute.
    await mettre('Prochaine date', '', formulaire());
    await envoyer();
    expect(t(formulaire())).toContain('Indiquez la prochaine date');
    expect(vivants(projet().plannedFlows)).toEqual([]);
    await mettre('Prochaine date', '2026-06-15', formulaire());
  });

  it('points 2 et 7 — la case cochée répartit à l’ajout ; la ligne le dit et place l’argent', async () => {
    await mettre('Le répartir', true, formulaire());
    await envoyer();
    const p = projet();
    expect(vivants(p.tirelires)).toMatchObject([{ name: 'Prime', placement: [] }]);
    expect(vivants(p.needs)).toMatchObject([{ kind: 'payout', amount: 240000 }]);
    expect(t(repartition())).toContain('Réparti : 200,00 € par période');
    const attend = champDe('L’argent attend sur', repartition()) as unknown as HTMLSelectElement;
    expect([...attend.options].map((o) => o.text)).toEqual(['Peu importe', expect.any(String), 'Livret']);
    await poser(attend, 'livret');
    expect(vivants(projet().tirelires)).toMatchObject([{ placement: [{ accountId: 'livret' }] }]);
  });

  it('point 9 — décochée sur la ligne, la réserve s’en va et la case s’offre encore', async () => {
    await mettre('Le répartir', false, repartition());
    expect(vivants(projet().tirelires)).toEqual([]);
    expect(vivants(projet().needs)).toEqual([]);
    expect(vivants(projet().plannedFlows)).toHaveLength(1);
    expect(t(repartition())).toContain('Soit 200,00 € par période');
  });
});

describe('[niveau 2] #587 — à l’étape de l’assistant', () => {
  it('point 2 — déclaré et réparti dans l’étape, le revenu n’entre au projet, avec sa réserve, qu’à la validation', async () => {
    fixerLeJour('2026-01-05');
    await ouvrirLApplication();
    await arriverAuxComptes();
    expect(await etape('Revenus')).toBe(true);
    await saisirLaPrime();
    await mettre('Prochaine date', '2026-06-15', formulaire());
    await mettre('Le répartir', true, formulaire());
    await envoyer();
    expect(t(repartition())).toContain('Réparti : 200,00 € par période');
    expect(vivants(projet().tirelires).filter((x) => x.name === 'Prime')).toEqual([]);
    await validerTelQuel();
    await rendu();
    // L'exemple de l'assistant pose ses propres tirelires : on lit celle de la prime.
    const reserve = vivants(projet().tirelires).filter((x) => x.name === 'Prime');
    expect(reserve).toHaveLength(1);
    expect(vivants(projet().needs).filter((n) => n.tirelireId === reserve[0]!.id)).toMatchObject([{ kind: 'payout', amount: 240000 }]);
  });
});
