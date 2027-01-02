// @vitest-environment jsdom
/**
 * Harnais d'audit de #472, composé parmi les tests du codeur (« L'historique rassemble ses écrans »),
 * sans navigateur : l'application montée sous jsdom (`ecran.ts`). Chaque titre dit le point du « Fait quand »
 * qu'il vérifie. Niveaux (D83) : 1 pour l'accès (I3, I5) et pour « rien n'est écrit à l'ouverture » (I10) ;
 * 2 pour ce qu'une saisie, une correction, un lissage et un automatisme sont et font (D88, D96) ; 3 pour les mots.
 *
 * Le projet : l'exemple, avec une correction du loyer d'octobre (650 € le 7 au lieu de 700 € le 5),
 * l'internet d'octobre masqué, le virement Livret A d'octobre corrigé (deux côtés), et le lissage de
 * la taxe foncière en trois parts (30, 30 et 40 €).
 */
import { describe, expect, it } from 'vitest';
import { alive, applyPatchToLedger, correctPlannedOperation, euros, exampleLedger, formatCents, smoothingAnswer, type Ledger } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ecran, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const fmt = (c: number) => formatCents(c).replace(/[\s  ]+/g, ' ');

function exempleAvecCorrectionsEtLissage(): Ledger {
  let l = exampleLedger();
  l = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-loyer', '2026-10-05', euros(650), '2026-10-07'));
  l = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-internet', '2026-10-12', 0, '2026-10-12'));
  l = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-vir-livret', '2026-10-28', euros(-500), '2026-10-28'));
  l = { ...l, shortfallAnswers: [], operations: l.operations.filter((o) => o.id !== 'op-lissage-tf'), subOperations: l.subOperations.filter((s) => s.operationId !== 'op-lissage-tf') };
  const w = smoothingAnswer(l, 'need-tf', '2026-10-15', [
    { amount: euros(30), date: '2026-08-28' },
    { amount: euros(30), date: '2026-09-28' },
    { amount: euros(40), date: '2026-10-10' },
  ]);
  l = applyPatchToLedger(l, w.patch);
  return { ...l, shortfallAnswers: [...l.shortfallAnswers, w.answer] };
}

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  app.asOf = '2026-09-06';
  await rendu();
}

const h1 = () => t(document.querySelector('main h1'));
const ongletActif = () => t(document.querySelector('.tabbar button.active'));
const lienRetour = () => tous<HTMLAnchorElement>('main a').find((a) => t(a).startsWith('‹'));
/** Les deux points d'entrée de l'écran Opérations : libellé, phrase, et s'ils sont dans le bloc sans opération. */
const points = () =>
  tous<HTMLButtonElement>('main button')
    .filter((b) => ['Saisie manuelle', 'Automatismes'].includes(t(b.querySelector('strong'))))
    .map((b) => ({ nom: t(b.querySelector('strong')), phrase: t(b.querySelector('.sub')), dansLeBloc: !!b.closest('[data-sans-operation]') }));

/** L'écran Opérations, sur toutes les opérations. */
async function toutesLesOperations(): Promise<void> {
  await allerA('Opérations');
  const s = tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => t(o) === 'Non traitées'))!;
  await saisir(s, [...s.options].find((o) => t(o) === 'Toutes')!.value);
}
/** La ligne de la liste dont le libellé (le `strong`) est `libelle`, et qui répond à `motif`. */
const ligne = (libelle: string, motif?: RegExp) => tous('main .row').find((r) => t(r.querySelector('strong')) === libelle && (!motif || motif.test(t(r))));

