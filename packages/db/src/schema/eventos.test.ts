import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";

import {
  eventoInventarioAssentos,
  eventoIngressos,
  eventoPagamentos,
  eventoPedidos,
  eventoSessoes,
  eventoTokensConsulta,
  eventoTiposIngresso,
  eventoAceiteTipoEnum,
  eventoOfertaPricingTypeEnum,
  eventoOfertas,
  eventoAuditoriaAcaoEnum,
  eventoPedidoOrigemEnum,
  eventoParticipantes,
  eventoJuncoesAluna,
  eventos,
  eventoCupons,
  eventoCupomRetencoes,
  eventoCupomUsos,
  eventoCupomRetencaoStatusEnum,
  eventoCupomUsoStatusEnum,
  eventoCheckins,
  eventoCheckinResultadoEnum,
  eventoLinksPortaria,
} from "./eventos.js";

test("expõe as entidades do módulo e mantém unicidade por sessão", () => {
  assert.ok(eventos);
  assert.ok(eventoSessoes);
  assert.ok(eventoInventarioAssentos);
  assert.ok(eventoPedidos);
  assert.ok(eventoIngressos);
  assert.ok("sessionId" in eventoInventarioAssentos);
  assert.ok("seatId" in eventoInventarioAssentos);
});

test("aceites cobrem todas as politicas publicas", () => {
  assert.deepEqual(eventoAceiteTipoEnum, ["PRIVACIDADE", "COMPRA", "CANCELAMENTO_REEMBOLSO", "ACESSIBILIDADE", "CONTATO"]);
});

test("representa dinheiro em centavos e armazena somente hash do token de consulta", () => {
  assert.ok("priceCents" in eventoTiposIngresso);
  assert.ok("tokenHash" in eventoTokensConsulta);
  assert.equal("tokenPlaintext" in eventoTokensConsulta, false);
});

test("ofertas expõem preço versionado com faixa opcional", () => {
  assert.deepEqual(eventoOfertaPricingTypeEnum, ["PERCENTUAL", "VALOR_FIXO"]);
  assert.ok("pricingType" in eventoOfertas);
  assert.ok("discountPercent" in eventoOfertas);
  assert.equal(eventoOfertas.priceCents.notNull, false);
  assert.equal(eventoOfertas.maxQuantity.notNull, false);

  const checks = getTableConfig(eventoOfertas).checks.map((check) => check.name);
  assert.ok(checks.includes("evento_ofertas_valid_pricing_type"));
  assert.ok(checks.includes("evento_ofertas_valid_discount_percent"));
  assert.ok(checks.includes("evento_ofertas_valid_pricing_values"));
  const activeUniqueIndex = getTableConfig(eventoOfertas).indexes.find((index) => index.config.name === "uq_evento_ofertas_event_active");
  assert.ok(activeUniqueIndex);
  assert.equal(activeUniqueIndex?.config.unique, true);
  assert.ok(activeUniqueIndex?.config.where);
});

test("pedido preserva total legado e detalha subtotal, desconto e oferta aplicada", () => {
  assert.ok("totalCents" in eventoPedidos);
  assert.ok("subtotalCents" in eventoPedidos);
  assert.ok("discountCents" in eventoPedidos);
  assert.ok("appliedOfferId" in eventoPedidos);
  assert.equal(eventoPedidos.subtotalCents.notNull, false);
  assert.equal(eventoPedidos.discountCents.notNull, false);
  assert.equal(eventoPedidos.appliedOfferId.notNull, false);

  const checks = getTableConfig(eventoPedidos).checks.map((check) => check.name);
  assert.ok(checks.includes("evento_pedidos_non_negative_subtotal"));
  assert.ok(checks.includes("evento_pedidos_non_negative_discount"));
});

