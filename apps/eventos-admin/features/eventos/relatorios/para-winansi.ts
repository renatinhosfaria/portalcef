// A Helvetica padrão do PDF só tem os caracteres do WinAnsi (CP1252): ASCII imprimível, Latin-1 (U+00A0 a U+00FF)
// e os extras € ‚ ƒ „ … † ‡ ˆ ‰ Š ‹ Œ Ž ‘ ’ “ ” • – — ˜ ™ š › œ ž Ÿ. Qualquer outro, como emoji, sairia errado.
const FORA_DO_WINANSI = /[^\u0020-\u007E\u00A0-\u00FF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018-\u201A\u201C-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]/gu;

/** Troca o sinal de menos (U+2212) por hífen, remove do texto o que a fonte do PDF não desenha, junta espaços repetidos e apara as pontas. */
export function paraWinAnsi(texto: string): string {
  return texto.replace(/\u2212/g, "-").replace(FORA_DO_WINANSI, "").replace(/ {2,}/g, " ").trim();
}
