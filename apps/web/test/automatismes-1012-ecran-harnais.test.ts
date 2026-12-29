// @vitest-environment jsdom
/* Harnais d'audit de #1012 : l'écran Automatismes, point 4 du « Fait quand », sur l'exemple (D108). */
import { describe, expect, it, vi } from 'vitest';
import { alive, automationsByRank, moveAutomation, normalizeLabel, readAutomations, type Operation } from '@tirelire/core';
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

describe('[niveau 2] #1012 · « L’écran Automatismes »', () => {
  it('[niveau 1] I10 · chaque automatisme en clair, sa liste, le rang montré puis validé ou annulé', async () => {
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

  it('[niveau 1] I10 · au-delà de 50, par tranches ; « Valider » écrit l’aperçu ; un refus se dit dans le panneau et rien n’est écrit ; seul, pas de rang à choisir', async () => {
    await ouvrirLesAutomatismes();
    // Inventés (D84) : soixante opérations, et deux automatismes qui les classent autrement, sous ceux de l'exemple.
    const [x, y] = alive(app.ledger.categories).filter((c) => c.nature === 'expense').map((c) => c.id);
    const operations: Operation[] = Array.from({ length: 60 }, (_, i) => ({ id: `essai-${i}`, accountId: app.ledger.accounts[0]!.id, origin: 'imported', date: '2026-08-01', label: `ESSAI DE RANG ${i}`, normalizedLabel: normalizeLabel(`ESSAI DE RANG ${i}`), amount: -100, state: 'untreated' }));
    const essai = (id: string, rank: string, categoryId: string) => ({ id, rank, name: id, selection: { labelPattern: 'ESSAI DE RANG' }, action: { categoryId } });
    app.applyEcriture({ operations, subOperations: [], automations: [essai('essai-haut', '02', x!), essai('essai-bas', '01', y!)] });
    await rendu();
    const ligne = (id: string) => document.querySelector(`main [data-automatisme="${id}"]`)!;
    await presser(bouton(ligne('essai-haut'), '60 opérations classées'));
    expect(tous('.operations .row', ligne('essai-haut')).length).toBe(50);
    await presser(bouton(ligne('essai-haut'), 'Afficher 10 de plus'));
    expect(tous('.operations .row', ligne('essai-haut')).length).toBe(60);

    const n = lignes().length;
    await choisir(ligne('essai-bas'), n - 1);
    const panneau = () => ligne('essai-bas').querySelector('.panneau')!;
    expect(t(panneau())).toContain(`Placer l’automatisme « essai-bas » au rang ${n - 1} ?`);
    expect(t(panneau())).toContain('60 opérations changeront');
    expect(bouton(panneau(), 'Afficher 10 de plus')).toBeDefined();

    // Le refus tombe à l'écriture du rang, après les opérations : rien ne doit en rester.
    const etat = () => JSON.stringify([projet().operations, projet().subOperations, projet().automations]);
    const avant = etat();
    const upsert = app.store.upsert.bind(app.store);
    const espion = vi.spyOn(app.store, 'upsert').mockImplementation(((table: string, ligne: never) => {
      if (table === 'automations') throw new Error('refus inventé');
      upsert(table as never, ligne);
    }) as never);
    await presser(bouton(panneau(), 'Valider'));
    espion.mockRestore();
    expect(t(panneau())).toContain('Rien n’a été écrit');
    expect(t(panneau())).toContain('refus inventé');
    expect(etat()).toBe(avant);

    const prevu = moveAutomation(projet(), 'essai-bas', n - 1);
    if (!prevu.ok) throw new Error(prevu.message);
    await presser(bouton(panneau(), 'Valider'));
    const ecrit = projet();
    for (const o of prevu.ecriture.operations) expect(ecrit.subOperations.filter((s) => s.operationId === o.id && !s.deletedAt).map((s) => s.categoryId)).toEqual([y]);
    expect(prevu.ecriture.operations.length).toBe(60);
    expect(automationsByRank(ecrit).map((a) => a.id).slice(-2)).toEqual(['essai-bas', 'essai-haut']);

    app.applyEcriture({ operations: [], subOperations: [], removedAutomations: automationsByRank(projet()).slice(1).map((a) => a.id) });
    await rendu();
    expect(lignes().length).toBe(1);
    expect(document.querySelector('main [data-automatisme] select')).toBeNull();
  });
});
