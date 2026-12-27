/**
 * Les pages de codes à huit bits des classeurs d'avant Excel 97 (`.xls`), sous Node : la ligne de
 * commande. La page ne les embarque pas (`tables-classeur-page.ts`), la lecture d'une plateforme ne
 * changeant pas avec la bibliothèque (#911).
 */
export async function chargerTables(XLSX: { set_cptable(tables: unknown): void }): Promise<void> {
  XLSX.set_cptable(await import('@e965/xlsx/dist/cpexcel.full.mjs'));
}
