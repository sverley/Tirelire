// @vitest-environment jsdom
/**
 * Harnais d'audit de #39, second fichier, hors registre, à l'écran et sans navigateur : ce que
 * chaque écran montre sans budget (U5), et comment il revient à celui d'aujourd'hui dès qu'un budget existe, sans recharger. Des données inventées.
 */
import { describe, expect, it } from 'vitest';
import { addDays, alive, emptyLedger, euros, liveSubOperations, shortDate, type Ledger } from '@tirelire/core';
import { JOUR, allerA, allerAuBilan, app, attendre, cliquer, cliquerExactement, ecran, ouvrirLApplication, presser, projet, rendu, saisir, saisirQuiCommence, t, tous, toutesLesOperations, lectureAffichee } from './ecran';

const PRINCIPAL = 'acc-principal';
const TIRELIRE = { id: 'ti', name: 'Vacances', placement: [], openingBalances: [], openingDate: addDays(JOUR, -60) };
const FLUX = { id: 'loyer', name: 'Loyer', kind: 'fixedCharge' as const, amount: -euros(900), accountId: PRINCIPAL, periodicity: { interval: 1, unit: 'month' as const, anchorDate: JOUR }, dateWindowDays: 3 };

/** Un compte principal et, selon le cas, un achat et un salaire importés, sans rien d'un budget. */
function base({ operations = true, ilYA = 3 }: { operations?: boolean; ilYA?: number } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: PRINCIPAL, name: 'Compte principal', kind: 'principal', openingBalance: euros(1000), openingDate: addDays(JOUR, -90) });
  l.categories.push({ id: 'courses', name: 'Courses', nature: 'expense' } as never);
  if (operations) {
    l.operations.push({ id: 'achat', accountId: PRINCIPAL, origin: 'imported', date: addDays(JOUR, -ilYA), label: 'CARTE EPICERIE', normalizedLabel: 'CARTE EPICERIE', amount: -euros(85.4), state: 'untreated' });
    l.operations.push({ id: 'autre', accountId: PRINCIPAL, origin: 'imported', date: addDays(JOUR, -ilYA), label: 'CARTE LIBRAIRIE', normalizedLabel: 'CARTE LIBRAIRIE', amount: -euros(12), state: 'untreated' });
  }
  return l;
}
async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
}
const texte = () => t(document.querySelector('main'));
const boutons = (dans = 'main') => tous(`${dans} button`).map(t);
const primaires = () => tous('main .card.accent button.primary').map(t);
const libelles = () => tous('main label.f').map((l) => t(l));
const choixDeTirelire = () => libelles().filter((l) => l.startsWith('Tirelire'));
const DU_PLAN = ['Revenus prévus', 'Charges fixes', 'Dotations', 'Aucun virement', 'Aucun revenu prévu', 'Virements permanents', 'Période du'];

describe('#39 [niveau 3] l’accueil d’une base vide', () => {
  it('[niveau 3] point 1 : le titre et les quatre boutons, un seul primaire ; les textes dans l’aide ; « Importer un relevé » ouvre Import', async () => {
    await ouvrirLApplication();
    expect(texte()).toContain('Bienvenue dans Tirelire');
    expect(boutons('main .card.accent .actions')).toEqual(['Construire mon budget', 'Charger l\'exemple', 'Importer un relevé', 'Importer une sauvegarde']);
    expect(primaires()).toEqual(['Construire mon budget']);
    await presser(document.querySelector<HTMLElement>('main .card.accent .aide-repere')!);
    const aide = t(document.querySelector('dialog'));
    expect(aide).toContain('répondez à quelques questions, et Tirelire construit votre budget');
    expect(aide).toContain('pour seulement suivre vos dépenses. Vos relevés se classent par catégorie ; ni budget ni tirelire n\'est nécessaire.');
    await cliquerExactement('Fermer');
    expect(await cliquerExactement('Importer un relevé')).toBe(true);
    expect(app.view).toBe('import');
  });

  it('[niveau 3] points 3 et 4 : le Bilan et Opérations vides gardent leur texte et disent l’import', async () => {
    await ouvrirLApplication();
    await allerAuBilan('Où j’en suis');
    expect(texte()).toContain('Le Bilan lira votre budget, période par période');
    expect(boutons('main .card.accent')).toEqual(['Construire mon budget', 'Importer un relevé']);
    expect(primaires()).toEqual(['Construire mon budget']);
    await cliquerExactement('Importer un relevé');
    expect(app.view).toBe('import');
    await allerA('Opérations');
    expect(t(document.querySelector('[data-sans-operation] p'))).toBe('Aucune opération pour l\'instant : votre budget et votre plan se tiennent sans elles ; des opérations, importées d\'un relevé ou saisies, les confronteront au réel ; sans budget, elles se classent et s\'analysent par catégorie.');
    expect(boutons('main [data-sans-operation]')).toEqual(['Importer un relevé', 'Saisie manuelle']);
  });
});

