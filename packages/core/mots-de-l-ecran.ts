/**
 * La correspondance entre les termes du glossaire et les mots de l'écran (D111), lue dans `docs/glossaire.md`, sa
 * seule place (D78) : pour la consigne d'un LLM, à la construction (D105), et pour le test des mots écartés.
 * Ce module ne sert qu'à construire et à tester : aucun écran, aucune commande ne le charge.
 */

export interface MotDeLEcran {
  terme: string;
  mot: string;
  /** Ce que l'écran ne dit plus, sans les guillemets. */
  ecartes: string[];
}

const TITRE = '## Les mots de l\'écran';
/** Ce que la consigne commune porte à la place du tableau. */
const PLACE = '{{LES MOTS DE L\'ÉCRAN}}';
/** La consigne commune telle que Vite la demande : son texte, et non son adresse. */
const DEMANDE = /\/consigne-llm\.txt\?raw$/;

const sansRetour = (s: string) => s.replace(/\r\n/g, '\n');

/** La section du glossaire, sans son titre. */
export function sectionDesMots(glossaire: string): string {
  const [, suite] = sansRetour(glossaire).split(`\n${TITRE}\n`);
  if (suite === undefined) throw new Error(`docs/glossaire.md : la section « ${TITRE} » manque.`);
  return suite.split(/\n#{1,2} /)[0]!;
}

export function motsDeLEcran(glossaire: string): MotDeLEcran[] {
  const lignes = sectionDesMots(glossaire)
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  // L'en-tête et son trait ; une ligne mal formée se dit, au lieu de se perdre.
  const [entete, , ...rangs] = lignes;
  if (entete?.length !== 3 || !rangs.length || rangs.some((r) => r.length !== 3 || !r[0] || !r[1])) throw new Error('docs/glossaire.md : le tableau des mots de l’écran ne se lit pas.');
  return rangs.map(([terme, mot, ecartes]) => ({ terme: terme!, mot: mot!, ecartes: [...ecartes!.matchAll(/«\s*([^»]+?)\s*»/g)].map((m) => m[1]!) }));
}

/** La consigne commune (D103), avec le tableau à sa place : le terme, puis le mot de l'écran. */
export function consigneAvecLesMots(consigne: string, glossaire: string): string {
  const parts = consigne.split(PLACE);
  if (parts.length !== 2) throw new Error(`consigne-llm.txt : « ${PLACE} » doit s'y trouver une fois.`);
  const tableau = ['| Terme du glossaire | Mot de l\'écran |', '| --- | --- |', ...motsDeLEcran(glossaire).map((m) => `| ${m.terme} | ${m.mot} |`)];
  return parts.join(tableau.join('\n'));
}

/** Le greffon de Vite qui remplit la consigne que l'application embarque : pour la page comme pour les tests. */
export function greffonDesMots(lire: (chemin: string) => string, glossaire: string) {
  return {
    name: 'tirelire-mots-de-l-ecran',
    enforce: 'pre' as const,
    load(this: { addWatchFile(f: string): void }, id: string) {
      if (!DEMANDE.test(id)) return undefined;
      const consigne = id.slice(0, -'?raw'.length);
      for (const f of [consigne, glossaire]) this.addWatchFile(f);
      return `export default ${JSON.stringify(consigneAvecLesMots(lire(consigne), lire(glossaire)))};`;
    },
  };
}
