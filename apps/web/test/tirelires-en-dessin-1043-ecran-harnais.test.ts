// @vitest-environment jsdom
/**
 * Harnais d'audit de #1043 (2/3), sur l'application montée sans navigateur : la barre, les lignes du rapport et d'« Où j'en suis »,
 * chaque cas du fichier inventé en toutes lettres, et sans tirelire. Les valeurs face aux commandes : `tirelires-en-dessin-1043-harnais.test.ts`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { bilanPeriods, emptyLedger, exampleLedger, formatCents, JOUR_DE_L_EXEMPLE, readUpcomingDueDates, shortDate, type Ledger } from '@tirelire/core';
import { enDessin } from '../../../packages/core/test/tirelires-en-dessin-1043-donnees';
import { allerA, allerAuBilan, app, ouvrirLaListeDesBilans, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;
const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const JOUR = JOUR_DE_L_EXEMPLE;
const largeur = (e?: Element | null) => (e ? parseFloat((e as HTMLElement).style.width) : 0);

async function poser(l: Ledger) {
  await app.replaceWith(l);
  app.asOf = JOUR;
  await rendu();
}
const accueil = async () => presser(document.querySelector<HTMLButtonElement>('.topbar .accueil-entree')!);
const nomDe = (g: { name: string; held: number; amount: number; dueDate?: string; shortfall: number }) =>
  `${g.name} : ${euros(g.held)} retenus sur ${euros(g.amount)}${g.dueDate ? `, le ${net(shortDate(g.dueDate))}` : ''}${g.shortfall > 0 ? `, il manquera ${euros(g.shortfall)}` : ''}`;

/** La barre dit `held` sur `amount`, et marque ce que le plein laisse au manque. */
function verifierLaBarre(dans: ParentNode, g: { name: string; held: number; amount: number; dueDate?: string; shortfall: number }) {
  const [barre, ...autres] = tous('[data-graphique]', dans);
  expect(autres).toEqual([]);
  if (g.amount <= 0) return expect(barre).toBeUndefined();
  expect(net(barre!.getAttribute('aria-label')!)).toBe(nomDe(g));
  const plein = Math.min(100, (Math.max(0, g.held) / g.amount) * 100);
  expect(largeur(barre!.querySelector('.plein'))).toBeCloseTo(plein, 3);
  expect(largeur(barre!.querySelector('.creux'))).toBeCloseTo(g.shortfall > 0 ? Math.min((g.shortfall / g.amount) * 100, 100 - plein) : 0, 3);
  expect(barre!.querySelector('.hachure')).toBeNull();
  expect(barre!.closest('button, a')).toBeNull();
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

for (const [nom, faire] of [['l’exemple', exampleLedger], ['le fichier inventé', enDessin]] as const) {
  describe(`[niveau 2] #1043 · ${nom}`, () => {
    it('1 à 6 — le rapport et « Où j’en suis » montrent les mêmes échéances, en chiffres et en barre, à toute période', async () => {
      await poser(faire());
      const lues = readUpcomingDueDates(app.ledger, JOUR);
      const verifier = (carte: Element) => {
        const lignes = tous('[data-echeance]', carte);
        expect(lignes.map((e) => e.dataset['echeance'])).toEqual(lues.map((d) => d.needId));
        for (const [i, d] of lues.entries()) {
          const dit = t(lignes[i]);
          for (const x of [d.name, `le ${net(shortDate(d.dueDate))}`, `retenu : ${euros(d.held)}`, euros(d.amount)]) expect(dit).toContain(x);
          if (d.tirelireName !== d.name) expect(dit).toContain(`le ${net(shortDate(d.dueDate))} · ${net(d.tirelireName)}`);
          else expect(dit.split(net(d.name)).length).toBe(2);
          if (d.shortfall > 0) expect(dit).toContain(`il manquera ${euros(d.shortfall)}`);
          else expect(dit).not.toContain('il manquera');
          verifierLaBarre(lignes[i]!, d);
        }
        const marque = !!carte.querySelector('.creux');
        expect(t(carte).split('La partie pleine est retenue').length - 1).toBe(marque ? 1 : 0);
        expect(tous('button', carte)).toEqual([]);
      };
      await allerA('Bilan');
      await ouvrirLaListeDesBilans();
      await presser(tous('[data-patron="general"]')[0]!);
      const auRapport = document.querySelector('[data-echeance]')!.closest('.card')!;
      verifier(auRapport);
      const chiffre = t(auRapport.querySelector('[data-chiffre]'));

      await allerAuBilan('Où j’en suis');
      const section = () => document.querySelector('[data-echeances]')!;
      verifier(section());
      expect(t(section().firstElementChild)).toBe(chiffre);
      expect(!!section().querySelector('details[data-repli]')).toBe(lues.length > 5);
      expect(t(section())).toContain(`Au ${net(shortDate(JOUR))}, quelle que soit la période choisie.`);
      const titres = tous('main h2').map((h) => t(h));
      expect(titres.indexOf('Prochaines échéances')).toBe(titres.indexOf('Objectifs d’épargne') - 1);
      const avant = t(section());
      await presser(tous<HTMLButtonElement>('main .actions button').find((b) => t(b).startsWith(bilanPeriods(app.ledger, JOUR)[2]!.label))!);
      expect(t(section())).toBe(avant);
    });
  });
}

it('[niveau 2] #1043 · 1, 4, 7, 8 et 15 — chaque cas du fichier inventé, en toutes lettres, sur l’accueil', async () => {
  await poser(enDessin());
  await accueil();
  const lue = (id: string) => {
    const ligne = document.querySelector(`[data-tirelire="${id}"]`)!;
    const [barre] = tous('[data-graphique]', ligne);
    return [t(ligne.querySelector('[data-reuni] p')), Math.round(largeur(barre?.querySelector('.plein'))), Math.round(largeur(barre?.querySelector('.creux')))];
  };
  const LIGNES: Record<string, [string, number, number]> = {
    // En manque : 400 €, et 100 € par période depuis août ; trois périodes encore avant décembre.
    impots: ['600,00 € sur 1 200,00 € · 15 déc. 2026 · il manquera 300,00 €', 50, 25],
    // Sans manque. La tirelire tient 700 € ; le besoin n'en retient que son montant.
    assurance: ['600,00 € sur 600,00 € · 5 mars 2027', 100, 0],
    // Révisée (D51) : le retenu de la version en vigueur, le montant de la suivante, dépassé.
    noel: ['800,00 € sur 500,00 € · 20 déc. 2026', 100, 0],
    // Deux échéances et un objectif : celle en manque passe devant une date plus proche.
    voyages: ['Printemps : 5 216,66 € sur 24 000,00 € · 1 mars 2027 · il manquera 6 133,32 € · et 2 autres', 22, 26],
    maison: ['Entretien de la chaudière, ramonage et ravalement de la façade : 21 810,70 € sur 123 456,78 € · 20 mai 2027 · il manquera 19 341,58 € · et 1 autre', 18, 16],
    // La ligne dit déjà « Manque : … le … » : la barre le marque, le texte ne le répète pas.
    toiture: ['466,70 € sur 1 000,00 € · 20 sept. 2026', 47, 53],
    // Un objectif ; une dépense unique, échéance et objectif à la fois, comptée une fois.
    velo: ['390,00 € sur 800,00 €', 49, 0],
    mariage: ['750,00 € sur 3 000,00 € · 1 sept. 2027', 25, 0],
    // Un besoin récurrent seul ; un objectif sans montant.
    courses: ['', 0, 0],
    reves: ['', 0, 0],
  };
  expect(Object.fromEntries(Object.keys(LIGNES).map((id) => [id, lue(id)]))).toEqual(LIGNES);
  expect(tous('[data-tirelire]').map((e) => e.dataset['tirelire']).sort()).toEqual(Object.keys(LIGNES).sort());
  expect(t(document.querySelector('[data-tirelire="toiture"]'))).toContain('Manque : −533,30 € le 20 sept. 2026');
  expect(tous('[data-tirelire="courses"] [data-graphique], [data-tirelire="reves"] [data-graphique], [data-accueil="comptes"] [data-graphique]')).toEqual([]);
});

it('[niveau 1] U5 · #1043 · 16 — sans tirelire, ni barre, ni section', async () => {
  const l = emptyLedger();
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 100_000, openingDate: '2026-08-01' });
  l.operations.push({ id: 'o', accountId: 'acc-principal', origin: 'manual', date: '2026-09-01', amount: -1_000, label: 'Pain', normalizedLabel: 'PAIN', state: 'untreated' });
  await poser(l);
  await accueil();
  expect(document.querySelector('.accueil')).not.toBeNull();
  expect(tous('.accueil [data-graphique], .accueil [data-reuni]')).toEqual([]);
  await allerAuBilan('Où j’en suis');
  expect(document.querySelector('[data-echeances]')).toBeNull();
  expect(tous('main h2').map((h) => t(h))).not.toContain('Prochaines échéances');
});
