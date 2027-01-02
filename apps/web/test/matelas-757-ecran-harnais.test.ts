// @vitest-environment jsdom
/** Harnais d'audit de #757, composé des tests du codeur et complété : le matelas aux écrans Tirelires, Flux prévus, Plan, Bilan, et dans l'assistant. Le calcul et la ligne de commande : `packages/core/test/matelas-757-harnais.test.ts`. Sans navigateur ; foyer inventé (D84). Niveau 2 (D83) : des règles de D98, D94 et D96 ; 3 : les mots. */
import { beforeAll, describe, expect, it } from 'vitest';
import { formatCents, readAlerts } from '@tirelire/core';
import { MATELAS } from '../src/lib/explicationTirelires';
import { allerA, allerAuBilan, app, arriverAuxComptes, centimes, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, saisir, t, tous, validerTelQuel } from './ecran';

const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte)!;
const carte = (nom: string) => tous('.card.tirelire').find((c) => c.querySelector<HTMLInputElement>('input.nom')!.value === nom)!;
const champ = <E extends HTMLElement = HTMLInputElement>(libelle: string, dans: ParentNode): E => tous('label', dans).find((l) => t(l).startsWith(libelle))!.querySelector<E>('input, select')!;
const formulaire = () => document.querySelector<HTMLFormElement>('main form.edit')!;
async function envoyer(f = formulaire()) {
  f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}
const matelas = () => projet().needs.filter((n) => n.kind === 'buffer' && !n.deletedAt);
const attache = (id: string) => projet().plannedFlows.find((f) => f.id === id)!.bufferTirelireId;
const bloc = () => document.querySelector<HTMLElement>('[data-charges-sans-matelas]');
const ligneFlux = (id: string) => document.querySelector<HTMLElement>(`[data-matelas-charge="${id}"]`);

async function foyer() {
  fixerLeJour('2026-04-10');
  await ouvrirLApplication();
  const P = app.store.load().accounts.find((a) => a.kind === 'principal')!.id;
  for (const [id, name, need] of [['ch', 'Charges', 'Eau'], ['im', 'Impôt', 'Taxe']] as const) {
    app.upsert('tirelires', { id, name, placement: [], openingBalances: [{ accountId: P, amount: id === 'ch' ? 18000 : 22000 }], openingDate: '2026-01-01' });
    app.upsert('needs', { id: `n-${id}`, tirelireId: id, kind: 'dueDate', name: need, amount: id === 'ch' ? 60000 : 30000, periodicity: M(12, '2026-09-10'), priority: 10 });
  }
  app.upsert('plannedFlows', { id: 'rev', name: 'Salaire', kind: 'income', amount: 300000, accountId: P, periodicity: M(1, '2026-01-01'), dateWindowDays: 5 });
  app.upsert('plannedFlows', { id: 'ass', name: 'Assurance', kind: 'fixedCharge', amount: -4000, accountId: P, periodicity: M(1, '2026-01-08'), dateWindowDays: 5 });
  app.upsert('plannedFlows', { id: 'ene', name: 'Énergie', kind: 'fixedCharge', amount: -12000, accountId: P, periodicity: M(1, '2026-01-08'), dateWindowDays: 5 });
  await rouvrirLApplication();
}

