/**
 * Les mesures de mise en page faites dans la page, à passer à `page.evaluate` : chacune se suffit à elle-même,
 * puisqu'elle s'exécute dans le navigateur. Rassemblées ici pour les gardes de C9 qui les partagent — la mise en
 * page mobile (`mise-en-page.test.ts`, D54), l'ergonomie au doigt (`ergonomie.test.ts`, D55) et le Bilan en trois
 * groupes (#473, point 9) —, sans en changer une ligne.
 */

/** Ce que le test mesure dans la page, exécuté dans le navigateur. */
export function mesurer() {
  const de = document.documentElement;
  /** Bord droit de l'encre d'un élément, et non de sa boîte : c'est le texte qui déborde. */
  const encre = (el: Element) => {
    const plage = document.createRange();
    plage.selectNodeContents(el);
    const bords = [...plage.getClientRects()].map((r) => r.right);
    return bords.length ? Math.max(...bords) : el.getBoundingClientRect().left;
  };
  const chevauchements: string[] = [];
  for (const ligne of document.querySelectorAll('.row')) {
    const libellé = ligne.querySelector(':scope > .label');
    if (!libellé) continue;
    const droite = encre(libellé);
    for (const voisin of [...ligne.children].filter((c) => c !== libellé)) {
      const gauche = voisin.getBoundingClientRect().left;
      // Une demi-pixel de marge : les arrondis de rendu ne sont pas un chevauchement.
      if (droite > gauche + 0.5) {
        chevauchements.push(`« ${(libellé.textContent ?? '').trim().slice(0, 40)} » ${Math.round(droite)} > ${Math.round(gauche)}`);
      }
    }
  }
  const barre = document.querySelector('.tabbar');
  const onglets = barre ? [...barre.querySelectorAll('button')] : [];
  return {
    scrollWidth: de.scrollWidth,
    clientWidth: de.clientWidth,
    chevauchements,
    // Chaque onglet doit être entièrement dans la fenêtre : sinon « Plus » est hors d'atteinte.
    ongletsHorsÉcran: onglets
      .filter((b) => b.getBoundingClientRect().right > de.clientWidth + 0.5)
      .map((b) => b.getAttribute('aria-label') ?? '?'),
  };
}

/** Éléments qu'un doigt vise, et dont la boîte doit donc être assez grande. */
export const VISABLES = 'button, a[href], select, label.btn, input[type="checkbox"], input[type="date"], input[type="file"]';

export function mesurerLesCibles(min: number, écartDestructif: number) {
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const nommer = (el: Element) => {
    const t = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ');
    return t.slice(0, 30) || `<${el.tagName.toLowerCase()}>`;
  };
  const cibles = [...document.querySelectorAll('button, a[href], select, label.btn, input[type="checkbox"], input[type="date"], input[type="file"]')].filter(visible);

  const tropPetites = cibles
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    // Une case à cocher est petite par nature : c'est l'étiquette qui l'entoure qui porte la cible.
    .map(({ el, r }) => {
      const étiquette = el.closest('label');
      const boîte = étiquette && el.tagName === 'INPUT' ? étiquette.getBoundingClientRect() : r;
      return { el, boîte };
    })
    .filter(({ boîte }) => boîte.height < min - 0.5 || boîte.width < min - 0.5)
    .map(({ el, boîte }) => `${nommer(el)} — ${Math.round(boîte.width)}×${Math.round(boîte.height)}`);

  // Un destructif collé à son voisin : le pouce qui rate « Modifier » supprime. Les barres fixes
  // sont hors du compte — elles ne sont pas dans la même liste, et la page leur réserve sa place.
  const horsBarres = (el: Element) => !el.closest('.tabbar') && !el.closest('.topbar');
  const collés: string[] = [];
  for (const d of cibles.filter((el) => el.classList.contains('danger'))) {
    const rd = d.getBoundingClientRect();
    for (const autre of cibles.filter(horsBarres)) {
      if (autre === d) continue;
      const ra = autre.getBoundingClientRect();
      const dx = Math.max(0, Math.max(rd.left - ra.right, ra.left - rd.right));
      const dy = Math.max(0, Math.max(rd.top - ra.bottom, ra.top - rd.bottom));
      const écart = Math.hypot(dx, dy);
      if (écart < écartDestructif - 0.5) collés.push(`${nommer(d)} à ${Math.round(écart)} px de ${nommer(autre)}`);
    }
  }
  return { tropPetites: [...new Set(tropPetites)], collés: [...new Set(collés)] };
}

export function mesurerLeTexte(min: number, contrasteMin: number) {
  /** Éléments qui portent eux-mêmes du texte visible (et non celui de leurs enfants). */
  const porteursDeTexte = () => {
    const out: Element[] = [];
    for (const el of document.querySelectorAll('body *')) {
      const propre = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
      if (!propre) continue;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && Number(s.opacity) > 0.1) out.push(el);
    }
    return out;
  };
  const nommer = (el: Element) => (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);

  const rgb = (c: string): [number, number, number, number] => {
    const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
    return [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0, m[3] ?? 1];
  };
  const luminance = ([r, v, b]: [number, number, number, number]) => {
    const canal = (x: number) => {
      const c = x / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * canal(r) + 0.7152 * canal(v) + 0.0722 * canal(b);
  };
  /** Le fond effectif : le premier ancêtre dont la couleur n'est pas transparente. */
  const fond = (el: Element): [number, number, number, number] => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const c = rgb(getComputedStyle(n).backgroundColor);
      if (c[3] > 0.05) return c;
    }
    return [255, 255, 255, 1];
  };
  const contraste = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

  const tropPetits: string[] = [];
  const tropPâles: string[] = [];
  for (const el of porteursDeTexte()) {
    const s = getComputedStyle(el);
    const taille = parseFloat(s.fontSize);
    if (taille < min - 0.01) tropPetits.push(`« ${nommer(el)} » à ${taille} px`);
    // Le seuil s'abaisse à 3:1 pour le grand texte, comme le prévoit le critère.
    const gras = Number(s.fontWeight) >= 700 || s.fontWeight === 'bold';
    const grand = taille >= 24 || (gras && taille >= 18.66);
    const seuil = grand ? 3 : contrasteMin;
    const c = contraste(luminance(rgb(s.color)), luminance(fond(el)));
    if (c < seuil - 0.01) tropPâles.push(`« ${nommer(el)} » ${c.toFixed(2)}:1 (${s.color} sur fond)`);
  }
  return { tropPetits: [...new Set(tropPetits)], tropPâles: [...new Set(tropPâles)] };
}
