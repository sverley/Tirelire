// @vitest-environment jsdom
/**
 * Harnais d'audit de #1045 (1/4) — au registre sous I12 : ce que « Dépenses de la période en cours » montre, en mots et en
 * dessin, est ce que rend la commande `situation`, et le lire n'écrit rien. Le reste : `…-ecran-harnais.test.ts`, le cœur
 * et le téléphone dans le navigateur.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bilanPeriods, exampleLedger, formatCents, JOUR_DE_L_EXEMPLE, shortDate, type CurrentSpending, type Ledger } from '@tirelire/core';
import { enCours1045 } from '../../../packages/core/test/depenses-periode-1045-donnees';
import { allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const le = (d: string) => net(shortDate(d as never));
const pourCent = (s: string | undefined) => Math.round(parseFloat(s ?? '0') * 100);

/** La commande lancée à part, telle qu'on la lance, sur la copie du projet ouvert, qu'elle laisse identique. */
function situation(periode: string): CurrentSpending | null {
  const dossier = mkdtempSync(join(tmpdir(), 'depenses-1045-'));
  try {
    const fichier = join(dossier, 'f.sqlite');
    writeFileSync(fichier, app.store.export());
    const avant = readFileSync(fichier);
    const coeur = resolve(process.cwd(), '../../packages/core');
    const args = ['--experimental-transform-types', '--no-warnings', '--import', join(coeur, 'bin/resolution-ts.mjs'), join(coeur, 'bin/tirelire.ts')];
    const sortie = execFileSync(process.execPath, [...args, 'situation', fichier, '--date', app.asOf, '--periode', periode], { encoding: 'utf8', maxBuffer: 1 << 26 });
    expect(readFileSync(fichier).equals(avant), 'la commande a écrit').toBe(true);
    return (JSON.parse(sortie) as { currentSpending: CurrentSpending | null }).currentSpending;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** Tout ce que la section de l'écran affirme est ce que la commande rend : phrases, noms des barres, tracés et chiffre. */
function confronter(c: CurrentSpending): void {
  const section = document.querySelector('[data-depenses-en-cours]')!;
  const lignes = tous('[data-depense]', section);
  expect(lignes.map((e) => e.dataset['depense'])).toEqual(c.rows.map((r) => r.tirelireId));
  c.rows.forEach((r, i) => {
    const e = lignes[i]!;
    const lu = r.reading;
    const fin = lu?.exceeded !== undefined ? `budget dépassé de ${euros(lu.exceeded)}` : lu?.remaining !== undefined ? `il reste ${euros(lu.remaining)} jusqu’au ${le(c.period.end)}` : '';
    const texte = !lu
      ? `${euros(r.perPeriod)} par période · ${r.knownUntil ? `dépenses connues jusqu’au ${le(r.knownUntil)} : rien ne se lit encore de cette période.` : 'aucune dépense connue.'}`
      : `${euros(lu.spent)} dépensés sur ${euros(r.perPeriod)}, connus jusqu’au ${le(r.knownUntil!)}${fin ? ` · ${fin}` : ''}${lu.oneOff ? `, hors ${euros(lu.oneOff)} de dépenses ponctuelles` : ''}`;
    const u = r.unattached;
    const aRattacher = !u ? [] : [`${u.count > 1 ? `${u.count} dépenses de cette période, pour ${euros(u.total)}, ne sont pas rattachées` : `1 dépense de cette période, pour ${euros(u.total)}, n’est pas rattachée`} à cette tirelire`];
    expect(t(e.querySelector('strong')), r.tirelireId).toBe(net(r.name));
    expect(tous('.sub', e).map((x) => t(x)), r.tirelireId).toEqual([texte, ...aRattacher]);
    const barres = tous('[data-graphique]', e).map((b) => [
      net(b.getAttribute('aria-label')!),
      pourCent(b.querySelector<HTMLElement>('.plein')?.style.width),
      pourCent(b.querySelector<HTMLElement>('.repere')?.style.left),
    ]);
    const bout = Math.max(1, c.scale);
    expect(barres, r.tirelireId).toEqual(
      !lu
        ? []
        : [[
            `${net(r.name)} : ${euros(lu.spent)} dépensés sur ${euros(r.perPeriod)} par période, connus jusqu’au ${le(r.knownUntil!)}${fin ? `, ${fin}` : ''}`,
            pourCent(`${lu.spent > 0 ? (lu.spent / bout) * 100 : 0}`),
            pourCent(`${(r.perPeriod / bout) * 100}`),
          ]],
    );
  });
  const f = c.figure;
  if (f.count > 1) {
    expect(t(section.querySelector('[data-chiffre]'))).toBe(
      `${f.count} tirelires${f.spent === null ? '' : ` · ${euros(f.spent)} dépensés sur ${euros(f.budget!)}`}${f.withoutAmount ? `, dont ${f.withoutAmount} sans montant` : ''}`,
    );
  }
  expect(!!section.querySelector('details[data-repli]')).toBe(f.long);
  const x = c.toClassify;
  expect(tous('[data-a-classer]', section).map((e) => t(e))).toEqual(
    !x ? [] : [`${x.count > 1 ? `${x.count} dépenses de cette période, pour ${euros(x.total)}, restent` : `1 dépense de cette période, pour ${euros(x.total)}, reste`} à classer : ce qui reste d’un budget ne se dit pas avant.`],
  );
}

async function poser(l: Ledger, jour: string) {
  localStorage.clear();
  await ouvrirLApplication();
  await app.replaceWith(l);
  app.asOf = jour as never;
  await rendu();
  await allerAuBilan('Où j’en suis');
}

describe('[niveau 1] I12 · #1045 · les dépenses de la période en cours sont celles de la commande situation', () => {
  it.each([
    ['l’exemple', exampleLedger, JOUR_DE_L_EXEMPLE],
    ['le fichier inventé', () => enCours1045(), '2026-09-20'],
    ['sa variante à classer', () => enCours1045({ aClasser: true }), '2026-09-20'],
  ] as const)('%s : les mêmes lignes, phrases, barres et chiffre, à chaque période, sans rien écrire (I10)', async (_, faire, jour) => {
    await poser(faire(), jour);
    const avant = JSON.stringify(projet());
    for (const p of bilanPeriods(app.ledger, jour as never)) {
      await presser(tous<HTMLButtonElement>('main .actions button').find((b) => t(b).startsWith(p.label))!);
      await rendu();
      const c = situation(p.start > jour ? p.start : jour)!;
      expect(c.rows.length).toBeGreaterThan(1);
      confronter(c);
    }
    expect(JSON.stringify(projet())).toBe(avant);
  }, 120_000);

  it('témoin rouge · une commande dont une ligne a un centime dépensé de plus que l’écran', async () => {
    await poser(enCours1045(), '2026-09-20');
    const c = situation('2026-09-20')!;
    confronter(c);
    c.rows.find((r) => r.tirelireId === 'courses')!.reading!.spent += 1;
    expect(() => confronter(c)).toThrow('courses');
  }, 120_000);
});