describe('[niveau 2] #757 — prévoir, rattacher et lire un matelas', () => {
  beforeAll(foyer);

  it('points 5 et 6 : sans matelas, l’écran Flux prévus n’offre rien ; l’écran Tirelires liste les charges et propose, sans compter dans « À ajuster »', async () => {
    await ecran('Flux prévus');
    expect(tous('[data-matelas-charge]')).toHaveLength(0);
    expect(readAlerts(projet(), { today: '2026-04-10' }).some((a) => /matelas/i.test(a.message))).toBe(false);
    await ecran('Tirelires');
    expect(bloc()!.hasAttribute('open')).toBe(false);
    expect(t(bloc())).toContain('Charges sans matelas : 2 820,00 € par an');
    await presser(bouton('Prévoir un matelas', bloc()!));
    expect(champ('Montant pour l', bloc()!).value).toBe('130,00'); // 5 % de 2 520 € : la taxe, qu'il ne couvrira pas, ne compte pas (hypothèse, D98)
    const taxe = bloc()!.querySelector<HTMLElement>('[data-charge="n-im"]')!;
    expect(taxe.querySelector('input')!.disabled).toBe(true);
    expect(t(taxe)).toMatch(/réuni/);
  });

  it('accepter crée le matelas dans la tirelire choisie et rattache les charges gardées ; la tirelire liste ce qu’il couvre, avec sa part', async () => {
    const energie = bloc()!.querySelector<HTMLInputElement>('[data-charge="ene"] input')!;
    energie.click();
    await rendu();
    expect(champ('Montant pour l', bloc()!).value).toBe('50,00'); // 5 % de 1 080 €, à la dizaine
    await envoyer(bloc()!.querySelector('form')!);
    expect(matelas()).toMatchObject([{ tirelireId: 'ch', amount: 5000 }]);
    expect([attache('ass'), attache('ene')]).toEqual(['ch', undefined]);
    const c = t(carte('Charges'));
    expect(c).toContain('4,17 € à mettre de côté par période');
    expect(c).toMatch(/Couvre : .*Eau.*Assurance/);
    expect(t(bloc())).not.toContain('Eau');
  });

  it('point 1 : un second matelas est refusé avec le message du cœur, la saisie reste', async () => {
    await presser(bouton("Ajouter un objectif d'un autre type", carte('Charges')));
    await saisir(champ<HTMLSelectElement>('Type', formulaire()), 'buffer');
    expect(t(formulaire())).toContain('absorbe les aléas des charges');
    await saisir(champ('Montant pour l', formulaire()), '50');
    expect(t(formulaire())).toContain('soit 4,17 € à mettre de côté par période');
    await envoyer();
    expect(t(formulaire().querySelector('.err'))).toMatch(/matelas/);
    expect(champ('Montant pour l', formulaire()).value).toBe('50');
    expect(matelas()).toHaveLength(1);
    await presser(bouton('Annuler', formulaire()));
  });

  it('point 2 : une charge se détache et se rattache sur place', async () => {
    await ecran('Flux prévus');
    expect(t(ligneFlux('ass'))).toContain('se prend sur le matelas de « Charges »');
    await saisir(ligneFlux('ass')!.querySelector('select')!, '');
    expect(attache('ass')).toBeUndefined();
    await saisir(ligneFlux('ass')!.querySelector('select')!, 'ch');
    expect(attache('ass')).toBe('ch');
    expect(ligneFlux('rev')).toBeNull();
  });

  it('point 3 : le Plan met la part sur sa ligne, et donne l’année en charges, matelas et ensemble', async () => {
    await allerA('Plan');
    const an = document.querySelector('[data-annee-matelas]');
    expect(t(an)).toMatch(/Ensemble ?1 130,00 €.*Charges ?1 080,00 €.*Matelas ?50,00 €/);
    const ligne = tous('main .row').find((r) => t(r.querySelector('strong')) === 'Matelas')!;
    expect(t(ligne)).toContain('4,17 € par période');
  });

  it('point 4 : un dépassement se lit au Bilan, avec ce que le matelas retient sur son plafond et le total', async () => {
    const P = projet().accounts.find((a) => a.kind === 'principal')!.id;
    app.applyPatch({ operations: [{ id: 'o', accountId: P, origin: 'imported', date: '2026-04-08', label: 'ASSUR', normalizedLabel: 'ASSUR', amount: -4500, state: 'locked', plannedFlowId: 'ass', plannedDate: '2026-04-08' }], subOperations: [{ id: 's1', operationId: 'o', share: { kind: 'fixed', amount: -4000 } }, { id: 's2', operationId: 'o', share: { kind: 'variable' }, tirelireId: 'ch' }] });
    await rendu();
    await allerAuBilan('Où j’en suis');
    const lu = t(document.querySelector('[data-matelas]'));
    expect(lu).toContain('sur 50,00 €');
    expect(lu).toContain('5,00 € absorbés sur les douze dernières périodes');
    expect(lu).toMatch(/Assurance, .*5,00 €/);
    // Ce qu'ils retiennent ensemble se lit dans le chiffre de la section (#1030) ; seul, sa ligne en tient lieu.
    const carte = () => document.querySelector<HTMLElement>('[data-matelas]')!;
    const retenu = () => tous('[data-matelas-de] > .num', carte()).map((x) => centimes(t(x).split('sur')[0]!));
    expect(carte().querySelector('[data-chiffre]')).toBeNull();
    expect(retenu()).toHaveLength(1);
    app.upsert('needs', { id: 'mat-im', tirelireId: 'im', kind: 'buffer', amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15 });
    await rendu();
    expect(retenu()).toHaveLength(2);
    expect(t(carte().querySelector('[data-chiffre]'))).toBe(t({ textContent: `2 matelas · ${formatCents(retenu().reduce((a, b) => a + b, 0))}` } as Element));
    app.remove('needs', 'mat-im');
    await rendu();
    expect(matelas()).toHaveLength(1);
  });

  it('point 1 : il se corrige dans son panneau, où sa part s’arrête, et se retire de la carte', async () => {
    await ecran('Tirelires');
    const ligne = () => tous('.ligne', carte('Charges')).find((l) => t(l).includes('Matelas'))!;
    await presser(bouton('Modifier', ligne()));
    await presser(champ('Arrêter sa part', formulaire()));
    await envoyer();
    const suite = tous<HTMLButtonElement>('button', carte('Charges')).find((x) => /passé/.test(t(x)));
    if (suite) await presser(suite);
    expect(matelas().at(-1)!.monthlyAmount).toBe(0);
    expect(t(carte('Charges'))).toContain('Sa part est arrêtée');
    window.confirm = () => true;
    await presser(ligne().querySelector<HTMLButtonElement>('button.danger')!);
    expect(matelas()).toEqual([]);
  });
});

