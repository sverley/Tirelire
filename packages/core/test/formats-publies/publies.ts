/**
 * Les formats publiés (D30, D91, #821) : le seul endroit qui dit quel format chaque version numérotée a publié, à partir
 * de laquelle une référence reste due, et à partir de laquelle rien ne se retire. `docs/format-depot-sqlite.md` (« Les références des formats publiés ») dit quand
 * une ligne s'ajoute ici. Les références sont à côté : `fichier-<n>/`,
 * `budget-<n>/` et `enveloppe-<n>/`.
 */

/** Une version publiée : le format de son fichier et de ses paquets, la version de son budget JSON (absente avant #366), et celle de
 *  l'enveloppe des fichiers chiffrés (#940) : absente, elle n'en a publié aucune, comme la `v0.5` et les précédentes. */
export interface VersionPubliee {
  nom: string;
  fichier: number;
  budget?: number;
  enveloppe?: number;
}

/** Une référence publiée qui n'est plus due : le code a cessé d'ouvrir ce format, pour une raison (D30, #876). */
export interface Retiree {
  /** La référence, par son dossier. */
  reference: string;
  /** La version qui cesse d'ouvrir ce format : d'avant le verrou. */
  par: string;
  /** L'issue qui le décide, `#n`, et la raison qu'elle en dit. */
  issue: string;
  raison: string;
}

export interface Publies {
  /** Dans l'ordre où elles ont été publiées ; `v1` et les suivantes s'écrivent de même. */
  versions: readonly VersionPubliee[];
  /** À partir de cette version, la référence de tout format publié est due. */
  premiere: string;
  /** Les seules exceptions : celles que des versions d'avant le verrou ont retirées. */
  retirees: readonly Retiree[];
  /** À partir de cette version, tous les formats publiés se lisent, et aucune référence ne se retire. */
  verrou: string;
  /** Le SHA-256 de chaque fichier des références publiées, que l'outil d'écriture affiche : aucun ne change plus. */
  empreintes: Readonly<Record<string, string>>;
}

export const PUBLIES: Publies = {
  versions: [
    { nom: 'v0.0', fichier: 3 },
    { nom: 'v0.1', fichier: 6, budget: 2 },
    { nom: 'v0.2', fichier: 8, budget: 5 },
    { nom: 'v0.3', fichier: 8, budget: 5 },
    { nom: 'v0.4', fichier: 11, budget: 8 },
    { nom: 'v0.5', fichier: 17, budget: 11 },
    { nom: 'v0.6', fichier: 17, budget: 11, enveloppe: 1 },
    { nom: 'v0.7', fichier: 20, budget: 12, enveloppe: 1 },
  ],
  premiere: 'v0.5',
  retirees: [],
  verrou: 'v1',
  empreintes: {
    'fichier-17/projet.sql': '33acfb756ecf4c88d4f1f02334f143eed6a772e279c82c2cd39bc808f022a351',
    'fichier-17/instance.json': '65b4ec3b85ac1d85c5b9ca0a24038eaad7c95dabe08eeee2b82060fa0c2a17ca',
    'fichier-17/paquet.json': 'e08950bf40565067a282b9751620abcf676b6a7fa66f4577665c95cb54f14676',
    'fichier-17/cle.txt': 'd5dda2d9af774586246fae8de101181a353871214e82a0511beef92674e2af08',
    'fichier-17/lectures.json': 'dda9fa532145fd4a720b128c7cf6d49f60974053f1c2cb3068d8902860e96a71',
    'fichier-17/format.json': 'c39c8545c0bf35f308baf0db5ed7f128a97b9c5111b9d10906cc268e9d5ba8ca',
    'fichier-20/projet.sql': 'a48b5ccce7a3f8eb910f19b3e3239b0612107ff4565f9b96aea1d93113b16fe3',
    'fichier-20/instance.json': 'a8214274fdc163bae650b07911f015ce093724b82a04c012cf1e9cb6e54aedb5',
    'fichier-20/paquet.json': '717bd0da71b8dbb2cbf38ff3da605f69e2878167df88f7237b627479034feebf',
    'fichier-20/cle.txt': 'd5dda2d9af774586246fae8de101181a353871214e82a0511beef92674e2af08',
    'fichier-20/lectures.json': 'd8ec82231be56c442819168a515f725a1aa8be09290fc2b03c2ddf3b1a9c1aae',
    'fichier-20/format.json': '9cc43b32f2d8dd5549bdbe22b422f8e1191ab719cbb189b034560ff257760ea1',
    'budget-11/budget.json': '9ddf72ea9832c195bc47199f995e8ffed84562998334dde4fe19e1addbd7621b',
    'budget-11/lectures.json': 'a87da50f3985a4a7a0922fcdbd79911018157b2ad5319ee19cb21a2ac19a6565',
    'budget-11/format.json': '6f2e51e369aa7e22048983e0e21e8a96acab7f3426a8b243e29beffc765e5489',
    'budget-12/budget.json': 'c870ee9fd134b1207d172a1e7464e47973f87e28df654947b362b97762ad83a0',
    'budget-12/lectures.json': 'e2a4136b6efbe4f4c00e2be26ced6fe403f1f235649296b3f0c66fa30463be97',
    'budget-12/format.json': '9a6ae3846823dbba41271629f81563f11beaed842453d203d3dc239dbeb95986',
    'enveloppe-1/jeu.tirelire': 'b25797c792845ac4acf99c6469e9efe79012dca588e59e6672e436853e534631',
    'enveloppe-1/budget.tirelire': '1a0950072e5d75a0130f819ecdaaa5f25fdba33544ee4fcf302ab20571767407',
    'enveloppe-1/cles.json': '45f1fc16ec8f295442c2d7d57cf975a9ce50816837e256c143ab314b90513b03',
  },
};