describe('#39 [niveau 3] point 2 : le Plan sans budget', () => {
  it('[niveau 3] avec des opérations : le seul bloc, « Voir ce qui a été dépensé » ouvre le Bilan sur ce groupe', async () => {
    await ouvrir(base());
    expect(t(document.querySelector('[data-sans-budget]'))).toContain('Pas de budget pour l\'instant');
    expect(texte()).toContain('Vos opérations se classent et s\'analysent sans budget. Si vous en construisez un, le Plan dira, période par période, ce qu\'il faut mettre de côté et virer.');
    for (const x of DU_PLAN) expect(texte()).not.toContain(x);
    expect(tous('main h2').map(t)).toEqual(['Pas de budget pour l\'instant']);
    expect(boutons('main [data-sans-budget]')).toEqual(['Voir ce qui a été dépensé', 'Construire mon budget']);
    expect(primaires()).toEqual(['Voir ce qui a été dépensé']);
    await cliquer('Voir ce qui a été dépensé');
    expect(app.view).toBe('review');
    expect(lectureAffichee()).toBe('Ce qui a été dépensé');
    expect(document.querySelector('main [data-synthese]')).not.toBeNull();
    // Le retour ramène au Plan ; le geste n'a rien fait retenir : le Bilan rouvert s'ouvre sur le Rapport général (#895).
    app.back();
    await rendu();
    expect(app.view).toBe('plan');
    await allerA('Bilan');
    expect(app.view).toBe('report');
    expect(t(document.querySelector('main [data-bilan-affiche] span'))).toBe('Rapport général');
  });

  it('[niveau 3] avec une opération saisie : le même bloc ; sans opération, un livret seul : construire, puis importer', async () => {
    const saisie = base({ operations: false });
    saisie.operations.push({ id: 's', accountId: PRINCIPAL, origin: 'manual', date: JOUR, label: 'Marché', normalizedLabel: 'MARCHE', amount: -euros(5), state: 'locked' });
    await ouvrir(saisie);
    expect(primaires()).toEqual(['Voir ce qui a été dépensé']);
    const livret = base({ operations: false });
    livret.accounts.push({ id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: JOUR } as never);
    await ouvrir(livret);
    expect(t(document.querySelector('[data-sans-budget] p'))).toBe('Si vous en construisez un, le Plan dira, période par période, ce qu\'il faut mettre de côté et virer.');
    expect(boutons('main [data-sans-budget]')).toEqual(['Construire mon budget', 'Importer un relevé']);
    expect(primaires()).toEqual(['Construire mon budget']);
    for (const x of DU_PLAN) expect(texte()).not.toContain(x);
    await cliquerExactement('Importer un relevé');
    expect(app.view).toBe('import');
  });

  it('[niveau 2] une tirelire, ou un flux prévu : l’écran d’aujourd’hui, sans recharger ; retirés, le bloc revient', async () => {
    await ouvrir(base());
    for (const [cle, ligne] of [['tirelires', TIRELIRE], ['plannedFlows', FLUX]] as const) {
      app.upsert(cle, ligne as never);
      await rendu();
      expect(document.querySelector('[data-sans-budget]')).toBeNull();
      for (const x of ['Revenus prévus', 'Dotations', 'Période du', 'Aucun virement : toutes les tirelires sont sur le compte principal.']) expect(texte()).toContain(x);
      app.remove(cle, ligne.id);
      await rendu();
      expect(document.querySelector('[data-sans-budget]')).not.toBeNull();
      expect(texte()).not.toContain('Dotations');
    }
  });
});