describe('[niveau 2] #757 · 4 et 8 — un matelas plein, puis entamé', () => {
  beforeAll(async () => {
    await foyer();
    const P = projet().accounts.find((a) => a.kind === 'principal')!.id;
    app.upsert('tirelires', { ...projet().tirelires.find((x) => x.id === 'ch')!, openingBalances: [{ accountId: P, amount: 40000 }] });
    app.upsert('needs', { id: 'mat', tirelireId: 'ch', kind: 'buffer', amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15 });
    await rouvrirLApplication();
  });

  it('point 4 : plein, « À ajuster » le dit et offre d’arrêter sa part', async () => {
    await allerAuBilan('À ajuster');
    expect(t(document.querySelector('main'))).toContain('Le matelas « Matelas » dans « Charges » est plein');
    expect(tous('main button, main label, main option').some((x) => /Arrêter la part/.test(t(x)))).toBe(true);
  });

  it('point 4 : entamé alors que sa part est arrêtée, « À ajuster » propose de la reprendre', async () => {
    app.upsert('needs', { ...projet().needs.find((n) => n.id === 'mat')!, monthlyAmount: 0 });
    const P = projet().accounts.find((a) => a.kind === 'principal')!.id;
    app.applyPatch({ operations: [{ id: 'gros', accountId: P, origin: 'imported', date: '2026-02-08', label: 'FUITE', normalizedLabel: 'FUITE', amount: -24000, state: 'locked' }], subOperations: [{ id: 'sg', operationId: 'gros', share: { kind: 'variable' }, tirelireId: 'ch' }] });
    await rendu();
    await allerAuBilan('À ajuster');
    expect(t(document.querySelector('main'))).toMatch(/matelas « Matelas » dans « Charges »/);
    expect(tous('main button, main label, main option').some((x) => /Reprendre la part/.test(t(x)))).toBe(true);
  });

  it('point 1 : révisé, chacune de ses versions dit ce qu’elle couvre, jamais qu’elle ne couvre rien', async () => {
    app.upsert('needs', { ...projet().needs.find((n) => n.id === 'mat')!, activeTo: '2026-04-30' });
    app.upsert('needs', { id: 'mat2', tirelireId: 'ch', kind: 'buffer', amount: 24000, periodicity: M(12, '2026-01-01'), priority: 15, activeFrom: '2026-05-01' });
    await ecran('Tirelires');
    expect(t(document.querySelector('[data-matelas="mat"]'))).toMatch(/Couvre : .*Eau/);
    const aVenir = t(document.querySelector('[data-matelas="mat2"]'));
    expect(aVenir).toContain('20,00 € à mettre de côté par période');
    expect(aVenir).toMatch(/Couvrira : .*Eau/);
    expect(aVenir).not.toContain('Ne couvre encore aucune charge');
  });

  it('[niveau 3] point 8 : les textes du matelas ne disent ni « coussin », ni « marge », ni « enveloppe »', async () => {
    await ecran('Tirelires');
    expect(MATELAS).not.toMatch(/coussin|minimum à garder|marge|reste disponible|enveloppe/i);
    expect(MATELAS.match(/\./g)).toHaveLength(1);
    for (const x of tous('[data-matelas], [data-charges-sans-matelas]')) expect(t(x)).not.toMatch(/coussin|minimum à garder|marge|reste disponible|enveloppe/i);
  });
});

