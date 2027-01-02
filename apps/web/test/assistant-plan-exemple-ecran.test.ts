// @vitest-environment jsdom
/**
 * Harnais d'audit de #418, composé parmi les tests du codeur :
 * ce que vérifiait le harnais navigateur d'audit de #324 (« L'assistant conduit au plan,
 * et son résumé dit ce que dira le plan »), que #418 retire, sans navigateur : l'application
 * montée sous jsdom (`ecran.ts`), sur un projet vierge, au 6 septembre 2026, jour de l'exemple et du critère de
 * #324 (« L'exemple, lu au 6 septembre »). Chaque titre dit le point du « Fait quand » de #324 qu'il vérifie, et le
 * numéro du test retiré dans la table de #418 (« plan 1 » à « plan 9 »).
 *
 * Ce qui se lit ici : ce que l'assistant montre (étapes Comptes et Revenus, résumé), ce que montrent ensuite le
 * Plan et Réglages, et le projet que la validation a enregistré, relu dans le dépôt. Le réglage que le brouillon
 * propose, sans écran : `assistant-reglages-ouverture.test.ts`. Le point 6 (I4) est tenu par le harnais du registre
 * `navigateur/assistant-simple.test.ts` ; le point 7, par la relecture de D44.
 *
 * Niveaux (D83) : ceux des tests retirés, que la table de #418 recopie. 1 pour plan 5, 7, 8 et 9 (principe 4 : le
 * résumé dit ce que dira le Plan), rouges sur quatre mutations du résumé : les échéances en manque tues ; le non
 * affecté négatif tu, qu'il ne dit plus depuis #474 ; « Couvert par les revenus » qui dit le demandé ; « Tout est finançable » jamais dit. 2 pour les
 * autres. Le parcours accepté tel quel se fait une fois, avant ses tests, pour que chacun se joue seul à son seuil.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { BALANCE_WARNING_CODES, computePlan, dueDateShortfalls, periodReadingDate, periodsAround, shortfallsForPeriod, type Ledger } from '@tirelire/core';
import { allerA, allerAuBilan, app, arriverAuxComptes, avancer, cliquer, ecran, fixerLeJour, lire, ouvrirLApplication, presser, projet, saisir, t, tous } from './ecran';
import { exempleSansReleve } from '../../../packages/core/test/exemple-sans-releve';

const JOUR = '2026-09-06';
fixerLeJour(JOUR);

/** Ce que le résumé de l'assistant dit : les montants, les annonces, les échéances en manque. */
const lireLeResume = () => ({
  titre: t(document.querySelector('main .card.accent, main .card.warn')),
  texte: t(document.querySelector('main')),
  montants: tous('main .card > .row')
    .filter((r) => !r.querySelector('.label strong'))
    .map((r): [string, string] => [t(r.querySelector('.label')), t(r.querySelector('.num'))]),
  annonces: tous('main .warnings .texte').map(t),
  manques: tous('main .card.warn .row')
    .filter((r) => t(r.querySelector('.label')).includes('échéance du'))
    .map((r): [string, string, string] => [t(r.querySelector('.label strong')), t(r.querySelector('.sub.neg')), t(r.querySelector(':scope > .num'))]),
});

/**
 * Ce que le Plan de la période en cours dit : les montants, les annonces, les échéances en manque. Depuis #473, les
 * annonces qui se lisent sur un solde et les échéances en manque sont dans « À ajuster » du Bilan : les premières y
 * portent leur période, les secondes y sont celles de la période en cours et des trois suivantes. On part du Plan,
 * à la période en cours, et l'on y revient.
 */
async function lireLePlan() {
  const montants = tous('main .stats .stat').map((s): [string, string] => [t(s.querySelector('.k')), t(s.querySelector('.v'))]);
  const enCours = t(tous('main .actions .btn.small.primary').find((b) => /^\S+ \d{4}$/.test(t(b))) ?? null);
  const annoncesDuPlan = tous('main .warnings .texte').map(t);
  await allerAuBilan('À ajuster');
  const suffixe = ` · ${enCours}`;
  const annoncesDuBilan = tous('main .warnings > div').map(t).filter((x) => x.endsWith(suffixe)).map((x) => x.slice(0, -suffixe.length));
  const manques = tous('main .card.warn .row')
    .filter((r) => t(r.querySelector('.label')).includes('échéance du'))
    .map((r): [string, string, string] => [t(r.querySelector('.label strong')), t(r.querySelector('.sub.neg')), t(r.querySelector(':scope > .num'))]);
  await allerA('Plan');
  return { montants, annonces: annoncesDuPlan, auBilan: annoncesDuBilan, manques };
}

