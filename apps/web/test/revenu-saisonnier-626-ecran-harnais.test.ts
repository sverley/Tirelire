// @vitest-environment jsdom
/**
 * Harnais d'audit de #626, côté écran — composé des tests du codeur : le revenu saisonnier à l'écran Flux prévus,
 * à l'étape de l'assistant, aux Opérations et au Bilan, sans navigateur. Données inventées (D84) : l'exemple de
 * référence de l'issue. Le cœur : `packages/core/test/revenu-saisonnier-626-harnais.test.ts`.
 *
 * Niveau (D83) : 2, ce que l'écran demande, refuse, dit et écrit (points 1, 5, 7, 8, 9 et 10).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, arriverAuxComptes, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous, validerTelQuel, allerAuBilan } from './ecran';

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
const formulaire = () => tous<HTMLFormElement>('main form').find((f) => etiquette('Quoi', f))!;
async function envoyer() {
  formulaire().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}
const vivants = <T extends { deletedAt?: string }>(x: T[]) => x.filter((r) => !r.deletedAt);
const casesDesMois = () => tous<HTMLInputElement>('fieldset input[type=checkbox]', formulaire());
const saison = () => vivants(projet().plannedFlows).find((f) => f.name === 'Location d’été')!;
const ligne = () => tous<HTMLElement>('main .ligne-flux').find((l) => l.querySelector('[data-saison]'))!;
async function saisirLaSaison() {
  await mettre('Quoi', 'Location d’été', formulaire());
  await mettre('Revenu saisonnier', true, formulaire());
  await mettre('Total de l’année', '9600', formulaire());
  for (const m of ['mai', 'juin', 'juillet', 'août']) await mettre(m, true, formulaire());
}
async function credit(id: string, date: string, amount: number, label: string) {
  app.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: label.toLowerCase(), amount, state: 'untreated' });
  await rendu();
}

describe('[niveau 2] #626 — l’écran Flux prévus', () => {
  beforeAll(async () => {
    fixerLeJour('2026-01-05');
    await ouvrirLApplication();
    app.upsert('accounts', { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
    await rendu();
    await ecran('Flux prévus');
    await presser(bouton('Ajouter un revenu')!);
  });

  it('1 — la case, décochée ; cochée, le total et douze mois décochés remplacent le montant, le rythme et la date', async () => {
    expect(champDe('Revenu saisonnier', formulaire())!.checked).toBe(false);
    await mettre('Revenu saisonnier', true, formulaire());
    for (const l of ['Combien', 'Tous les', 'Unité', 'Vers le (jour)', 'Prochaine date', 'Le répartir', 'Montant variable', 'Tolérance']) expect(etiquette(l, formulaire()), l).toBeUndefined();
    expect(champDe('Total de l’année', formulaire())).toBeDefined();
    expect(casesDesMois().map((c) => c.checked)).toEqual(Array(12).fill(false));
    expect([...(champDe('L’argent attend sur', formulaire()) as unknown as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Peu importe', expect.any(String), 'Livret']);
    await mettre('Revenu saisonnier', false, formulaire());
    expect(champDe('Combien', formulaire())).toBeDefined();
  });

  it('1 — les refus se disent, et rien ne s’ajoute', async () => {
    await mettre('Quoi', 'Location d’été', formulaire());
    await mettre('Revenu saisonnier', true, formulaire());
    await envoyer();
    expect(t(formulaire())).toContain('Indiquez le total de l’année');
    await mettre('Total de l’année', '9600', formulaire());
    await envoyer();
    expect(t(formulaire())).toContain('Cochez au moins un mois');
    for (const c of casesDesMois()) await poser(c, true);
    await envoyer();
    expect(t(formulaire())).toContain('Décochez au moins un mois : un revenu de toute l’année n’est pas saisonnier');
    for (const c of casesDesMois()) await poser(c, false);
    expect(vivants(projet().plannedFlows)).toEqual([]);
  });

  it('1, 8 et 10 — la part se dit avant d’ajouter, et le total qui résulte ; ajouté, il est réparti et attend sur « Livret »', async () => {
    await mettre('Total de l’année', '10000', formulaire());
    for (const m of ['juin', 'juillet', 'août']) await mettre(m, true, formulaire());
    expect(t(formulaire())).toContain('9 999,99 € par an');
    await mettre('mai', true, formulaire());
    await mettre('Total de l’année', '9600', formulaire());
    expect(t(formulaire())).toContain('Soit 800,00 € par période');
    await mettre('L’argent attend sur', 'livret', formulaire());
    await envoyer();
    expect(saison()).toMatchObject({ amount: 240000, variable: true, periodicity: { months: [5, 6, 7, 8] } });
    expect(vivants(projet().tirelires)).toMatchObject([{ name: 'Location d’été', placement: [{ accountId: 'livret' }] }]);
    expect(vivants(projet().needs)).toMatchObject([{ kind: 'payout', amount: 960000 }]);
  });

  it('9 — la ligne : le total, les mois, la part, sans date ni case ; le total et les mois s’y corrigent', async () => {
    expect(t(ligne())).toContain('9 600,00 € par an, de mai à août');
    expect(t(ligne())).toContain('800,00 € par période');
    expect(t(ligne())).not.toContain('rochaine');
    expect(etiquette('Le répartir', ligne())).toBeUndefined();
    const total = () => ligne().querySelector<HTMLInputElement>('input[aria-label="Total de l’année"]')!;
    await poser(total(), '0');
    expect(t(ligne())).toContain('Indiquez le total de l’année');
    expect(total().value).toContain('600');
    await mettre('mai', false, ligne());
    await mettre('juin', false, ligne());
    await mettre('juillet', false, ligne());
    await mettre('août', false, ligne());
    expect(saison().periodicity.months, 'rien avant le bouton').toEqual([5, 6, 7, 8]);
    await presser(bouton('Enregistrer les mois', ligne())!);
    expect(t(ligne())).toContain('Cochez au moins un mois');
    for (const m of ['janvier', 'février', 'juillet']) await mettre(m, true, ligne());
    await presser(bouton('Enregistrer les mois', ligne())!);
    expect(saison()).toMatchObject({ amount: 320000, periodicity: { months: [1, 2, 7] } });
    expect(t(ligne())).toContain('9 600,00 € par an, en janvier, février et juillet');
  });

  it('5 et 9 — le panneau pose le motif, sans type, mois ni montant variable', async () => {
    await presser(bouton('Modifier', ligne())!);
    const panneau = () => tous<HTMLFormElement>('main form').find((f) => t(f).includes('Modifier le flux'))!;
    for (const l of ['Type', 'Montant variable', 'Tolérance']) expect(etiquette(l, panneau()), l).toBeUndefined();
    await mettre('Motif de libellé', 'location', panneau());
    panneau().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await rendu();
    expect(saison()).toMatchObject({ labelPattern: 'location', variable: true, amount: 320000, periodicity: { months: [1, 2, 7] } });
  });
});

describe('[niveau 2] #626 — l’assistant, les Opérations, le Bilan', () => {
  it('1 — déclaré à l’étape de l’assistant, il n’entre au projet, avec sa réserve, qu’à la validation', async () => {
    fixerLeJour('2026-01-05');
    await ouvrirLApplication();
    await arriverAuxComptes();
    expect(await etape('Revenus')).toBe(true);
    await saisirLaSaison();
    await envoyer();
    expect(t(ligne())).toContain('9 600,00 € par an, de mai à août');
    expect(saison()).toBeUndefined();
    await validerTelQuel();
    await rendu();
    expect(saison()).toMatchObject({ amount: 240000, variable: true });
    const reserve = vivants(projet().tirelires).find((x) => x.name === 'Location d’été')!;
    expect(vivants(projet().needs).filter((n) => n.tirelireId === reserve.id)).toMatchObject([{ kind: 'payout', amount: 960000 }]);
  });

  it('5 et 7 — la saison se propose et s’offre par ses mois ; le Bilan dit ses versements', async () => {
    fixerLeJour('2026-01-05');
    await ouvrirLApplication();
    await ecran('Flux prévus');
    await presser(bouton('Ajouter un revenu')!);
    await saisirLaSaison();
    await mettre('Motif de libellé', 'location', formulaire());
    await envoyer();
    await credit('v1', '2026-06-12', 150000, 'VIR LOCATION');
    await credit('v2', '2026-06-28', 260000, 'CHEQUE');
    await credit('v3', '2026-07-01', -100, 'CB');
    app.asOf = '2026-07-01';
    await ecran('Opérations');
    expect(t(document.querySelector('main')!)).toContain('« Location d’été, mai à août 2026 »');
    const lue = tous<HTMLElement>('main .row').find((r) => t(r).includes('CHEQUE'))!;
    await presser(bouton('CHEQUE', lue)!);
    // Le geste de la ligne paraît sur la ligne cochée seule (#993, point 1).
    await presser(lue.querySelector<HTMLElement>('label.cocher input')!);
    await presser(bouton('Rapprocher d’une opération prévue')!);
    expect(t(document.querySelector('main')!)).toContain('Location d’été, mai à août 2026');
    await allerAuBilan('Où j’en suis');
    const point = document.querySelector<HTMLElement>('main [data-saison]')!;
    expect(t(point)).toContain('Location d’été, mai à août 2026');
    expect(t(point)).toContain('1 versement, dont 1 à confirmer · 8 100,00 € encore attendus');
    expect(t(point)).toContain('1 500,00 € sur 9 600,00 €');
  });
});