describe('#472 · la Saisie et les automatismes, avec l’historique', () => {
  it('[niveau 1] points 1 et 2 (I3, I5) — sans opération, l’écran Opérations offre les deux points d’entrée, avec leur phrase, hors du bloc sans opération ; « Plus » n’a plus « Saisie manuelle »', async () => {
    await ouvrirLApplication();
    await allerA('Opérations');
    expect(document.querySelector('main [data-sans-operation]')).not.toBeNull();
    expect(points()).toEqual([
      { nom: 'Saisie manuelle', phrase: expect.stringMatching(/\S/), dansLeBloc: false },
      { nom: 'Automatismes', phrase: expect.stringMatching(/\S/), dansLeBloc: false },
    ]);
    await allerA('Plus');
    expect(t(document.querySelector('main'))).not.toContain('Saisie manuelle');
  });

  it('[niveau 1] point 1 (I5) — avec des opérations, « Saisie manuelle » ouvre la Saisie en deux gestes ; l’onglet Opérations y est marqué ; « ‹ Opérations » ramène à l’écran d’où l’on vient', async () => {
    await ouvrirSur(exampleLedger());
    await allerA('Opérations');
    expect(points().map((p) => p.nom)).toEqual(['Saisie manuelle', 'Automatismes']);
    expect(await cliquer('Saisie manuelle')).toBe(true);
    expect(h1()).toBe('Saisie manuelle');
    expect(ongletActif()).toBe('☰Opérations');
    expect(t(lienRetour())).toBe('‹ Opérations');
    await presser(lienRetour()!);
    expect(h1()).toMatch(/^Opérations/);
    // Depuis le Plan (le bandeau de l'accueil y mène) : le retour ramène au Plan.
    await allerA('Plan');
    app.go('entries');
    await rendu();
    expect(ongletActif()).toBe('☰Opérations');
    await presser(lienRetour()!);
    expect(app.view).toBe('plan');
    // Sans écran d'où l'on vient : l'écran Opérations, jamais « Plus ».
    app.switchTab('entries');
    await rendu();
    await presser(lienRetour()!);
    expect(app.view).toBe('operations');
  });

  it('[niveau 2] points 2 et 3 — l’écran Automatismes porte la section du Bilan ; le Bilan ne l’a plus', async () => {
    const l = exampleLedger();
    l.automations.push(
      { id: 'auto-1', name: 'Courses', rank: 'm', selection: { labelPattern: 'SUPERMARCHE' }, action: { categoryId: 'cat-alim', state: 'reconcile' } },
      { id: 'auto-2', rank: 'n', selection: { labelPattern: 'PHARMACIE' }, action: { state: 'lock' }, validTo: '2026-06-30' },
    );
    await ouvrirSur(l);
    const n = alive(projet().automations).length;
    expect(n, 'l’exemple n’a pas d’automatisme : ce test ne vérifie rien').toBeGreaterThan(0);
    expect(await ecran('Automatismes')).toBe(true);
    expect(h1()).toBe('Automatismes');
    expect(ongletActif()).toBe('☰Opérations');
    expect(t(lienRetour())).toBe('‹ Opérations');
    expect(t(document.querySelector('main p.muted'))).toBe('Rejoués sur les opérations non verrouillées. Quand deux automatismes posent la même chose sur une opération, celui du haut de la liste (rang 1) l’emporte. On les crée depuis l’écran Opérations : on cherche, on ajoute des actions, on enregistre.');
    const carte = document.querySelector('main h1 ~ .card')!;
    const lignes = tous('.automatisme > .row', carte);
    expect(lignes.map(t)).toHaveLength(n);
    expect(lignes.every((r) => /→ /.test(t(r)))).toBe(true);
    expect(lignes.some((r) => /jusqu’au 30\/06\/2026/.test(t(r)))).toBe(true);
    // Le « × » ouvre l'aperçu, qui nomme l'automatisme ; rien n'est écrit avant « Supprimer » (#802).
    const questions: string[] = [];
    for (let i = 0; i < n; i++) {
      await presser(tous<HTMLButtonElement>('.automatisme > .row button', carte).find((b) => t(b) === '×')!);
      questions.push(t(carte.querySelector('.retrait strong')));
      expect(alive(projet().automations)).toHaveLength(n - i);
      await presser(tous<HTMLButtonElement>('.retrait button', carte).find((b) => t(b) === 'Supprimer')!);
    }
    expect(questions.every((q) => /^Supprimer l’automatisme « .+ » \?$/.test(q))).toBe(true);
    expect(alive(projet().automations)).toEqual([]);
    expect(t(carte)).toBe('Aucun automatisme pour l\'instant.');

    await allerA('Bilan');
    expect(tous('main h2').map(t)).not.toContain('Automatismes');
  });
});