/** Le coussin que montre l'écran Réglages (Plus → Réglages). */
async function coussinDeReglages(): Promise<string> {
  expect(await ecran('Réglages')).toBe(true);
  const champ = tous('main label.f').find((l) => t(l).startsWith('Minimum à garder'));
  return (champ?.querySelector('input') as HTMLInputElement | null)?.value ?? '';
}

/** L'exemple au début de sa période en cours, privé de ses opérations : les opérations, leurs sous-opérations, et la réponse de lissage qu'elles portent. */
function exempleSansOperations(): Ledger {
  const l = exempleSansReleve();
  l.operations = [];
  l.subOperations = [];
  l.shortfallAnswers = [];
  return l;
}

/**
 * Ce que dit le Plan de la période en cours et des douze suivantes, sans les identifiants (ceux de l'exemple ne sont
 * pas ceux d'un projet qui l'a reproduit) : de quoi comparer deux projets au centime.
 */
function lirePlans(l: Ledger) {
  return periodsAround(l, JOUR, 0, 12).map((p) => {
    const plan = computePlan(l, periodReadingDate(p, JOUR), JOUR);
    const manques = shortfallsForPeriod(dueDateShortfalls(l, JOUR), plan.period, JOUR);
    return {
      periode: [p.start, p.end],
      totaux: plan.totals,
      lignes: plan.lines.map((x) => ({ nom: x.name, genre: x.kind, demande: x.requested, couvert: x.funded, statut: x.status })),
      virements: plan.transfers.map((x) => ({
        compte: x.accountName,
        permanent: x.permanent,
        reguliers: x.standing,
        net: x.net,
        ordre: x.bankOrder ? { montant: x.bankOrder.amount, ecart: x.bankOrder.drift } : null,
      })),
      annonces: plan.warnings.map((w) => [w.code, w.message]),
      manques: manques.map((m) => ({ nom: m.name, date: m.dueDate, manque: m.amount, croisiere: m.cruise, propose: (m.proposal ?? []).map((q) => [q.date, q.amount]) })),
    };
  });
}

/** Passe d'étape en étape, par « Suivant », jusqu'à celle où l'on voit `ceQuOnVoit`. */
async function avancerJusqua(ceQuOnVoit: string): Promise<void> {
  for (let i = 0; i < 10 && !t(document.querySelector('main')).includes(ceQuOnVoit); i++) expect(await avancer(), 'plus de bouton primaire « Suivant »').toBe(true);
  expect(t(document.querySelector('main')), `l’assistant n’arrive pas à « ${ceQuOnVoit} »`).toContain(ceQuOnVoit);
}

/** Retire une tirelire de l'étape où l'on est, par son nom. */
async function retirerLaTirelire(nom: string): Promise<void> {
  const ligne = tous('main .ligne-tirelire').find((l) => (l.querySelector('input.nom') as HTMLInputElement | null)?.value === nom);
  const b = ligne?.querySelector('button[title="Retirer cette tirelire"]') as HTMLButtonElement | null | undefined;
  expect(b, `pas de tirelire « ${nom} » à retirer`).toBeTruthy();
  await presser(b!);
}

/** Saisit dans le `rang`-ième champ de ce sélecteur. */
async function saisirDans(selecteur: string, rang: number, valeur: string): Promise<void> {
  const champ = document.querySelectorAll<HTMLInputElement>(selecteur)[rang];
  expect(champ, `pas de champ « ${selecteur} » n°${rang}`).toBeTruthy();
  await saisir(champ!, valeur);
}

/** Un geste de l'utilisateur, fait à l'étape où l'on voit `ceQuOnVoit`. */
type Geste = [ceQuOnVoit: string, geste: () => Promise<void>];

