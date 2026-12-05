import { z } from "zod";
import { CLASSIFICACOES_ETARIAS } from "../eventos/ingresso";

export const eventoStatusSchema = z.enum(["RASCUNHO","REVISAO","PUBLICADO","PAUSADO","ENCERRADO","CANCELADO","ARQUIVADO"]);
export const eventoSessaoStatusSchema = z.enum(["RASCUNHO","PUBLICADA","ESGOTADA","ENCERRADA","CANCELADA"]);
export const eventoParticipanteTipoSchema = z.enum(["ALUNO","CONVIDADO"]);
export const politicaPublicaTipoSchema = z.enum(["PRIVACIDADE","COMPRA","CANCELAMENTO_REEMBOLSO","ACESSIBILIDADE","CONTATO"]);
export const compradorPublicoSchema = z.object({ name: z.string().trim().min(2).max(200), email: z.string().trim().email().max(320), phone: z.string().trim().min(8).max(30) }).strict();
export const reservaPublicaSchema = z.object({ sessionId: z.string().uuid(), seats: z.array(z.object({ seatId: z.string().uuid(), ticketTypeId: z.string().uuid(), participantIndex: z.number().int().nonnegative(), pacoteId: z.string().uuid().optional() }).strict()).min(1), buyer: compradorPublicoSchema.optional(), idempotencyKey: z.string().trim().min(8).max(180) }).strict();
const vazioParaUndefined = (valor: unknown) => (typeof valor === "string" && valor.trim() === "" ? undefined : valor);
export const emitirCortesiasSchema = z.object({
  sessionId: z.string().uuid(),
  chave: z.string().min(8).max(100),
  grupo: z.string().trim().min(2).max(200),
  motivo: z.string().trim().min(3).max(500),
  contatoEmail: z.preprocess(vazioParaUndefined, z.string().trim().email().max(320).optional()),
  contatoTelefone: z.preprocess(vazioParaUndefined, z.string().trim().max(30).optional()),
  assentos: z.array(z.object({
    inventorySeatId: z.string().uuid(),
    nome: z.preprocess(vazioParaUndefined, z.string().trim().max(200).optional()),
  }).strict()).min(1).max(50),
}).strict().superRefine((value, context) => {
  const vistos = new Set<string>();
  value.assentos.forEach((assento, indice) => {
    if (vistos.has(assento.inventorySeatId)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["assentos", indice, "inventorySeatId"], message: "Assento repetido no lote" });
    }
    vistos.add(assento.inventorySeatId);
  });
});
const nomeAlunaSchema = z.string().trim().min(1).max(200);
export const juntarAlunasSchema = z.object({ destino: nomeAlunaSchema, origens: z.array(nomeAlunaSchema).min(1).max(50) }).strict();
export const separarAlunaSchema = z.object({ chave: nomeAlunaSchema }).strict();
export const cancelarCortesiaSchema = z.object({ motivo: z.string().trim().min(3).max(500) }).strict();
export const finalizarPedidoSchema = z.object({ buyer: compradorPublicoSchema, participants: z.array(z.object({ participantIndex: z.number().int().nonnegative(), fullName: z.string().trim().min(2).max(200), type: eventoParticipanteTipoSchema, studentName: z.string().trim().min(2).max(200), email: z.string().email().optional(), phone: z.string().max(30).optional() })).min(1), acceptances: z.array(z.object({ type: politicaPublicaTipoSchema, version: z.number().int().positive() })).length(5), idempotencyKey: z.string().trim().min(8).max(180) }).strict();
export const pagamentoEmbutidoSchema = z.object({ returnUrl: z.string().url().refine((v) => v.startsWith("https://")), idempotencyKey: z.string().trim().min(8).max(180) }).strict();
export const meusIngressosSchema = z.union([
  z.object({ orderNumber: z.string().trim().min(6).max(32), email: z.string().trim().email() }).strict(),
  z.object({ email: z.string().trim().email(), phone: z.string().trim().min(8).max(30) }).strict(),
]);

