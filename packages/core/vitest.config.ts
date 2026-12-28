import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Des tests du cœur dérivent des clés et font échanger plusieurs appareils : la nuit et les crochets les jouent sur une
    // machine chargée, où certains passent les 5 s que vitest donne par défaut (#971). Trente secondes laissent à une machine
    // quatre fois plus lente de quoi finir ; un test qui se fige se voit encore. La valeur se donne ici : avec `--no-isolate`,
    // que passent la nuit et les crochets, `vi.setConfig` ne prend que dans le premier fichier de chaque processus ; un test plus
    // long porte son propre délai, au dernier argument de `it`.
    testTimeout: 30_000,
    // Garde de #113 : un harnais joué en local ne sort pas de la machine.
    setupFiles: ['../gardes/sans-sortie-vitest.mjs'],
  },
});
