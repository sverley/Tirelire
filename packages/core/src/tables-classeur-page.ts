/** Dans la page, la bibliothèque lit les classeurs sans les tables de `tables-classeur.ts` (#911). */
export async function chargerTables(_XLSX: { set_cptable(tables: unknown): void }): Promise<void> {}