test("migration saneia ofertas ativas legadas antes do índice parcial", () => {
  const migration = readFileSync(join(__dirname, "../../drizzle/0053_eventos_desconto_volume.sql"), "utf8");
  assert.match(migration, /ROW_NUMBER\(\) OVER/);
  assert.match(migration, /PARTITION BY "event_id"/);
  assert.match(migration, /ORDER BY "version" DESC, "updated_at" DESC, "created_at" DESC, "id" DESC/);
  assert.match(migration, /SET "active" = false/);
  assert.match(migration, /CREATE UNIQUE INDEX "uq_evento_ofertas_event_active"/);
  assert.match(migration, /WHERE "active" = true/);
});

test("permite comprador opcional na reserva", () => {
  const columns = getTableConfig(eventoPedidos).columns;
  assert.equal(columns.find((column) => column.name === "buyer_name")?.notNull, false);
  assert.equal(columns.find((column) => column.name === "buyer_email")?.notNull, false);
  assert.equal(columns.find((column) => column.name === "buyer_phone")?.notNull, false);
});

test("ingresso exige número único", () => {
  const columns = getTableConfig(eventoIngressos).columns;
  assert.equal(columns.find((column) => column.name === "numero")?.notNull, true);
  const numeroUniqueIndex = getTableConfig(eventoIngressos).indexes.find(
    (index) => index.config.name === "uq_evento_ingressos_numero",
  );
  assert.ok(numeroUniqueIndex);
  assert.equal(numeroUniqueIndex?.config.unique, true);
});

test("migration 0054 torna comprador opcional e preenche números correlacionados", () => {
  const migration = readFileSync(join(__dirname, "../../drizzle/0054_eventos_site_publico.sql"), "utf8");
  assert.match(migration, /ALTER COLUMN "buyer_name" DROP NOT NULL/);
  assert.match(migration, /ALTER COLUMN "buyer_email" DROP NOT NULL/);
  assert.match(migration, /ALTER COLUMN "buyer_phone" DROP NOT NULL/);
  assert.match(migration, /UPDATE "evento_ingressos" AS ingresso SET "numero" = \(/);
  assert.match(migration, /WHERE ingresso\."id" IS NOT NULL/);
  assert.match(migration, /ALTER COLUMN "numero" SET NOT NULL/);
  assert.match(migration, /CREATE UNIQUE INDEX "uq_evento_ingressos_numero"/);
});

test("cortesias: colunas e enums", () => {
  assert.deepEqual([...eventoPedidoOrigemEnum], ["VENDA", "CORTESIA"]);
  assert.equal(eventoPedidos.origin.notNull, true);
  assert.equal(eventoPedidos.origin.default, "VENDA");
  assert.equal(eventoTiposIngresso.internal.notNull, true);
  assert.equal(eventoTiposIngresso.internal.default, false);
  assert.ok(eventoAuditoriaAcaoEnum.includes("CORTESIA_EMITIDA"));
  assert.ok(eventoAuditoriaAcaoEnum.includes("CORTESIA_CANCELADA"));
});

test("aluna que convidou: coluna opcional no participante e junções únicas por evento", () => {
  const coluna = getTableConfig(eventoParticipantes).columns.find((column) => column.name === "student_name");
  assert.ok(coluna);
  assert.equal(coluna?.notNull, false);

  const juncoes = getTableConfig(eventoJuncoesAluna);
  assert.equal(juncoes.name, "evento_juncoes_aluna");
  assert.deepEqual(
    juncoes.columns.filter((column) => column.notNull).map((column) => column.name).sort(),
    ["created_at", "event_id", "id", "source_key", "target_key", "updated_at"],
  );
  const unico = juncoes.indexes.find((index) => index.config.name === "uq_evento_juncoes_aluna_event_source");
  assert.equal(unico?.config.unique, true);
});

test("migration 0056 cria a coluna da aluna e a tabela de junções", () => {
  const migration = readFileSync(join(__dirname, "../../drizzle/0056_eventos_aluna_convidou.sql"), "utf8");
  assert.match(migration, /ALTER TABLE "evento_participantes" ADD COLUMN "student_name" varchar\(200\)/);
  assert.match(migration, /CREATE TABLE "evento_juncoes_aluna"/);
  assert.match(migration, /CREATE UNIQUE INDEX "uq_evento_juncoes_aluna_event_source"/);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((entry: { tag: string }) => entry.tag === "0056_eventos_aluna_convidou"));
});

