import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

type Importar = (especificador: string) => Promise<Pdfjs>;

// O Jest (CommonJS) troca import() por require(), que não carrega o pdf.js (ESM).
// O import nativo, com o caminho resolvido, funciona no build da API e no Jest com --experimental-vm-modules.
//
// O texto leva um identificador aleatório porque o V8 reaproveita a função de `new Function` quando o
// texto se repete. No Jest, cada arquivo de teste avalia este módulo de novo no mesmo processo, e a função
// reaproveitada fazia o import() pelo ambiente de um arquivo anterior, já encerrado ("Test environment has
// been torn down"). Um contador não basta: ele recomeça em cada avaliação do módulo.
export function criarImportarNativo(): Importar {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- preserva o import() nativo, que o ts-jest reescreveria
  return new Function("especificador", `return import(especificador); // ${randomUUID()}`) as Importar;
}

const importarNativo = criarImportarNativo();

let carregado: Promise<Pdfjs> | undefined;

/** Carrega o pdf.js uma vez. O parâmetro existe para o teste injetar o import; o código usa o padrão. */
export function carregarPdfjs(
  importar: (especificador: string) => Promise<Pdfjs> = importarNativo,
): Promise<Pdfjs> {
  carregado ??= importar(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href).catch(
    (erro: unknown) => {
      // Uma falha passageira não pode ficar guardada: a próxima chamada tenta de novo.
      carregado = undefined;
      throw erro;
    },
  );
  return carregado;
}

export const URL_FONTES_PADRAO: string = join(
  dirname(require.resolve("pdfjs-dist/package.json")),
  "standard_fonts/",
);