/** Un projet vierge, l'assistant mené à son résumé en faisant les `gestes`, le résumé lu, le budget validé, puis le Plan de la période en cours. */
async function resumeEtPlan(gestes: Geste[]) {
  await ouvrirLApplication();
  await arriverAuxComptes();
  for (const [ceQuOnVoit, geste] of gestes) {
    await avancerJusqua(ceQuOnVoit);
    await geste();
  }
  await avancerJusqua('Valider mon budget');
  const resume = lireLeResume();
  expect(await cliquer('Valider mon budget')).toBe(true);
  await allerA('Plan');
  return { resume, plan: await lireLePlan(), projet: projet() };
}

/** Les centimes d'un montant écrit à la française : « −1 234,50 € » dit −123450. */
const centimes = (x: string) => Math.round(Number(x.replace(/[^\d,−-]/g, '').replace('−', '-').replace(',', '.')) * 100);

/**
 * Le résumé dit ce que dit le Plan de la période en cours, une fois le budget validé : les mêmes montants — ceux
 * que l'écran du Plan montre, et ceux que le cœur calcule pour le projet enregistré —, les mêmes annonces, les mêmes
 * échéances en manque ; et « Tout est finançable » seulement si le Plan n'annonce rien.
 */
function leResumeEstLePlan({ resume, plan, projet: l }: Awaited<ReturnType<typeof resumeEtPlan>>): void {
  for (const [libelle, valeur] of plan.montants) {
    // Le résumé dit aussi le nombre des besoins dotés : « Dotations (5) ».
    const dans = resume.montants.find(([x]) => x.replace(/^À mettre de côté \(\d+\)$/, 'À mettre de côté') === libelle);
    expect(dans, `le résumé ne dit pas « ${libelle} »`).toBeDefined();
    expect(dans![1], libelle).toBe(valeur);
  }
  // Les annonces du résumé sont celles de l'écran Plan ; celles qui se lisent sur un solde ne se disent qu'au Bilan (#474, point 6).
  expect(resume.annonces).toEqual(plan.annonces);
  // Le Bilan dit les échéances en manque de la période en cours et des trois suivantes (#473, point 3, i).
  for (const m of resume.manques) expect(plan.manques).toContainEqual(m);
  const [courante] = lirePlans(l);
  const dit = (debut: string | RegExp) => resume.montants.find(([x]) => (typeof debut === 'string' ? x === debut : debut.test(x)));
  expect(centimes(dit('Revenus prévus')![1]), 'revenus').toBe(courante!.totaux.incomes);
  expect(centimes(dit('Charges fixes')![1]), 'charges fixes').toBe(courante!.totaux.fixedCharges);
  expect(centimes(dit(/^À mettre de côté \(\d+\)$/)![1]), 'dotations').toBe(courante!.totaux.requested);
  expect(centimes(dit('Couvert par les revenus')![1]), 'couvert').toBe(courante!.totaux.funded);
  expect(centimes(dit(/^Reste disponible/)![1]), 'marge').toBe(courante!.totaux.margin);
  const coussin = /minimum ([^)]*)\)/.exec(dit(/^Reste disponible/)![0])?.[1];
  expect(coussin ? centimes(coussin) : 0, 'coussin').toBe(courante!.totaux.cushion);
  expect(dit(/^Hors tirelires/), 'le résumé montre encore un solde').toBeUndefined();
  const annoncees = courante!.annonces.filter(([code]) => !(BALANCE_WARNING_CODES as readonly string[]).includes(code!));
  // L'ordre de l'écran, la marge négative avant les besoins non couverts (#548), est celui du Plan, comparé plus haut.
  expect([...resume.annonces].sort()).toEqual(annoncees.map(([, message]) => message!.replace(/[\s  ]+/g, ' ').trim()).sort());
  expect(resume.manques.map(([nom, , montant]) => [nom, centimes(montant)])).toEqual(courante!.manques.map((m) => [m.nom, m.manque]));
  const rien = annoncees.length === 0 && courante!.manques.length === 0;
  expect(resume.texte.includes('Tout est finançable'), `« Tout est finançable » : ${resume.titre}`).toBe(rien);
}