describe('#39 [niveau 3] point 5 : aucun choix de tirelire sans tirelire', () => {
  it('[niveau 3] le panneau d’une opération, les actions groupées, la Saisie, la catégorie ; une tirelire vivante les rend, même close', async () => {
    await ouvrir(base());
    const lire = async () => {
      const vus: Record<string, number> = {};
      await allerA('Opérations');
      await presser(tous('main [data-operation="achat"] button.label')[0]!);
      vus['panneau'] = choixDeTirelire().length;
      await presser(tous('main [data-operation="achat"] button.label')[0]!);
      expect(await cliquer('Actions sur')).toBe(true);
      vus['groupe'] = choixDeTirelire().length;
      await ecran('Saisie manuelle');
      const intro = texte().includes('Une catégorie et une tirelire par opération ; pour la diviser');
      expect(texte().includes('Une catégorie par opération ; pour la diviser')).toBe(!intro);
      await cliquerExactement('Saisir une opération');
      vus['saisie'] = choixDeTirelire().length;
      vus['intro'] = Number(intro);
      await ecran('Catégories');
      await cliquer('Ajouter une catégorie de dépense');
      expect(libelles().some((l) => l.startsWith('Catégorie parente'))).toBe(true);
      vus['categorie'] = choixDeTirelire().length;
      return vus;
    };
    expect(await lire()).toEqual({ panneau: 0, groupe: 0, saisie: 0, intro: 0, categorie: 0 });
    app.upsert('tirelires', { ...TIRELIRE, closingDate: addDays(JOUR, -5) } as never);
    await rendu();
    expect(await lire()).toEqual({ panneau: 1, groupe: 1, saisie: 1, intro: 1, categorie: 1 });
  });

  it('[niveau 3] « En faire un flux prévu », dans le panneau d’une opération : ses parts se choisissent par catégorie seule', async () => {
    await ouvrir(base());
    await allerA('Opérations');
    await presser(tous('main [data-operation="achat"] button.label')[0]!);
    expect(await cliquer('En faire un flux prévu')).toBe(true);
    expect(await cliquer('Ajouter une part')).toBe(true);
    const part = document.querySelector('main fieldset.part-saisie');
    expect(part).not.toBeNull();
    expect(tous('label.f', part!).map(t).filter((x) => x.startsWith('Tirelire'))).toEqual([]);
    expect(tous('label.f', part!).map(t).some((x) => x.startsWith('Catégorie'))).toBe(true);
  });

  it('[niveau 2] classer, automatiser, diviser et saisir sans tirelire écrivent ce qu’écrit le choix laissé vide', async () => {
    const formes: unknown[] = [];
    for (const avecTirelire of [false, true]) {
      const l = base();
      if (avecTirelire) l.tirelires.push(TIRELIRE as never);
      await ouvrir(l);
      await allerA('Opérations');
      await presser(tous('main [data-operation="achat"] button.label')[0]!);
      await saisir(tous<HTMLLabelElement>('main label.f').find((x) => t(x).startsWith('Catégorie'))!.querySelector('select')!, 'courses');
      // L'automatisme se garde par la proposition (#991), qui referme le panneau : l'opération se rouvre pour la diviser.
      expect(await cliquerExactement('Classer de même les prochaines opérations semblables')).toBe(true);
      await toutesLesOperations();
      await presser(tous('main [data-operation="achat"] button.label')[0]!);
      // Diviser : la première ligne à 50 %, une seconde pour le reste.
      const parts = () => tous<HTMLLabelElement>('main form.edit label.f').filter((x) => t(x).startsWith('Part')).map((x) => x.querySelector('select')!);
      await saisir(parts()[0]!, 'percent');
      await saisir(tous<HTMLLabelElement>('main form.edit label.f').find((x) => t(x) === '%')!.querySelector('input')!, '50');
      expect(await cliquer('Ajouter une ligne')).toBe(true);
      await saisir(tous<HTMLLabelElement>('main form.edit label.f').filter((x) => t(x).startsWith('Catégorie'))[1]!.querySelector('select')!, 'courses');
      expect(await cliquerExactement('Enregistrer')).toBe(true);
      // Saisir une dépense à la main.
      await ecran('Saisie manuelle');
      await cliquerExactement('Saisir une opération');
      await saisirQuiCommence('Libellé', 'Marché');
      await saisirQuiCommence('Montant', '5');
      await saisir(tous<HTMLLabelElement>('main label.f').find((x) => t(x).startsWith('Catégorie'))!.querySelector('select')!, 'courses');
      expect(await cliquerExactement('Enregistrer')).toBe(true);
      const p = projet();
      const noms = new Map(alive(p.operations).map((o) => [o.id, o.label]));
      formes.push({
        lignes: liveSubOperations(p.subOperations).map(({ id: _i, operationId, ...s }) => ({ ...s, sur: noms.get(operationId) })),
        operations: alive(p.operations).map(({ id: _i, ...o }) => o),
        automatismes: alive(p.automations).map(({ id: _i, ...a }) => a),
      });
    }
    const [sans, avec] = formes as Array<{ lignes: Array<{ sur: string }>; operations: unknown[]; automatismes: unknown[] }>;
    expect(sans!.lignes.map((x) => x.sur).sort()).toEqual(['CARTE EPICERIE', 'CARTE EPICERIE', 'Marché']);
    expect([sans!.operations.length, sans!.automatismes.length]).toEqual([3, 1]);
    expect(sans).toEqual(avec);
  });
});