describe('#472 · une correction et un lissage se lisent pour ce qu’ils sont', () => {
  it('[niveau 2] points 4, 5 et 6 — dans l’écran Saisie : la correction dit ce qu’elle corrige et ce qu’elle en fait, le lissage ses parts sans « 0,00 € » ; ni l’une ni l’autre n’offre « Modifier », toutes deux gardent « × »', async () => {
    await ouvrirSur(exempleAvecCorrectionsEtLissage());
    expect(await ecran('Saisie manuelle')).toBe(true);
    const loyer = t(ligne('Loyer locatif'));
    expect(loyer).toContain(`correction de l’opération prévue « Loyer locatif » du 5 oct. 2026 : ${fmt(euros(650))} le 7 oct. 2026`);
    expect(loyer).toContain('son montant se décide au Plan');
    const internet = t(ligne('Internet et mobiles'));
    expect(internet).toContain('correction de l’opération prévue « Internet et mobiles » du 12 oct. 2026 : masquée, elle n’aura pas lieu');
    const lissage = ligne('Lissage — Taxe foncière')!;
    expect(t(lissage)).toContain(`lissage décidé · 3 parts, ${fmt(euros(100))} : ${fmt(euros(30))} le 28 août 2026, ${fmt(euros(30))} le 28 sept. 2026, ${fmt(euros(40))} le 10 oct. 2026`);
    expect(t(lissage)).not.toMatch(/(^|[^\d])0,00 €/);
    expect(lissage.querySelector(':scope > .num')).toBeNull();
    for (const r of [ligne('Loyer locatif')!, ligne('Internet et mobiles')!, lissage, ...tous('main .row').filter((x) => t(x.querySelector('strong')) === 'Virement Livret A')]) {
      const boutons = tous('button', r).map(t);
      expect(boutons, t(r)).not.toContain('Modifier');
      expect(boutons, t(r)).toContain('×');
    }
    // Une saisie ordinaire garde sa ligne et son « Modifier ».
    const dentiste = ligne(projet().operations.find((o) => o.id === 'op-dentiste')!.label)!;
    expect(tous('button', dentiste).map(t)).toEqual(['Modifier', '×']);
    expect(t(dentiste)).not.toMatch(/correction|lissage|se décide au Plan/);
  });

  it('[niveau 2] points 4 et 5 — dans la liste de l’écran Opérations, le même texte ; la correction ne dit pas « rapprochée de », le salaire de l’exemple le dit toujours', async () => {
    await ouvrirSur(exempleAvecCorrectionsEtLissage());
    await toutesLesOperations();
    const loyer = t(ligne('Loyer locatif'));
    expect(loyer).toContain(`correction de l’opération prévue « Loyer locatif » du 5 oct. 2026 : ${fmt(euros(650))} le 7 oct. 2026`);
    expect(loyer).not.toContain('rapprochée de');
    expect(t(ligne('Internet et mobiles'))).toContain('masquée, elle n’aura pas lieu');
    const lissage = t(ligne('Lissage — Taxe foncière'));
    expect(lissage).toContain('lissage décidé · 3 parts');
    expect(lissage).not.toMatch(/(^|[^\d])0,00 €/);
    expect(t(ligne('VIR SALAIRE AOUT'))).toMatch(/rapprochée de « Salaire » prévu le/);
  });

  it('[niveau 2] point 6 — « × » d’une correction et d’un lissage dans la Saisie : la même question qu’à main, la saisie retirée', async () => {
    await ouvrirSur(exempleAvecCorrectionsEtLissage());
    expect(await ecran('Saisie manuelle')).toBe(true);
    const questions: string[] = [];
    const confirmer = window.confirm;
    window.confirm = (m?: string) => (questions.push(String(m)), true);
    try {
      await presser(tous<HTMLButtonElement>('button', ligne('Loyer locatif')!).find((b) => t(b) === '×')!);
      await presser(tous<HTMLButtonElement>('button', ligne('Lissage — Taxe foncière')!).find((b) => t(b) === '×')!);
    } finally {
      window.confirm = confirmer;
    }
    expect(questions).toEqual(['Supprimer « Loyer locatif » ?', 'Supprimer « Lissage — Taxe foncière » ?']);
    const vivantes = alive(projet().operations);
    // Les loyers que le relevé a rapprochés restent.
    expect(vivantes.some((o) => o.plannedFlowId === 'flow-loyer' && o.origin === 'manual')).toBe(false);
    expect(vivantes.some((o) => o.label === 'Lissage — Taxe foncière')).toBe(false);
  });
});

