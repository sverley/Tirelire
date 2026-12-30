// @vitest-environment jsdom
/** Tests du codeur de #1043, sur l'application montée sans navigateur : les barres du rapport, d'« Où j'en suis » et de l'accueil. */
import { beforeEach, describe, expect, it } from 'vitest';
import { bilanPeriods, emptyLedger, exampleLedger, formatCents, JOUR_DE_L_EXEMPLE, readHome, readUpcomingDueDates, shortDate, type Ledger } from '@tirelire/core';
import { enDessin } from '../../../packages/core/test/tirelires-en-dessin-1043-donnees';
import { allerA, allerAuBilan, app, ouvrirLaListeDesBilans, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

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
  describe(`[niveau 4] #1043 · ${nom}`, () => {
    it('1 à 6 — le rapport et « Où j’en suis » montrent les mêmes échéances, en chiffres et en barre, à toute période', async () => {
      await poser(faire());
      const lues = readUpcomingDueDates(app.ledger, JOUR);
      const verifier = (carte: Element) => {
        const lignes = tous('[data-echeance]', carte);
        expect(lignes.map((e) => e.dataset['echeance'])).toEqual(lues.map((d) => d.needId));
        for (const [i, d] of lues.entries()) {
          const dit = t(lignes[i]);
          for (const x of [d.name, `le ${net(shortDate(d.dueDate))}`, `retenu : ${euros(d.held)}`, euros(d.amount)]) expect(dit).toContain(x);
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
      expect(titres.indexOf('Prochaines échéances')).toBe(titres.indexOf('Objectifs') - 1);
      const avant = t(section());
      await presser(tous<HTMLButtonElement>('main .actions button').find((b) => t(b).startsWith(bilanPeriods(app.ledger, JOUR)[2]!.label))!);
      expect(t(section())).toBe(avant);
    });

    it('7 à 10 — l’accueil : une barre par tirelire au plus, son texte, et le reste de la ligne', async () => {
      await poser(faire());
      const avant = structuredClone(projet());
      await accueil();
      const lues = readHome(app.ledger, JOUR).tirelires;
      expect(tous('[data-tirelire]').map((e) => e.dataset['tirelire'])).toEqual(lues.map((x) => x.id));
      for (const x of lues) {
        const ligne = document.querySelector(`[data-tirelire="${x.id}"]`)!;
        expect(t(ligne.children[0])).toBe(net(x.name));
        expect(t(ligne.children[1])).toBe(euros(x.balance));
        if (x.shortfall) expect(t(ligne)).toContain(`Manque : ${euros(x.shortfall.amount)} le ${net(shortDate(x.shortfall.date))}`);
        const g = x.gauge;
        if (!g) {
          expect(ligne.querySelector('[data-reuni]')).toBeNull();
          continue;
        }
        verifierLaBarre(ligne, g);
        expect(t(ligne.querySelector('[data-reuni] p'))).toBe(
          `${g.name !== x.name ? `${g.name} : ` : ''}${euros(g.held)} sur ${euros(g.amount)}${g.dueDate ? ` · ${net(shortDate(g.dueDate))}` : ''}${g.shortfall > 0 && !g.alreadySaid ? ` · il manquera ${euros(g.shortfall)}` : ''}${g.others ? ` · et ${g.others === 1 ? '1 autre' : `${g.others} autres`}` : ''}`,
        );
      }
      expect(tous('[data-accueil="comptes"] [data-graphique]')).toEqual([]);
      expect(projet()).toEqual(avant);
    });
  });
}

it('[niveau 4] #1043 · 8 — le manque que la ligne dit déjà ne se répète pas ; la barre le marque', async () => {
  await poser(enDessin());
  await accueil();
  const ligne = document.querySelector('[data-tirelire="toiture"]')!;
  expect(t(ligne)).toContain('Manque : ');
  expect(t(ligne)).not.toContain('il manquera');
  expect(ligne.querySelector('.creux')).not.toBeNull();
});

it('[niveau 4] #1043 · 16 — sans tirelire, ni barre, ni section', async () => {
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