describe('#39 [niveau 3] points 6 et 7 : ce qui parlait de ce qui n’existe pas', () => {
  it('[niveau 3] « Non affecté » ne se dit ni au Bilan ni dans Comptes sans tirelire ; le solde reste', async () => {
    await ouvrir(base());
    const lire = async () => {
      await allerAuBilan('Où j’en suis');
      const bilan = texte();
      await ecran('Comptes');
      expect(texte()).toContain('Solde reconstruit au');
      expect(bilan).toContain('902,60 €');
      return [bilan.includes('Non affecté sur le compte principal'), texte().includes('Non affecté (solde')];
    };
    expect(await lire()).toEqual([false, false]);
    app.upsert('tirelires', TIRELIRE as never);
    await rendu();
    expect(await lire()).toEqual([true, true]);
  });

  it('[niveau 3] le bandeau des opérations anciennes ne parle d’opérations prévues qu’avec un flux prévu', async () => {
    await ouvrir(base({ ilYA: 50 }));
    await presser(tous('main .signal-titre').find((x) => t(x).includes(`Dernière opération le ${shortDate(addDays(JOUR, -50))}`))!);
    expect(texte()).toContain('Il y a 50 jours. Les soldes s\'arrêtent à cette opération : mettez vos opérations à jour, en important un relevé ou en les saisissant, ou lisez à cette date.');
    app.upsert('plannedFlows', FLUX as never);
    await rendu();
    expect(texte()).toContain('Les soldes s\'arrêtent à cette opération, et les opérations prévues depuis restent attendues : mettez vos opérations à jour');
  });
});

/** Donne ce relevé au champ de l'écran Import, comme le ferait le choix d'un fichier. */
async function importer(contenu: string, nombre: number) {
  await allerA('Import');
  const champ = document.querySelector<HTMLInputElement>('main input[type="file"]')!;
  const fichier = new File([], 'releve.csv');
  Object.defineProperty(fichier, 'arrayBuffer', { value: async () => new TextEncoder().encode(contenu).buffer });
  Object.defineProperty(champ, 'files', { configurable: true, value: [fichier] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'le profil');
  await saisir(tous('main label').find((l) => t(l).startsWith('Compte cible'))!.querySelector('select')!, PRINCIPAL);
  expect(await cliquer('Vérifier les doublons')).toBe(true);
  expect(await cliquer(`Importer ${nombre} opérations`)).toBe(true);
  expect(texte()).toContain('Import terminé');
}

describe('#39 [niveau 3] point 7 : « Import terminé »', () => {
  it('[niveau 3] ses lignes de tirelires et de flux ne se montrent qu’avec une tirelire, ou un flux prévu, vivants', async () => {
    const lignes = () => tous('main .card.accent .row .label').map(t).filter((x) => /tirelires|[Ff]lux/.test(x));
    await ouvrir(base({ operations: false }));
    await importer('Date;Libellé;Montant\n05/03/2026;ZZ UN;-10,00\n', 1);
    expect(lignes()).toEqual([]);
    expect(tous('main .card.accent .row .label').map(t)).toContain('Classées par un automatisme');
    app.upsert('tirelires', TIRELIRE as never);
    await rendu();
    expect(lignes()).toEqual(['Virements vers des tirelires reconnus']);
    app.remove('tirelires', 'ti');
    app.upsert('plannedFlows', FLUX as never);
    await rendu();
    expect(lignes()).toEqual(['Flux prévus rapprochés automatiquement', 'Rapprochements de flux à confirmer']);
  });
});
