// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { revealedEntier } from '../src/lib/actions';

/** Le panneau entier vient dans la zone visible : sous l'en-tête, au-dessus de la barre d'onglets (D59). */
function rect(top: number, bottom: number) {
  return { top, bottom, height: bottom - top } as DOMRect;
}

describe('[niveau 4] revealedEntier', () => {
  let noeud: HTMLElement;
  let defile: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="topbar"></div><div class="tabbar"></div>';
    document.querySelector('.topbar')!.getBoundingClientRect = () => rect(0, 60);
    document.querySelector('.tabbar')!.getBoundingClientRect = () => rect(690, 760);
    noeud = document.createElement('div');
    document.body.append(noeud);
    defile = vi.fn();
    window.scrollBy = defile as unknown as typeof window.scrollBy;
    window.matchMedia = ((q: string) => ({ matches: false, media: q })) as typeof window.matchMedia;
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });
  const joue = (r: DOMRect) => {
    noeud.getBoundingClientRect = () => r;
    revealedEntier(noeud);
    vi.advanceTimersByTime(100);
  };

  it('remonte le panneau caché par la barre d’onglets, jusqu’à ce que son bas la dépasse', () => {
    joue(rect(628, 900));
    expect(defile).toHaveBeenCalledWith({ top: 900 - 690 + 8, behavior: 'smooth' });
  });
  it('ne bouge rien quand le panneau est déjà visible', () => {
    joue(rect(100, 400));
    expect(defile).not.toHaveBeenCalled();
  });
  it('met le haut d’un panneau trop grand sous l’en-tête', () => {
    joue(rect(300, 1500));
    expect(defile).toHaveBeenCalledWith({ top: 300 - 60 - 8, behavior: 'smooth' });
  });
});