describe('#418 · #324 — un projet vierge, accepté tel quel par les seuls boutons primaires, au 6 septembre 2026, sans navigateur', () => {
  const vus: { periode?: string; propositions?: string[]; coussin?: string; coussinReglages?: string; resume?: ReturnType<typeof lireLeResume>; plan?: Awaited<ReturnType<typeof lireLePlan>>; projet?: Ledger } = {};

  // Le parcours se fait une fois, avant les tests : chacun se joue seul à son seuil (D83), le niveau 1 sans le 2.
  beforeAll(async () => {
    await ouvrirLApplication();
    expect(app.asOf, 'l’application ne lit pas au jour de l’exemple').toBe(JOUR);
    await arriverAuxComptes();
    vus.coussin = (document.querySelector('.ligne-compte.principal input[aria-label="Minimum à garder"]') as HTMLInputElement | null)?.value ?? '';
    expect(await avancer()).toBe(true);
    expect(lire().h2).toMatch(/Qu.est-ce qui rentre/);
    const champ = tous('main label.f').find((l) => t(l).includes('La période commence le'));
    vus.periode = (champ?.querySelector('input') as HTMLInputElement | null)?.value ?? '';
    vus.propositions = tous('main .propositions .prop .n').map(t);

    for (let i = 0; i < 6; i++) expect(await avancer()).toBe(true);
    vus.resume = lireLeResume();
    expect(await cliquer('Valider mon budget')).toBe(true);
    vus.projet = projet();
    vus.coussinReglages = await coussinDeReglages();
  });

  it('[niveau 2] #324 point 1, D44 (table #418, plan 1) — la période commence le 28 dès l’arrivée sur l’étape Revenus, et seul « Suivre le mois calendaire » est proposé, de « Suivre le mois calendaire » et « Commencer au jour de ma paie »', () => {
    expect(vus.periode).toBe('28');
    expect(vus.propositions!.filter((p) => /mois calendaire|jour de ma paie/.test(p))).toEqual([expect.stringMatching(/^Suivre le mois calendaire/)]);
  });

  it('[niveau 2] #324 point 2, D41 (table #418, plan 2) — l’étape Comptes montre le coussin de l’exemple, 600,00, sur la ligne du compte principal, et Réglages le montre une fois validé', () => {
    expect(vus.coussin).toBe('600,00');
    expect(vus.coussinReglages).toBe('600,00');
  });

  it('[niveau 2] #324 point 5 (table #418, plan 3) — le plan du projet validé aux seuls boutons primaires est celui de l’exemple privé de ses opérations, sur treize périodes', () => {
    expect(lirePlans(vus.projet!)).toEqual(lirePlans(exempleSansOperations()));
  });

  it('[niveau 2] #324 point 5 (table #418, plan 4) — les chiffres que dit l’issue : la période du 28 août au 27 septembre, les totaux, l’ordre vers Livret A, la taxe foncière et son lissage, treize périodes', () => {
    const plans = lirePlans(vus.projet!);
    const [courante] = plans;
    expect(courante!.periode).toEqual(['2026-08-28', '2026-09-27']);
    expect(courante!.totaux).toMatchObject({ incomes: 420000, fixedCharges: 122000, requested: 230500, funded: 230500, margin: 67500, cushion: 60000 });
    expect(courante!.virements.find((v) => v.compte === 'Livret A')).toMatchObject({ permanent: 65500, ordre: { montant: 60000 } });
    expect(courante!.manques).toEqual([expect.objectContaining({ nom: 'Taxe foncière', date: '2026-10-15', manque: 10000, propose: [['2026-08-28', 5000], ['2026-09-28', 5000]] })]);
    expect(plans).toHaveLength(13);
  });

  it('[niveau 1] #324 point 3 (table #418, plan 5) — le résumé dit ce que dit le Plan de la période en cours une fois validé', async () => {
    await allerA('Plan');
    vus.plan = await lireLePlan();
    leResumeEstLePlan({ resume: vus.resume!, plan: vus.plan, projet: vus.projet! });
  });
});

