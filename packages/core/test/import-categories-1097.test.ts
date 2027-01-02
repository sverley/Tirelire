// Tests du codeur de #1097, tour 2 : une ligne ne se reconnaît jamais dans la sous-catégorie d'une autre catégorie. Fichiers inventés (D84).
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { alive, ecrireImport, ecritureImport, LedgerStore, lireReleve, liveSubOperations, preparerReleve, profilDuReleve, readProposedCategory, relireReleve } from '../src/index.js';

const sqlJs = await initSqlJs();

/** Importe ces lignes « libellé;montant;catégorie;sous-catégorie » sur une instance vierge. */
async function importer(lignes: string[], classer: boolean) {
  const s = await LedgerStore.create({ sqlJs, siteId: 'a' });
  const contenu = ['Date;Libellé;Montant;Catégorie;Sous-Catégorie', ...lignes.map((l) => `01/09/2026;${l}`), ''].join('\n');
  const r = await lireReleve(new TextEncoder().encode(contenu), 'r.csv');
  if (r.format === 'ofx') throw new Error('un texte délimité est attendu');
  const lu = relireReleve(s.load(), r.rows, profilDuReleve(s.load(), r.rows, 'r.csv', 'profil').profile, {}, r.valeurs, r.lignes);
  const profile = { ...lu.profile, accountId: alive(s.load().accounts)[0]!.id };
  const p = preparerReleve(s.load(), { parsed: lu.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  const bilan = ecrireImport(s, ecritureImport(s.load(), { prep: p.prep, decisions: p.decisions, profile, comptes: {}, remember: {}, classer }));
  const l = s.load();
  const chemin = (id: string | undefined): string => {
    const c = l.categories.find((x) => x.id === id);
    return c ? (c.parentId ? `${chemin(c.parentId)} › ${c.name}` : c.name) : '';
  };
  const de = (label: string) => {
    const o = alive(l.operations).find((x) => x.label === label)!;
    return chemin(classer ? liveSubOperations(l.subOperations).find((x) => x.operationId === o.id)?.categoryId : readProposedCategory(l, o.id)?.categoryId);
  };
  return { bilan, categories: alive(l.categories).map((c) => `${chemin(c.id)} (${c.nature})`).sort(), de };
}

describe('#1097 · une catégorie et une sous-catégorie de même nom, de deux natures', () => {
  const LIGNES = ['REMB;50,00;Divers;', 'ACHAT;-10,00;Divers;', 'JEU;-5,00;Loisirs;Divers', 'GAIN;2,00;Loisirs;Divers'];
  for (const [ordre, lignes] of [['dans cet ordre', LIGNES], ['à rebours', [...LIGNES].reverse()]] as const)
    for (const classer of [false, true])
      it(`[niveau 4] 1, 3, 7 : ${ordre}, ${classer ? 'classées' : 'proposées'}, chacune va à la catégorie que le fichier nomme, quel que soit le sens du montant`, async () => {
        const r = await importer(lignes, classer);
        expect(r.categories).toEqual(['Divers (income)', 'Loisirs (expense)', 'Loisirs › Divers (Loisirs) (expense)']);
        expect(['REMB', 'ACHAT', 'JEU', 'GAIN'].map(r.de)).toEqual(['Divers', 'Divers', 'Loisirs › Divers (Loisirs)', 'Loisirs › Divers (Loisirs)']);
        if (classer) expect(r.bilan.classement!.unknownNames).toEqual([]);
      });
});
