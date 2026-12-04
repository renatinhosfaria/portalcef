import { createElement, type ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import type { VisaoRelatorio } from "./visao-relatorio";

/** Carrega @react-pdf/renderer e o documento com import() só quando chamada. */
export async function gerarPdfRelatorio(visao: VisaoRelatorio): Promise<File> {
  const [{ pdf }, { DocumentoRelatorio }] = await Promise.all([import("@react-pdf/renderer"), import("./documento-relatorio")]);
  const blob = await pdf(createElement(DocumentoRelatorio, { visao }) as ReactElement<DocumentProps>).toBlob();
  return new File([blob], visao.nomeArquivo, { type: "application/pdf" });
}