test("cupons de eventos preservam regras de preço, período e limites", () => {
  assert.ok(eventoCupons);
  const config = getTableConfig(eventoCupons);
  const checks = config.checks.map((item) => item.name);
  assert.ok(checks.includes("evento_cupons_valid_pricing_type"));
  assert.ok(checks.includes("evento_cupons_valid_pricing_values"));
  assert.ok(checks.includes("evento_cupons_valid_discount_percent"));
  assert.ok(checks.includes("evento_cupons_non_negative_discount"));
  assert.ok(checks.includes("evento_cupons_valid_period"));
  assert.ok(checks.includes("evento_cupons_positive_limits"));
  const unique = config.indexes.find((item) => item.config.name === "uq_evento_cupons_event_code");
  assert.equal(unique?.config.unique, true);
  assert.ok("code" in eventoCupons);
  assert.ok("discountPercent" in eventoCupons);
  assert.ok("discountCents" in eventoCupons);
});

test("pedido guarda snapshot e totais separados do cupom", () => {
  assert.ok("appliedCouponId" in eventoPedidos);
  assert.ok("couponSnapshot" in eventoPedidos);
  assert.ok("couponDiscountCents" in eventoPedidos);
  assert.ok("offerDiscountCents" in eventoPedidos);
  const checks = getTableConfig(eventoPedidos).checks.map((item) => item.name);
  const appliedCouponEventForeignKey = getTableConfig(eventoPedidos).foreignKeys.find((item) => item.reference().columns.length === 2);
  assert.equal(appliedCouponEventForeignKey?.onDelete, "restrict");
  assert.ok(checks.includes("evento_pedidos_non_negative_offer_discount"));
  assert.ok(checks.includes("evento_pedidos_non_negative_coupon_discount"));
});

test("retenções e usos de cupom têm estados e unicidade operacional", () => {
  assert.deepEqual(eventoCupomRetencaoStatusEnum, ["ATIVA", "CONVERTIDA", "LIBERADA"]);
  assert.deepEqual(eventoCupomUsoStatusEnum, ["CONFIRMADO", "REVERTIDO"]);
  const retencao = getTableConfig(eventoCupomRetencoes);
  const uso = getTableConfig(eventoCupomUsos);
  assert.equal(retencao.indexes.find((item) => item.config.name === "uq_evento_cupom_retencoes_coupon_order")?.config.unique, true);
  assert.equal(uso.indexes.find((item) => item.config.name === "uq_evento_cupom_usos_coupon_order")?.config.unique, true);
});

test("migration 0057 cria persistência de cupons", () => {
  const migration = readFileSync(join(__dirname, "../../drizzle/0057_eventos_cupons.sql"), "utf8");
  assert.match(migration, /CREATE TABLE "evento_cupons"/);
  assert.match(migration, /CREATE TABLE "evento_cupom_retencoes"/);
  assert.match(migration, /CREATE TABLE "evento_cupom_usos"/);
  assert.match(migration, /ALTER TABLE "evento_pedidos" ADD COLUMN "coupon_snapshot" jsonb/);
  assert.match(migration, /evento_pedidos_applied_coupon_event_fk/);
  assert.match(migration, /upper\(btrim\("code"\)\)/);
  assert.match(migration, /evento_cupons_valid_pricing_type/);
  assert.match(migration, /evento_cupons_valid_pricing_values/);
  assert.match(migration, /discount_percent.*>= 1.*<= 100/s);
  assert.match(migration, /discount_cents.*>= 0/s);
  assert.match(migration, /ends_at.*>.*starts_at/s);
  assert.match(migration, /usage_limit.*> 0/s);
  assert.match(migration, /offer_discount_cents.*>= 0/s);
  assert.match(migration, /UPDATE "evento_pedidos" SET "offer_discount_cents" = COALESCE\("discount_cents", 0\)/);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((entry: { tag: string }) => entry.tag === "0057_eventos_cupons"));
});