export const tipoIngressoAdminSchema = z.object({ id: z.string().uuid().optional(), lugaresPorPacote: z.number().int().positive().optional(), name: z.string().min(1).max(160), description: z.string().optional().nullable(), priceCents: z.number().int().nonnegative(), eligibility: z.string().optional().nullable(), maxPerOrder: z.number().int().positive().optional().nullable(), salesLot: z.string().max(100).optional().nullable(), rules: z.record(z.string(), z.unknown()).optional().nullable() });
export type TipoIngressoAdminInput = z.infer<typeof tipoIngressoAdminSchema>;

const date = z.coerce.date();
export const criarEventoSchema = z.object({
  schoolId: z.string().uuid(), slug: z.string().min(2).max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().min(1).max(240), summary: z.string().max(500).optional(), description: z.string().min(1),
  imageUrl: z.string().url().optional().nullable(), category: z.string().max(120).optional(),
  plannedPublicationAt: date.optional().nullable(), publishImmediately: z.boolean().default(false),
  defaultLocationId: z.string().uuid().optional().nullable(),
  cancellationPolicy: z.string().min(1), contactEmail: z.string().email(), contactPhone: z.string().max(30).optional().nullable(),
  ticketTypes: z.array(tipoIngressoAdminSchema.omit({ id: true }).extend({ lugaresPorPacote: z.number().int().positive().default(1) })).default([]),
  policies: z.array(z.object({ type: z.enum(["PRIVACIDADE","COMPRA","CANCELAMENTO_REEMBOLSO","ACESSIBILIDADE","CONTATO"]), content: z.string().min(1), version: z.number().int().positive().optional() })).default([]),
  sessions: z.array(z.object({ startsAt: date, endsAt: date, capacity: z.number().int().positive(), locationId: z.string().uuid().optional().nullable(), salesStartsAt: date.optional().nullable(), salesEndsAt: date.optional().nullable(), status: eventoSessaoStatusSchema.optional() }).strict()).default([]),
});
export const atualizarEventoSchema = criarEventoSchema.partial().omit({schoolId: true, publishImmediately: true}).extend({ publishImmediately: z.boolean().optional(), updatedAt: date.optional(), expectedUpdatedAt: date.optional() });
export const criarRascunhoSchema = z.object({ title: z.string().trim().min(1).max(240) }).strict();
export const atualizarRascunhoSchema = atualizarEventoSchema;
export const localEventoSchema = z.object({
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1),
  room: z.string().trim().max(160).nullable().optional(),
  instructions: z.string().trim().nullable().optional(),
  accessibility: z.string().trim().nullable().optional(),
}).strict();
export const atualizarLocalEventoSchema = localEventoSchema.partial().extend({ expectedUpdatedAt: date.optional() }).strict();
export const classificacaoEtariaSchema = z.enum(CLASSIFICACOES_ETARIAS);
/** A classificação é informativa: pode mudar mesmo com o evento publicado e com vendas. */
export const atualizarClassificacaoEtariaSchema = z.object({ classificacaoEtaria: classificacaoEtariaSchema.nullable(), expectedUpdatedAt: date.optional() }).strict();
export type AtualizarClassificacaoEtariaInput = z.infer<typeof atualizarClassificacaoEtariaSchema>;
export const atualizarLocalPadraoEventoSchema = z.object({ defaultLocationId: z.string().uuid().nullable(), expectedUpdatedAt: date.optional() }).strict();
export const criarSessaoSchema = z.object({ startsAt: date, endsAt: date, capacity: z.number().int().positive(), locationId: z.string().uuid().optional().nullable(), salesStartsAt: date.optional().nullable(), salesEndsAt: date.optional().nullable(), status: eventoSessaoStatusSchema.optional() }).strict();
export const politicaSchema = z.object({ type: z.enum(["PRIVACIDADE","COMPRA","CANCELAMENTO_REEMBOLSO","ACESSIBILIDADE","CONTATO"]), content: z.string().min(1), version: z.number().int().positive().optional() });
export const eventoListQuerySchema = z.object({ status: eventoStatusSchema.optional(), search: z.string().max(120).optional() });
export const criarEventoInputSchema = criarEventoSchema;
export type CriarEventoInput = z.infer<typeof criarEventoSchema>;
export type AtualizarEventoInput = z.infer<typeof atualizarEventoSchema>;
export type CriarRascunhoInput = z.infer<typeof criarRascunhoSchema>;
export type AtualizarRascunhoInput = z.infer<typeof atualizarRascunhoSchema>;
export type LocalEventoInput = z.infer<typeof localEventoSchema>;
export type AtualizarLocalEventoInput = z.infer<typeof atualizarLocalEventoSchema>;
export type AtualizarLocalPadraoEventoInput = z.infer<typeof atualizarLocalPadraoEventoSchema>;
export type CriarSessaoInput = z.infer<typeof criarSessaoSchema>;
export type EventoListQuery = z.infer<typeof eventoListQuerySchema>;
export type ReservaPublicaInput = z.infer<typeof reservaPublicaSchema>;
export type FinalizarPedidoInput = z.infer<typeof finalizarPedidoSchema>;
export type PagamentoEmbutidoInput = z.infer<typeof pagamentoEmbutidoSchema>;
export type MeusIngressosInput = z.infer<typeof meusIngressosSchema>;
export type EmitirCortesiasInput = z.infer<typeof emitirCortesiasSchema>;
export type CancelarCortesiaInput = z.infer<typeof cancelarCortesiaSchema>;
export type JuntarAlunasInput = z.infer<typeof juntarAlunasSchema>;
export type SepararAlunaInput = z.infer<typeof separarAlunaSchema>;

