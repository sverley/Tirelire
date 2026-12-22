// @vitest-environment jsdom
/** Tests du codeur de #655 · 1 : à l'écran Flux prévus, les deux dates d'un formulaire d'ajout partent vides. */
import { describe, expect, it } from 'vitest';
import { SectionRevenusCharges } from '../src/lib/sectionRevenusCharges.svelte';
import { emptyLedger, MAIN_ACCOUNT_ID, type ISODate } from '@tirelire/core';

describe('[niveau 4] #655 · 1', () => {
  it('« Actif à partir du » et « Actif jusqu’au » vides, aux deux dates de lecture', () => {
    for (const asOf of ['2026-10-10', '2026-12-22'] as ISODate[]) {
      const section = new SectionRevenusCharges({
        ledger: emptyLedger(),
        asOf,
        newId: () => 'x',
        mainAccountId: () => MAIN_ACCOUNT_ID,
        upsert: () => {},
        remove: () => {},
      });
      for (const genre of ['income', 'fixedCharge'] as const) {
        const v = section.valeursAvancees(genre);
        expect([v.activeFrom, v.activeTo], `${genre} ${asOf}`).toEqual(['', '']);
      }
    }
  });
});