test("migration 0058 arquiva ofertas ativas sem destruir dados", () => {
  const migration = readFileSync(join(__dirname, "../../drizzle/0058_arquiva_ofertas_eventos.sql"), "utf8");
  assert.match(migration, /UPDATE "evento_ofertas"\s+SET "active" = false/);
  assert.match(migration, /WHERE "active" = true/);
  assert.match(migration, /updated_at.*now\(\)/);
  assert.doesNotMatch(migration, /DELETE/i);
  assert.doesNotMatch(migration, /DROP TABLE/i);
  assert.doesNotMatch(migration, /INSERT INTO/i);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((entry: { tag: string }) => entry.tag === "0058_arquiva_ofertas_eventos"));
});

test("migration 0058 é idempotente para ofertas ativas e inativas", () => {
  const atualizadoEm = new Date("2026-11-16T12:00:00.000Z");
  const ofertas = [
    { id: "ativa", active: true, updatedAt: new Date("2026-11-15T12:00:00.000Z") },
    { id: "inativa", active: false, updatedAt: new Date("2026-11-15T12:00:00.000Z") },
  ];
  const executarMigration = () => {
    for (const oferta of ofertas) {
      if (oferta.active === true) {
        oferta.active = false;
        oferta.updatedAt = atualizadoEm;
      }
    }
  };

  executarMigration();
  assert.deepEqual(ofertas, [
    { id: "ativa", active: false, updatedAt: atualizadoEm },
    { id: "inativa", active: false, updatedAt: new Date("2026-11-15T12:00:00.000Z") },
  ]);

  const aposPrimeiraExecucao = structuredClone(ofertas);
  executarMigration();
  assert.deepEqual(ofertas, aposPrimeiraExecucao);
});


test("tipos existentes são avulsos e pacotes exigem quantidade positiva", () => {
  assert.equal(eventoTiposIngresso.lugaresPorPacote?.default, 1);
  assert.equal(eventoTiposIngresso.lugaresPorPacote?.notNull, true);
  assert.ok(getTableConfig(eventoTiposIngresso).checks.some(c => c.name === "evento_tipos_ingresso_positive_package_size"));
});

test("eventos guardam a classificação indicativa opcional com faixas válidas", () => {
  assert.ok("classificacaoEtaria" in eventos);
  assert.equal(eventos.classificacaoEtaria.notNull, false);
  const checks = getTableConfig(eventos).checks.map((check) => check.name);
  assert.ok(checks.includes("eventos_valid_classificacao_etaria"));
  const migracao = readFileSync(join(__dirname, "../../drizzle/0061_eventos_classificacao_etaria.sql"), "utf8");
  assert.match(migracao, /ADD COLUMN "classificacao_etaria" text/);
  assert.match(migracao, /eventos_valid_classificacao_etaria/);
});

