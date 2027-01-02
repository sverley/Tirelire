/**
 * Les textes qu'un fichier de code montre à l'utilisateur, lus dans sa source (#1077, point 4) : ni l'écran ni
 * l'exemple n'atteignent tous les états vides et tous les refus ; la source, si. Un texte est ce qu'un balisage
 * montre ou fait entendre, et toute chaîne qui se lit comme des mots ; une clé, un nom de classe, une valeur
 * comparée n'en sont pas.
 */
import { createRequire } from 'node:module';

/** Le lecteur de Svelte, celui de l'interface : il lit aussi le TypeScript, en un seul arbre. */
const { parse } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('svelte/compiler');

/** @typedef {{ ligne: number, texte: string }} TexteAffiche Le texte, espaces réunies ; « {} » tient la place de ce qu'il calcule. */

const estNoeud = (v) => typeof v === 'object' && v !== null && typeof v.type === 'string';
const noeuds = (v) => (Array.isArray(v) ? v : [v]).filter(estNoeud);

/** Les attributs d'un élément que l'utilisateur lit ou entend ; un composant reçoit, lui, des textes sous tout nom. */
const ATTRIBUTS_LUS = new Set(['aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'title', 'placeholder', 'alt', 'label', 'content']);
/** Les clés sous lesquelles un seul mot en minuscules est un texte, et non une valeur du code. */
const CLES_DE_TEXTE = /^(titre|label|libelle|libellé|texte|text|title|mot|mots|nom|genre|pastille|verbe|etat|aide|detail|message|resume|phrase)$/i;
const COMPARAISONS = new Set(['===', '!==', '==', '!=', 'in']);
const SQL = /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|PRAGMA|BEGIN|COMMIT|ROLLBACK|WITH|FROM|WHERE|AND|ORDER BY)\b/;

/** Un mot seul, sans accent ni majuscule au début, ou un assemblage de signes de code : une valeur, pas un texte. */
const ressembleAUneValeur = (s) => /^[a-z0-9_$@#./:-][\w$@#./:-]*$/.test(s) || !/\p{L}{2}/u.test(s);

/** La chaîne d'une expression, « {} » pour ce qui se calcule ; rien si elle n'en est pas une. */
function chaine(e) {
  if (e.type === 'Literal') return typeof e.value === 'string' ? e.value : undefined;
  if (e.type === 'TemplateLiteral') return e.quasis.map((q) => q.value.cooked).join('{}');
  if (e.type === 'BinaryExpression' && e.operator === '+') {
    const [g, d] = [chaine(e.left), chaine(e.right)];
    return g === undefined && d === undefined ? undefined : `${g ?? '{}'}${d ?? '{}'}`;
  }
  return undefined;
}

/** @returns {TexteAffiche[]} les textes de ce fichier, dans l'ordre de ses lignes. */
export function textesAffiches(fichier, source) {
  const svelte = /\.svelte$/.test(fichier);
  const entree = svelte || /\.html$/.test(fichier) ? source : `<script module lang="ts">${source}\n</script>`;
  const decalage = entree === source ? 0 : entree.indexOf('>') + 1;
  const racine = parse(entree, { modern: true });
  const trouves = [];

  const noter = (start, brut, affiche) => {
    const texte = brut.replace(/\s+/g, ' ').trim();
    if (!/\p{L}/u.test(texte) || SQL.test(texte) || (!affiche && ressembleAUneValeur(texte))) return;
    trouves.push({ ligne: source.slice(0, start - decalage).split('\n').length, texte });
  };

  /** `affiche` : l'expression se montre telle quelle ; un mot seul y est donc un texte. */
  const visiter = (n, affiche = false) => {
    const s = chaine(n);
    if (s !== undefined) {
      noter(n.start, s, affiche);
      // Ce que le texte calcule en porte aussi : `${n} ${n > 1 ? 'mois' : 'jours'}`.
      const calcules = (e) =>
        e.type === 'TemplateLiteral' ? noeuds(e.expressions) : chaine(e) === undefined ? [e] : e.type === 'BinaryExpression' ? [...calcules(e.left), ...calcules(e.right)] : [];
      for (const c of calcules(n)) visiter(c, true);
      return;
    }
    switch (n.type) {
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
      case 'TSLiteralType':
      case 'TSTypeAliasDeclaration':
      case 'TSInterfaceDeclaration':
      case 'StyleSheet':
      case 'Comment':
        return;
      case 'ConditionalExpression':
        visiter(n.test);
        visiter(n.consequent, affiche);
        visiter(n.alternate, affiche);
        return;
      case 'LogicalExpression':
        visiter(n.left, affiche);
        visiter(n.right, affiche);
        return;
      case 'BinaryExpression':
        if (COMPARAISONS.has(n.operator)) {
          for (const cote of [n.left, n.right]) if (chaine(cote) === undefined) visiter(cote);
          return;
        }
        break;
      case 'SwitchCase':
        for (const c of noeuds(n.consequent)) visiter(c);
        return;
      case 'MemberExpression':
        visiter(n.object);
        if (n.computed && chaine(n.property) === undefined) visiter(n.property);
        return;
      case 'Property':
      case 'PropertyDefinition': {
        const cle = n.key;
        if (n.computed) visiter(cle);
        const nom = cle.name ?? cle.value;
        if (estNoeud(n.value)) visiter(n.value, affiche || CLES_DE_TEXTE.test(String(nom)));
        return;
      }
      case 'ObjectExpression':
        for (const p of n.properties) visiter(p, affiche);
        return;
      case 'ArrayExpression': {
        // « ['objectif', 'objectifs'] » : un nom et son pluriel, donc un texte.
        const [un, plusieurs] = n.elements.map((x) => (x ? chaine(x) : undefined));
        const nom = un !== undefined && n.elements.length === 2 && [un, `${un}s`, `${un}x`].includes(plusieurs);
        for (const x of noeuds(n.elements)) visiter(x, affiche || nom);
        return;
      }
      case 'VariableDeclarator': {
        // Un dictionnaire dont les valeurs sont du texte, et non les mots d'un type : `Record<NeedKind, string>`.
        const type = n.id.typeAnnotation;
        if (n.init) visiter(n.init, !!type && /\bRecord<.*\bstring>/s.test(entree.slice(type.start, type.end)));
        return;
      }
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
      case 'ExpressionTag':
        visiter(n.expression, affiche);
        return;
      case 'Fragment': {
        // Un texte que des valeurs coupent se lit d'un seul tenant.
        const suite = noeuds(n.nodes);
        for (let i = 0; i < suite.length; i += 1) {
          const debut = suite[i];
          if (debut.type !== 'Text' && debut.type !== 'ExpressionTag') {
            visiter(debut);
            continue;
          }
          let texte = '';
          for (; i < suite.length && (suite[i].type === 'Text' || suite[i].type === 'ExpressionTag'); i += 1) {
            const m = suite[i];
            if (m.type === 'Text') texte += m.data;
            else {
              texte += '{}';
              visiter(m, true);
            }
          }
          i -= 1;
          noter(debut.start + /^\s*/.exec(source.slice(debut.start))[0].length, texte, true);
        }
        return;
      }
      case 'Attribute': {
        const valeurs = noeuds(n.value);
        const lu = ATTRIBUTS_LUS.has(n.name);
        const composant = n.composant === true;
        if (!lu && !composant) {
          // Un gestionnaire ou un choix de classe : ce qu'il porte d'autre qu'une chaîne nue peut encore dire un texte.
          for (const v of valeurs) if (v.type === 'ExpressionTag' && /Function/.test(v.expression.type)) visiter(v);
          return;
        }
        if (valeurs.some((v) => v.type === 'Text')) noter(n.start, valeurs.map((v) => (v.type === 'Text' ? v.data : '{}')).join(''), lu);
        for (const v of valeurs) if (v.type !== 'Text') visiter(v, lu);
        return;
      }
      case 'Component':
      case 'SvelteComponent':
        for (const a of noeuds(n.attributes)) visiter({ ...a, composant: true });
        visiter(n.fragment);
        return;
    }
    for (const [cle, v] of Object.entries(n)) {
      if (cle === 'parent' || cle === 'typeAnnotation' || cle === 'typeParameters' || cle === 'typeArguments' || cle === 'returnType' || cle === 'loc' || cle === 'leadingComments' || cle === 'trailingComments') continue;
      for (const enfant of noeuds(v)) visiter(enfant);
    }
  };

  for (const cle of ['instance', 'module']) {
    const script = racine[cle];
    if (script) visiter(script.content);
  }
  visiter(racine.fragment);
  return trouves.sort((a, b) => a.ligne - b.ligne);
}