export const corrigirContatoPedidoSchema = z.object({
  email: z.string().trim().email().max(320),
  phone: z.string().trim().min(8).max(30),
  motivo: z.string().trim().min(3).max(500),
}).strict();
export type CorrigirContatoPedidoInput = z.infer<typeof corrigirContatoPedidoSchema>;

export const consultarCheckinSchema = z.object({
  sessaoId: z.string().uuid(),
  qr: z.string().trim().min(1).max(2000).optional(),
  numero: z.string().trim().min(1).max(20).optional(),
}).strict().refine((valor) => (valor.qr !== undefined) !== (valor.numero !== undefined), {
  message: "Informe exatamente um entre qr e numero",
});
export const confirmarCheckinSchema = z.object({
  sessaoId: z.string().uuid(),
  ingressoId: z.string().uuid(),
}).strict();
export const reentradaCheckinSchema = z.object({
  sessaoId: z.string().uuid(),
  ingressoId: z.string().uuid(),
  motivo: z.string().trim().min(3).max(200),
}).strict();
export type ConsultarCheckinInput = z.infer<typeof consultarCheckinSchema>;
export type ConfirmarCheckinInput = z.infer<typeof confirmarCheckinSchema>;
export type ReentradaCheckinInput = z.infer<typeof reentradaCheckinSchema>;

export const criarCupomSchema = z.object({
  id: z.string().uuid().optional(), version: z.number().int().positive().optional(),
  code: z.string().trim().min(1).max(80), name: z.string().trim().max(200).nullable().optional(),
  pricingType: z.enum(["PERCENTUAL", "VALOR_FIXO"]), discountPercent: z.number().int().min(1).max(100).nullable().optional(), discountCents: z.number().int().nonnegative().nullable().optional(),
  startsAt: date.nullable().optional(), endsAt: date.nullable().optional(), usageLimit: z.number().int().positive().nullable().optional(), usageLimitPerBuyer: z.number().int().positive().nullable().optional(), active: z.boolean().optional(),
}).strict().superRefine((value, context) => {
  if (value.endsAt && value.startsAt && value.endsAt <= value.startsAt) context.addIssue({ code: z.ZodIssueCode.custom, path: ["endsAt"], message: "O fim deve ser posterior ao início" });
  if (value.pricingType === "PERCENTUAL" && (value.discountPercent === null || value.discountPercent === undefined)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["discountPercent"], message: "Informe o percentual do cupom" });
  if (value.pricingType === "VALOR_FIXO" && (value.discountCents === null || value.discountCents === undefined)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["discountCents"], message: "Informe o valor do cupom" });
});
export const atualizarCupomSchema = criarCupomSchema;
export const aplicarCupomSchema = z.object({ code: z.string().trim().max(80) }).strict();
export type CriarCupomInput = z.infer<typeof criarCupomSchema>;
export type AtualizarCupomInput = z.infer<typeof atualizarCupomSchema>;
export type AplicarCupomInput = z.infer<typeof aplicarCupomSchema>;
