import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { describe, expect, it } from "vitest";
import type { PublicEventCard } from "@essencia/shared/types";
import { EventoCard } from "../evento-card";
import { CatalogoEstados } from "../catalogo-estados";
import { CatalogoEventos } from "../catalogo-eventos";
import { EventoDestaque } from "../catalogo/evento-destaque";
import { ImagemPublicaEvento } from "../imagem-publica-evento";
import { formatarDataHoraExtenso, formatarDataCurta, formatarMoeda, formatarDataPublica, formatarPrecoPublico, precoPrincipalPublico, rotuloDisponibilidade, rotuloCurto } from "../../lib/eventos-formatters";

const evento: PublicEventCard = {
  id: "evento-1", slug: "festa-junina", title: "Festa Junina", summary: "Uma tarde especial para a comunidade.",
  imageUrl: "https://www.portalcef.com.br/storage/festa.jpg", category: "Cultura", startsAt: "2026-06-20T02:00:00.000Z" as unknown as Date,
  locationName: "Pátio central", fromPriceCents: 1250, availability: "available",
};

describe("formatadores públicos de eventos", () => {
  it("formata data e horário por extenso no fuso de São Paulo", () => {
    expect(formatarDataHoraExtenso("2026-12-07T22:00:00Z", "2026-12-08T01:00:00Z")).toBe("Segunda, 7 de dezembro de 2026 · 19h");
  });
  it("formata data curta, moeda e rótulo curto de assento", () => {
    expect(formatarDataCurta("2026-12-07T22:00:00Z")).toBe("Seg, 7 dez · 19h");
    expect(formatarMoeda(2250)).toBe("R$ 22,50");
    expect(rotuloCurto({ rowLabel: "G", seatNumber: "21" })).toBe("G21");
  });
  it("formata preço em reais e usa fallback", () => {
    expect(formatarPrecoPublico(1250)).toBe("R$ 12,50");
    expect(formatarPrecoPublico(null)).toBe("Consulte");
    expect(precoPrincipalPublico([{ name: "Inteira", priceCents: 4500 }, { name: "Meia-entrada", priceCents: 2250 }])).toBe(4500);
  });
  it("formata data no fuso de São Paulo", () => {
    expect(formatarDataPublica("2026-06-20T02:00:00.000Z")).toContain("19/06/2026");
  });
  it("traduz disponibilidade", () => {
    expect(rotuloDisponibilidade("available")).toBe("Disponível");
    expect(rotuloDisponibilidade("sold_out")).toBe("Esgotado");
    expect(rotuloDisponibilidade("unavailable")).toBe("Vendas encerradas");
  });
});

describe("catálogo público", () => {
  it("um evento vira destaque com arte sem corte, data por extenso, preço e link", () => {
    const html = renderToStaticMarkup(<CatalogoEventos events={[evento]} />);
    expect(html).toContain('data-testid="evento-destaque"');
    expect(html).toContain("object-contain");
    expect(html).toContain("Festa Junina");
    expect(html).toContain("R$ 12,50");
    expect(html).toContain("Escolher assentos");
    expect(html).toContain('href="/evento/festa-junina"');
  });
  it("dois eventos viram grade de dois cartões", () => {
    const html = renderToStaticMarkup(<CatalogoEventos events={[evento, { ...evento, id: "evento-2", slug: "segundo", title: "Segundo" }]} />);
    expect(html).toContain('data-testid="catalogo-grade"');
    expect((html.match(/data-testid="evento-card"/g) ?? []).length).toBe(2);
  });
  it("evento esgotado não tem link de compra", () => {
    const html = renderToStaticMarkup(<EventoCard event={{ ...evento, availability: "sold_out" }} />);
    expect(html).not.toContain('href="/evento/festa-junina"');
    expect(html).toContain("Esgotado");
  });
  it("renderiza o destaque isolado com imagem", () => {
    const html = renderToStaticMarkup(<EventoDestaque event={evento} />);
    expect(html).toContain('data-testid="evento-destaque"');
    expect(html).toContain("festa.jpg");
  });
  it("mostra só a arte do destaque, sem fundo borrado nem altura mínima", () => {
    const html = renderToStaticMarkup(<EventoDestaque event={evento} />);
    expect(html).not.toContain("blur");
    expect(html).not.toContain("min-h-[18rem]");
    expect((html.match(/festa\.jpg/g) ?? []).length).toBeGreaterThan(0);
    expect(html).toContain("h-auto w-full");
  });
  it("mapeia ajuste da imagem para classes Tailwind válidas inclusive no fallback", () => {
    const conter = renderToStaticMarkup(<ImagemPublicaEvento src="https://www.portalcef.com.br/storage/festa.jpg" alt="Festa" ajuste="conter" width={320} height={180} />);
    const cobrir = renderToStaticMarkup(<ImagemPublicaEvento src="https://www.portalcef.com.br/storage/festa.jpg" alt="Festa" ajuste="cobrir" width={320} height={180} />);
    const fallback = renderToStaticMarkup(<ImagemPublicaEvento src={null} alt="Festa" ajuste="conter" />);
    expect(conter).toContain("object-contain");
    expect(conter).not.toContain("object-conter");
    expect(cobrir).toContain("object-cover");
    expect(cobrir).not.toContain("object-cobrir");
    expect(fallback).toContain("object-contain");
  });
  it("renderiza card com imagem, dados e link público", () => {
    const html = renderToStaticMarkup(<EventoCard event={evento} />);
    expect(html).toContain("festa.jpg");
    expect(html).toContain('alt="Festa Junina"');
    expect(html).toContain('href="/evento/festa-junina"');
    for (const text of ["Uma tarde especial", "Cultura", "Pátio central", "Sex, 19 jun · 23h", "R$ 12,50", "Disponível"]) expect(html).toContain(text);
  });
  it("mostra a arte do cartão inteira, sem corte nem caixa com fundo", () => {
    const html = renderToStaticMarkup(<EventoCard event={evento} />);
    expect(html).toContain("object-contain");
    expect(html).not.toContain("object-cover");
    expect(html).not.toContain("aspect-[16/9]");
    expect(html).toContain("h-auto w-full");
  });
  it("usa fallback quando não há imagem e evita compra em estados indisponíveis", () => {
    for (const availability of ["sold_out", "unavailable"] as const) {
      const html = renderToStaticMarkup(<EventoCard event={{ ...evento, imageUrl: null, availability }} />);
      expect(html).toContain("Essência Feliz");
      expect(html).toContain(availability === "sold_out" ? "Esgotado" : "Vendas encerradas");
      expect(html).not.toContain("Comprar");
      expect(html).not.toContain('href="/evento/festa-junina"');
    }
  });
  it("mantém ordem recebida pela API", () => {
    const html = renderToStaticMarkup(<CatalogoEventos events={[evento, { ...evento, id: "evento-2", slug: "segundo", title: "Segundo" }]} />);
    expect(html.indexOf("Festa Junina")).toBeLessThan(html.indexOf("Segundo"));
  });
  it("separa estados vazio e erro", () => {
    expect(renderToStaticMarkup(<CatalogoEstados kind="empty" />)).toContain("Nenhum evento disponível");
    const erro = renderToStaticMarkup(<CatalogoEstados kind="error" onRetry={() => undefined} />);
    expect(erro).toContain("Não foi possível carregar");
    expect(erro).toContain("Tentar novamente");
    expect(erro).toContain('type="button"');
  });
});
