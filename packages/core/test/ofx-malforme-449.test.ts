import { describe, expect, it } from 'vitest';
import { decoderEntites, lireOctetsOfx } from '../src/index.js';

// Tests du codeur de #449. Fichiers inventés.

const ENTETE = 'OFXHEADER:100\r\n';
const TAILLE = 4 * 1024 * 1024;
const op = (nom: string) => `<STMTTRN><DTPOSTED>20260903<TRNAMT>-85.40<NAME>${nom}</STMTTRN>`;
const releve = (dedans: string) => `<OFX><STMTRS><BANKACCTFROM><ACCTID>00011111111</BANKACCTFROM><BANKTRANLIST>${dedans}</BANKTRANLIST></STMTRS></OFX>`;
const lis = (contenu: string) => lireOctetsOfx(new TextEncoder().encode(ENTETE + contenu))!;
const repete = (motif: string, taille = TAILLE) => motif.repeat(Math.floor(taille / motif.length));

const FORMES: Record<string, string> = {
  '< répété': repete('<'),
  '<A répété': repete('<A'),
  'nom sans fin': '<' + repete('A'),
  '<A suivi d’un texte sans fin': '<A ' + repete('x '),
  '<? répété': repete('<?'),
  '<!-- répété': repete('<!--'),
  '<![CDATA[ répété': repete('<![CDATA['),
  '<! répété': repete('<!'),
  '<OFX> répété': repete('<OFX>'),
  '<STATUS> répété': repete('<STATUS>'),
  '<OFX> puis </X>': repete('<OFX>', TAILLE / 2) + repete('</X>', TAILLE / 2),
  '<STATUS> puis </X>': repete('<STATUS>', TAILLE / 2) + repete('</X>', TAILLE / 2),
};

describe('[niveau 4] lecture d’un OFX malformé · #449', () => {
  it('[niveau 4] une entité inconnue reste telle quelle', () => {
    for (const s of ['&constructor;', '&CONSTRUCTOR;', '&toString;', '&eacute;', '&hasOwnProperty;']) expect(decoderEntites(s)).toBe(s);
    expect(decoderEntites('&amp;&LT;&gt;&quot;&apos;&#233;&#xE9;')).toBe('&<>"\'éé');
    expect(lis(releve(op('A &constructor; B'))).rows[0]!.label).toBe('A &constructor; B');
  });

  for (const [forme, texte] of Object.entries(FORMES)) {
    it(`[niveau 4] ${forme} : moins de 5 s, sans erreur, après l’en-tête et dans une valeur`, () => {
      for (const contenu of [texte, releve(op('AVANT') + op(texte))]) {
        const debut = performance.now();
        const lu = lis(contenu);
        expect(performance.now() - debut).toBeLessThan(5000);
        if (contenu === texte) expect(lu.comptes).toEqual([]);
        else expect(lu.rows[0]!.label).toBe('AVANT');
      }
    }, 30_000);
  }

  it('[niveau 4] un <STATUS> répété dans un relevé garde les opérations, dans l’ordre', () => {
    const lu = lis(releve(op('UN') + repete('<STATUS>', 80_000) + op('DEUX') + repete('</X>', 40_000) + op('TROIS')));
    expect(lu.rows.map((r) => r.label)).toEqual(['UN', 'DEUX', 'TROIS']);
  });
});