describe('[niveau 2] #757 · 7 — l’assistant sur un projet vierge', () => {
  it('il offre le matelas de l’exemple, l’écrit dans le brouillon, et la validation le garde avec la charge rattachée', async () => {
    fixerLeJour('2026-09-06');
    await ouvrirLApplication();
    await arriverAuxComptes();
    expect(await etape('Charges fixes')).toBe(true);
    expect(await etape('Pas tous les mois')).toBe(true);
    expect(t(carte('Assurance auto'))).toContain('Matelas');
    expect(matelas()).toEqual([]);
    await validerTelQuel();
    expect(matelas()).toMatchObject([{ amount: 6000 }]);
    const f = projet().plannedFlows.find((x) => x.name === 'Assurance habitation')!;
    expect(f.bufferTirelireId).toBe(matelas()[0]!.tirelireId);
  });
});

describe('[niveau 2] #757 · 5 — un nouveau matelas ne couvre que les charges retenues', () => {
  it('décochée, une charge encore rattachée à la tirelire s’en détache : la carte dit couvert ce qui a été retenu', async () => {
    await foyer();
    app.upsert('needs', { id: 'vieux', tirelireId: 'ch', kind: 'buffer', amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15, activeTo: '2026-03-31' });
    for (const id of ['ass', 'ene']) app.upsert('plannedFlows', { ...projet().plannedFlows.find((f) => f.id === id)!, bufferTirelireId: 'ch' });
    await ecran('Tirelires');
    await presser(bouton('Prévoir un matelas', bloc()!));
    bloc()!.querySelector<HTMLInputElement>('[data-charge="ene"] input')!.click();
    await rendu();
    await presser(bouton('Enregistrer', bloc()!));
    const neuf = matelas().find((n) => n.id !== 'vieux')!;
    const dit = t(document.querySelector(`[data-matelas="${neuf.id}"]`));
    expect(dit).toContain('Couvre : Eau (échéance), Assurance (charge fixe)');
    expect(dit).not.toContain('Énergie');
    expect([attache('ass'), attache('ene')]).toEqual(['ch', undefined]);
  });
});