describe('#472 · « sans tirelire » et « reste à ventiler »', () => {
  it('[niveau 3] point 7 — la Saisie dit « — (sans tirelire) » ; le panneau de ventilation, « — (sans tirelire) » et « reste à ventiler : » ; ni l’un ni l’autre ne dit « non affecté »', async () => {
    await ouvrirSur(exampleLedger());
    expect(await ecran('Saisie manuelle')).toBe(true);
    expect(await cliquer('Saisir une opération')).toBe(true);
    const tirelire = tous<HTMLSelectElement>('main form.edit label').find((l) => t(l).startsWith('Tirelire'))!.querySelector('select')!;
    expect(t(tirelire.options[0]!)).toBe('— (sans tirelire)');
    expect(t(document.querySelector('main'))).not.toMatch(/hors tirelires|non affecté/i);

    await toutesLesOperations();
    const op = tous<HTMLButtonElement>('main button.label').find((b) => t(b.querySelector('strong')) === 'VIR SALAIRE AOUT')!;
    await presser(op);
    const choix = tous<HTMLSelectElement>('main form.edit label').filter((l) => t(l).startsWith('Tirelire')).map((l) => t(l.querySelector('select')!.options[0]!));
    expect(choix.length).toBeGreaterThan(0);
    expect(choix.every((c) => c === '— (sans tirelire)' || /^— \(.+\)$/.test(c))).toBe(true);
    const genre = tous<HTMLSelectElement>('main form.edit select').find((x) => [...x.options].some((o) => t(o) === 'Montant fixe'))!;
    await saisir(genre, 'fixed');
    const montant = tous<HTMLInputElement>('main form.edit input[inputmode=decimal]').pop()!;
    await saisir(montant, '1000');
    await attendre(() => tous('main form.edit span.small').some((x) => /^reste à ventiler : /.test(t(x))), '« reste à ventiler »');
    expect(t(document.querySelector('main'))).not.toMatch(/hors tirelires|non affecté/i);
  });
});

describe('#472 · rien d’autre ne bouge', () => {
  it('[niveau 1] point 8 (I10) — ouvrir l’écran Opérations, la Saisie, les automatismes et le Bilan n’écrit rien', async () => {
    await ouvrirSur(exempleAvecCorrectionsEtLissage());
    const avant = JSON.stringify(projet());
    await toutesLesOperations();
    expect(await cliquer('Saisie manuelle')).toBe(true);
    await presser(lienRetour()!);
    expect(await cliquer('Automatismes')).toBe(true);
    await allerA('Bilan');
    await rendu();
    expect(JSON.stringify(projet())).toBe(avant);
  });
});
