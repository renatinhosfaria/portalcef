import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { paraWinAnsi } from "./para-winansi";
import type { BlocoRelatorio, VisaoRelatorio } from "./visao-relatorio";

const estilos = StyleSheet.create({
  pagina: { padding: 32, paddingBottom: 48, fontFamily: "Helvetica", fontSize: 9, color: "#1f2937" },
  evento: { fontFamily: "Helvetica-Bold", fontSize: 14 },
  titulo: { fontSize: 12, marginTop: 2 },
  geradoEm: { fontSize: 8, color: "#6b7280", marginTop: 2 },
  cartoes: { flexDirection: "row", flexWrap: "wrap", marginTop: 12, marginRight: -8 },
  cartao: { width: 120, marginRight: 8, marginBottom: 8, padding: 8, borderWidth: 1, borderColor: "#d1d5db", borderRadius: 4 },
  cartaoRotulo: { fontSize: 8, color: "#6b7280" },
  cartaoValor: { fontFamily: "Helvetica-Bold", fontSize: 12, marginTop: 2 },
  cartaoDetalhe: { fontSize: 7, color: "#6b7280", marginTop: 2 },
  avisos: { marginTop: 4, padding: 8, backgroundColor: "#fef3c7", borderWidth: 1, borderColor: "#f59e0b", borderRadius: 4 },
  aviso: { marginBottom: 2 },
  bloco: { marginTop: 14 },
  blocoTitulo: { fontFamily: "Helvetica-Bold", fontSize: 11, marginBottom: 4 },
  linha: { flexDirection: "row", paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: "#e5e7eb" },
  linhaColunas: { backgroundColor: "#f3f4f6", fontFamily: "Helvetica-Bold" },
  linhaTotal: { borderTopWidth: 1, borderTopColor: "#6b7280", fontFamily: "Helvetica-Bold" },
  celula: { flex: 1, paddingHorizontal: 3, textAlign: "right" },
  primeiraCelula: { flex: 2, textAlign: "left" },
  vazio: { color: "#6b7280" },
  rodape: { position: "absolute", bottom: 20, left: 32, right: 32, fontSize: 8, color: "#6b7280", textAlign: "center" },
});

function Linha({ celulas, variante }: { celulas: string[]; variante?: "colunas" | "total" }) {
  return (
    <View style={variante === "colunas" ? [estilos.linha, estilos.linhaColunas] : variante === "total" ? [estilos.linha, estilos.linhaTotal] : estilos.linha} wrap={false}>
      {celulas.map((celula, i) => (
        <Text key={i} style={[estilos.celula, i === 0 ? estilos.primeiraCelula : {}]}>{celula}</Text>
      ))}
    </View>
  );
}

function Bloco({ bloco }: { bloco: BlocoRelatorio }) {
  return (
    <View style={estilos.bloco}>
      <Text style={estilos.blocoTitulo}>{bloco.titulo}</Text>
      <Linha celulas={bloco.colunas} variante="colunas" />
      {bloco.linhas.length === 0 ? (
        <Text style={estilos.vazio}>{bloco.vazio}</Text>
      ) : (
        bloco.linhas.map((linha, i) => <Linha key={i} celulas={linha} />)
      )}
      {bloco.total && bloco.linhas.length > 0 ? <Linha celulas={bloco.total} variante="total" /> : null}
    </View>
  );
}

/** Passa todo texto da visão por paraWinAnsi; a visão em si (que também alimenta a tela) fica intacta. */
function visaoParaPdf(visao: VisaoRelatorio): VisaoRelatorio {
  const limpar = (textos: string[]) => textos.map(paraWinAnsi);
  return {
    ...visao,
    evento: paraWinAnsi(visao.evento),
    titulo: paraWinAnsi(visao.titulo),
    geradoEm: paraWinAnsi(visao.geradoEm),
    cartoes: visao.cartoes.map((c) => ({ rotulo: paraWinAnsi(c.rotulo), valor: paraWinAnsi(c.valor), ...(c.detalhe ? { detalhe: paraWinAnsi(c.detalhe) } : {}) })),
    avisos: limpar(visao.avisos),
    blocos: visao.blocos.map((b) => ({
      titulo: paraWinAnsi(b.titulo),
      colunas: limpar(b.colunas),
      linhas: b.linhas.map(limpar),
      ...(b.total ? { total: limpar(b.total) } : {}),
      vazio: paraWinAnsi(b.vazio),
    })),
  };
}

export function DocumentoRelatorio({ visao: visaoOriginal }: { visao: VisaoRelatorio }) {
  const visao = visaoParaPdf(visaoOriginal);
  return (
    <Document title={`${visao.titulo} - ${visao.evento}`}>
      <Page size="A4" style={estilos.pagina}>
        <View>
          <Text style={estilos.evento}>{visao.evento}</Text>
          <Text style={estilos.titulo}>{visao.titulo}</Text>
          <Text style={estilos.geradoEm}>Gerado em {visao.geradoEm}</Text>
        </View>
        <View style={estilos.cartoes}>
          {visao.cartoes.map((cartao, i) => (
            <View key={i} style={estilos.cartao} wrap={false}>
              <Text style={estilos.cartaoRotulo}>{cartao.rotulo}</Text>
              <Text style={estilos.cartaoValor}>{cartao.valor}</Text>
              {cartao.detalhe ? <Text style={estilos.cartaoDetalhe}>{cartao.detalhe}</Text> : null}
            </View>
          ))}
        </View>
        {visao.avisos.length > 0 ? (
          <View style={estilos.avisos}>
            {visao.avisos.map((aviso, i) => <Text key={i} style={estilos.aviso}>{aviso}</Text>)}
          </View>
        ) : null}
        {visao.blocos.map((bloco, i) => <Bloco key={i} bloco={bloco} />)}
        <Text style={estilos.rodape} fixed render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
      </Page>
    </Document>
  );
}