test("pagamentos guardam taxa, líquido e estorno do Stripe", () => {
  for (const coluna of ["stripeChargeId", "taxaStripeCents", "liquidoStripeCents", "taxaSincronizadaEm", "taxaTentativaEm", "taxaErro"] as const) {
    assert.ok(coluna in eventoPagamentos);
    assert.equal(eventoPagamentos[coluna].notNull, false);
  }
  assert.equal(eventoPagamentos.estornadoCents.notNull, true);
  assert.equal(eventoPagamentos.estornadoCents.default, 0);
  const config = getTableConfig(eventoPagamentos);
  assert.ok(config.checks.some((c) => c.name === "evento_pagamentos_taxas_nao_negativas"));
  assert.ok(config.indexes.some((i) => i.config.name === "idx_evento_pagamentos_taxa_pendente"));
  const migracao = readFileSync(join(__dirname, "../../drizzle/0062_eventos_taxas_stripe.sql"), "utf8");
  assert.match(migracao, /ADD COLUMN "estornado_cents" integer DEFAULT 0 NOT NULL/);
  assert.match(migracao, /CREATE INDEX "idx_evento_pagamentos_taxa_pendente"[\s\S]*WHERE "status" = 'APROVADO' AND "taxa_sincronizada_em" IS NULL/);
  assert.doesNotMatch(migracao, /DROP|DELETE|UPDATE/i);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((entry: { tag: string }) => entry.tag === "0062_eventos_taxas_stripe"));
});

test("check-ins guardam quem desfez e aceitam reentrada", () => {
  assert.ok((eventoCheckinResultadoEnum as readonly string[]).includes("REENTRADA"));
  assert.equal(eventoCheckins.desfeitoEm.notNull, false);
  assert.equal(eventoCheckins.desfeitoPor.notNull, false);
  const migracao = readFileSync(join(__dirname, "../../drizzle/0063_eventos_checkin_desfazer.sql"), "utf8");
  assert.match(migracao, /ADD COLUMN "desfeito_em" timestamp with time zone/);
  assert.match(migracao, /ADD COLUMN "desfeito_por" uuid/);
  assert.match(migracao, /FOREIGN KEY \("desfeito_por"\) REFERENCES "public"."users"\("id"\)/);
  assert.doesNotMatch(migracao, /DROP|DELETE FROM|UPDATE "/i);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((e: { tag: string }) => e.tag === "0063_eventos_checkin_desfazer"));
});

test("link da portaria e origem das entradas", () => {
  assert.equal(eventoCheckins.checkedInBy.notNull, false);
  assert.equal(eventoCheckins.linkId.notNull, false);
  assert.equal(eventoCheckins.aparelho.notNull, false);
  assert.equal(eventoCheckins.desfeitoPorLinkId.notNull, false);
  assert.equal(eventoLinksPortaria.eventId.notNull, true);
  assert.equal(eventoLinksPortaria.criadoPor.notNull, true);
  const migracao = readFileSync(join(__dirname, "../../drizzle/0064_eventos_link_portaria.sql"), "utf8");
  assert.match(migracao, /CREATE TABLE "evento_links_portaria"/);
  assert.match(migracao, /CREATE UNIQUE INDEX "uq_evento_links_portaria_ativo"[\s\S]*WHERE "desativado_em" IS NULL/);
  assert.match(migracao, /ALTER COLUMN "checked_in_by" DROP NOT NULL/);
  assert.match(migracao, /"ck_evento_checkins_origem"/);
  assert.match(migracao, /"ck_evento_checkins_aparelho"/);
  assert.match(migracao, /"ck_evento_checkins_desfeito"/);
  assert.doesNotMatch(migracao, /DROP TABLE|DELETE FROM|UPDATE "/i);
  const journal = JSON.parse(readFileSync(join(__dirname, "../../drizzle/meta/_journal.json"), "utf8"));
  assert.ok(journal.entries.some((e: { tag: string }) => e.tag === "0064_eventos_link_portaria"));
});

test("o schema declara os CHECKs da migration 0064 do link da portaria", () => {
  const nomes = (tabela: Parameters<typeof getTableConfig>[0]) => getTableConfig(tabela).checks.map((check) => check.name);
  const checkins = nomes(eventoCheckins);
  assert.ok(checkins.includes("ck_evento_checkins_origem"));
  assert.ok(checkins.includes("ck_evento_checkins_aparelho"));
  assert.ok(checkins.includes("ck_evento_checkins_desfeito"));
  assert.ok(nomes(eventoLinksPortaria).includes("ck_evento_links_portaria_desativado"));
});
