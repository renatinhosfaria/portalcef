// A Helvetica padrão do PDF só tem os caracteres do WinAnsi (CP1252): ASCII imprimível, Latin-1 (U+00A0 a U+00FF)
// e os extras € ‚ ƒ „ … † ‡ ˆ ‰ Š ‹ Œ Ž ‘ ’ “ ” • – — ˜ ™ š › œ ž Ÿ. Qualquer outro, como emoji, sairia errado.
const FORA_DO_WINANSI = /[^ -~ -ÿŒœŠšŸŽžƒˆ˜–—‘-‚“-„†-•…‰‹›€™]/gu;

/** Remove do texto o que a fonte do PDF não desenha, junta espaços repetidos e apara as pontas. */
export function paraWinAnsi(texto: string): string {
  return texto.replace(FORA_DO_WINANSI, "").replace(/ {2,}/g, " ").trim();
}