describe('#418 · #324 — ce que l’assistant propose se corrige, sans navigateur', () => {
  it('[niveau 2] #324 points 1 et 2 (table #418, plan 6) — le coussin corrigé à 450,00 est celui que montre Réglages ; le plus gros revenu passé au 5, « Commencer au jour de ma paie … le 5 » et « Suivre le mois calendaire » sont proposés, et le début de période reste le 28 sans geste', async () => {
    let propositions: string[] = [];
    const lu = await resumeEtPlan([
      ['Numéro ou IBAN', () => saisirDans('input[aria-label="Minimum à garder"]', 0, '450,00')],
      [
        "Qu'est-ce qui rentre, et quand ?",
        async () => {
          const lignes = tous('main .ligne-flux').filter((l) => l.querySelector('input.jour'));
          const montant = (l: HTMLElement) => centimes((l.querySelector('input.mt') as HTMLInputElement).value);
          const plusGros = lignes.sort((a, b) => montant(b) - montant(a))[0];
          const jour = plusGros?.querySelector('input.jour') as HTMLInputElement | null | undefined;
          expect(jour, 'pas de jour de revenu à changer').toBeTruthy();
          await saisir(jour!, '5');
          propositions = tous('main .propositions .prop').map(t);
        },
      ],
    ]);
    expect(propositions.some((x) => x.startsWith('Commencer au jour de ma paie') && x.endsWith('le 5')), propositions.join(' | ')).toBe(true);
    expect(propositions.some((x) => x.startsWith('Suivre le mois calendaire')), propositions.join(' | ')).toBe(true);
    expect(lu.projet.settings.periodStartDay, 'rien ne change le début de période sans geste').toBe(28);
    expect(lu.projet.settings.principalCushion).toBe(45000);
    expect(await coussinDeReglages()).toBe('450,00');
  });
});

describe('#418 · #324 — le résumé dit ce que dira le Plan, sur des budgets qui ne se ressemblent pas, sans navigateur', () => {
  it('[niveau 1] #324 point 4 (table #418, plan 7) — accepté tel quel, avec 1 500,00 € sur le compte principal : le Bilan annonce le non affecté négatif et la seule « Taxe foncière » en manque, et le résumé ne dit que l’échéance (#474)', async () => {
    const lu = await resumeEtPlan([['Numéro ou IBAN', () => saisirDans('.ligne-compte.principal > input.mt', 0, '1500,00')]]);
    expect(lu.plan.auBilan.some((a) => a.includes('hors tirelires est négatif'))).toBe(true);
    expect(lu.resume.annonces.some((a) => a.includes('hors tirelires'))).toBe(false);
    expect(lu.plan.manques.map(([nom]) => nom)).toEqual(['Taxe foncière']);
    leResumeEstLePlan(lu);
  });

  it('[niveau 1] #324 point 4 (table #418, plan 8) — les quatre revenus à 100,00 € : chaque ligne non couverte et la marge négative sont dites, pas « Tout est finançable »', async () => {
    const lu = await resumeEtPlan([
      [
        "Qu'est-ce qui rentre, et quand ?",
        async () => {
          for (let i = 0; i < 4; i++) await saisirDans('main .ligne-flux > input.mt', i, '100,00');
        },
      ],
    ]);
    expect(lu.plan.annonces.some((a) => a.includes('n’est pas couverte') || a.includes("n'est pas couverte"))).toBe(true);
    expect(lu.resume.texte).not.toContain('Tout est finançable');
    leResumeEstLePlan(lu);
  });

  it('[niveau 1] #324 point 3 (table #418, plan 9) — « Taxe foncière » et « Vacances » retirées, ce que la banque vire à 350,00 € : le Plan n’annonce rien, n’a aucune échéance en manque, et le résumé dit « Tout est finançable »', async () => {
    const lu = await resumeEtPlan([
      [
        'Dépenses à échéance',
        async () => {
          await retirerLaTirelire('Taxe foncière');
          await retirerLaTirelire('Vacances');
        },
      ],
      // Sans la taxe foncière ni les vacances, le budget demande 350,00 € vers le Livret A : l'ordre permanent les vire.
      ['Valider mon budget', () => saisirDans('input[aria-label="Ce que la banque vire"]', 0, '350,00')],
    ]);
    expect(lu.plan.annonces).toEqual([]);
    expect(lu.plan.manques).toEqual([]);
    expect(lu.resume.texte).toContain('Tout est finançable');
    leResumeEstLePlan(lu);
  });
});
