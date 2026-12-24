/**
 * Harnais d'audit de #449 — « Lecture OFX : une entité inconnue reste telle quelle, un fichier
 * malformé ne fige pas l'écran ». Au cœur, que l'écran Import et la ligne de commande appellent
 * (`lireReleve`). Les tests du codeur, complétés du message de refus (point 3) et de la lecture
 * inchangée de ce qui se lisait déjà (point 4). Le point 5 se vérifie à la relecture.
 * Niveau 2 (D83) : des règles de lecture, comme les points 2 à 5 du harnais de #443.
 * Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { decoderEntites, lireOctetsOfx, lireReleve, OFX_SANS_RELEVE } from '../src/index.js';

const ENTETE = 'OFXHEADER:100\r\n';
const TAILLE = 4 * 1024 * 1024;
const op = (nom: string) => `<STMTTRN><DTPOSTED>20260903<TRNAMT>-85.40<NAME>${nom}</STMTTRN>`;
const releve = (dedans: string) => `<OFX><STMTRS><BANKACCTFROM><ACCTID>00011111111</BANKACCTFROM><BANKTRANLIST>${dedans}</BANKTRANLIST></STMTRS></OFX>`;
const octets = (contenu: string) => new TextEncoder().encode(ENTETE + contenu);
const lis = (contenu: string) => lireOctetsOfx(octets(contenu))!;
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

describe('[niveau 2] lecture d’un OFX malformé · #449', () => {
  it('une entité inconnue reste telle quelle', () => {
    for (const s of ['&constructor;', '&CONSTRUCTOR;', '&toString;', '&eacute;', '&hasOwnProperty;']) expect(decoderEntites(s)).toBe(s);
    expect(decoderEntites('&amp;&LT;&gt;&quot;&apos;&#233;&#xE9;')).toBe('&<>"\'éé');
    expect(lis(releve(op('A &constructor; B'))).rows[0]!.label).toBe('A &constructor; B');
  });

  for (const [forme, texte] of Object.entries(FORMES)) {
    it(`${forme} : moins de 5 s, sans erreur, après l’en-tête et dans une valeur`, async () => {
      // Après l'en-tête : aucun relevé, le refus de l'écran et non une erreur du langage.
      let debut = performance.now();
      await expect(lireReleve(octets(texte), 'releve.ofx')).rejects.toThrow(OFX_SANS_RELEVE);
      expect(performance.now() - debut).toBeLessThan(5000);
      // Dans la valeur d'une opération : celle d'avant la partie malformée se lit.
      const contenu = releve(op('AVANT') + op(texte));
      debut = performance.now();
      const lu = lis(contenu);
      expect(performance.now() - debut).toBeLessThan(5000);
      expect(lu.rows[0]).toMatchObject({ label: 'AVANT', amount: -8540, date: '2026-09-03' });
    }, 30_000);
  }

  it('un <STATUS> répété dans un relevé garde les opérations, dans l’ordre', () => {
    const lu = lis(releve(op('UN') + repete('<STATUS>', 80_000) + op('DEUX') + repete('</X>', 40_000) + op('TROIS')));
    expect(lu.rows.map((r) => r.label)).toEqual(['UN', 'DEUX', 'TROIS']);
  });

  it('ce qui se lisait se lit de même : commentaires, CDATA, déclarations, balise ouverte, fichier tronqué', () => {
    const dedans =
      '<?pi <NAME>x?><!-- <STMTTRN> --><!DOCTYPE x>' +
      '<STMTTRN><DTPOSTED>20260901<TRNAMT>-1.00<NAME><![CDATA[A &amp; <B>]]> C<!-- d --></NAME></STMTTRN>' +
      '<STMTTRN><DTPOSTED>20260902<TRNAMT>-2.00<NAME>1 < 2 > 0<MEMO/></STMTTRN>' +
      '<STMTTRN><X<Y><DTPOSTED>20260903<TRNAMT>-3.00<NAME>OUVERTE</STMTTRN>' +
      '<STMTTRN><DTPOSTED>20260904<TRNAMT>-4.00<NAME>SANS FIN <!-- jamais fermé';
    const lu = lis('<OFX><STMTRS><BANKACCTFROM><ACCTID>1</BANKACCTFROM><BANKTRANLIST>' + dedans);
    expect(lu.comptes).toMatchObject([{ numero: '1', operations: 4 }]);
    expect(lu.rows.map((r) => [r.line, r.date, r.amount, r.label])).toEqual([
      [1, '2026-09-01', -100, 'A &amp; <B> C'],
      [2, '2026-09-02', -200, '1 < 2 > 0'],
      [3, '2026-09-03', -300, 'OUVERTE'],
      [4, '2026-09-04', -400, 'SANS FIN <!-- jamais fermé'],
    ]);
    expect(lu.errors).toEqual([]);
  });
});
