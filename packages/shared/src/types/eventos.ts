import type { ClassificacaoEtaria } from "../eventos/ingresso";

export type EvidenciaPacote = { id: string; lugaresPorPacote: number; precoPacoteCentavos: number; versaoTipo: number; nomeTipo: string };
export type EventoStatus = "RASCUNHO" | "REVISAO" | "PUBLICADO" | "PAUSADO" | "ENCERRADO" | "CANCELADO" | "ARQUIVADO";
export interface EventoActor { userId: string; role: string; schoolId?: string | null; }
export interface EventoResumo { id: string; schoolId: string; slug: string; title: string; status: EventoStatus; publishedAt: Date | null; plannedPublicationAt: Date | null; slugSuggestion?: string; }
export interface PublicEventCard { id: string; slug: string; title: string; summary: string | null; imageUrl: string | null; category: string | null; startsAt: Date | null; locationName: string | null; fromPriceCents: number | null; availability: "available" | "sold_out" | "unavailable"; }
export interface PublicEventDetail extends PublicEventCard { description: string | null; contactEmail: string | null; contactPhone: string | null; cancellationPolicy: string | null; }
export interface PublicEventTicketType { lugaresPorPacote?: number; id: string; name: string; description: string | null; priceCents: number; maxPerOrder: number | null; eligibility: string | null; }
export interface PublicEventSession { id: string; startsAt: Date; endsAt: Date; status: "PUBLICADA"; capacity: number; location: { name: string; address: string; room: string | null; instructions: string | null; accessibility: string | null } | null; mapId: string | null; salesStartsAt: Date | null; salesEndsAt: Date | null; availability: "available" | "sold_out" | "unavailable"; ticketTypes: PublicEventTicketType[]; offers: OfertaPrecoPublica[]; }
export interface OfertaPrecoPublica { id: string; version: number; name: string; minQuantity: number; maxQuantity: number | null; discountPercent: number | null; }
export interface PublicSeat { id: string; sessionId: string; rowLabel: string; seatNumber: string; x: number; y: number; width: number; height: number; category: string | null; accessible: boolean; state: "available" | "reserved" | "sold" | "blocked"; rotacao?: number; }
export interface PublicMap { sessionId: string; mapId: string; seats: PublicSeat[]; layout?: PublicMapLayout | null; }
export interface PoliticaPublica { type: "PRIVACIDADE" | "COMPRA" | "CANCELAMENTO_REEMBOLSO" | "ACESSIBILIDADE" | "CONTATO"; version: number; content: string; }
export interface ReservaPublicaResult { reservationId: string; orderNumber: string; expiresAt: Date; subtotalCents: number; offerDiscountCents: number; couponDiscountCents: number; discountCents: number; totalCents: number; appliedOffer: OfertaPrecoPublica | null; appliedCoupon: import("../eventos/cupons").CupomAplicado | null; items: Array<{ pacote?: EvidenciaPacote | null; seatId: string; ticketTypeId: string; unitPriceCents: number; totalPriceCents: number }>; }
export interface PedidoPublicoResult { orderNumber: string; status: string; eventTitle: string; eventSlug: string; sessionId: string; expiresAt: Date | null; session: { startsAt: Date; endsAt: Date }; subtotalCents: number; offerDiscountCents: number; couponDiscountCents: number; discountCents: number; totalCents: number; appliedOffer: OfertaPrecoPublica | null; appliedCoupon: import("../eventos/cupons").CupomAplicado | null; items: ItemPedidoPublico[]; }
export type ConsultaPedidoPublica = PedidoPublicoResult;

export interface PedidoComIngressos extends PedidoPublicoResult {
  buyerName: string | null;
  event: { title: string; slug: string; imageUrl: string | null; locationName: string | null; classificacaoEtaria: ClassificacaoEtaria | null };
  tickets: IngressoPublico[];
}

export interface FinalizacaoPublicaResult { pedido: PedidoPublicoResult; acesso: string; pagamentoNecessario: boolean; }

export type ProntidaoState = "BLOQUEADOR" | "AVISO" | "OK";
export interface ProntidaoItem { key: string; label: string; state: ProntidaoState; href?: string; message?: string; }
export interface EventoProntidao { eventId: string; status: EventoStatus; progress: number; items: ProntidaoItem[]; }

export interface PublicMapLayout {
  largura: number;
  altura: number;
  rotulos: Array<{ fileira: string; x: number; y: number }>;
  elementos: Array<{ tipo: "PALCO" | "ENTRADA" | "SAIDA"; texto: string; x: number; y: number }>;
}

export interface ItemPedidoPublico {
  pacote?: EvidenciaPacote | null;
  seatId: string;
  ticketTypeId: string;
  participantIndex?: number;
  unitPriceCents: number;
  totalPriceCents: number;
  rowLabel: string;
  seatNumber: string;
  ticketTypeName: string;
}

export interface IngressoPublico {
  numero: string;
  qrPayload: string;
  rowLabel: string;
  seatNumber: string;
  ticketTypeName: string;
  participantName: string;
  status: string;
  /** Valor pago por este lugar, já com descontos e rateio de pacote. */
  priceCents: number;
}

export interface PagamentoEmbutidoResult { clientSecret: string; expiresAt: Date; orderNumber: string; }

export interface MeusIngressosResult {
  pedidos: Array<{ orderNumber: string; eventTitle: string; sessionStartsAt: Date; acesso: string }>;
}

export type CortesiaSituacao = "ATIVA" | "USADA" | "CANCELADA";

export interface CortesiaResumo {
  orderId: string;
  orderNumber: string;
  session: { id: string; startsAt: Date };
  rowLabel: string;
  seatNumber: string;
  participantName: string;
  grupo: string;
  motivo: string;
  numero: string;
  situacao: CortesiaSituacao;
  emitidaPor: string;
  emitidaEm: Date;
  canceladaEm: Date | null;
}

export interface IngressoDaAluna {
  numero: string;
  participantName: string;
  /** Nome da aluna como o comprador digitou. */
  studentName: string;
  buyerName: string;
  orderNumber: string;
  rowLabel: string;
  seatNumber: string;
  sessionStartsAt: Date;
}

export interface IngressoPedidoAdmin {
  numero: string;
  participantName: string;
  /** Nome da aluna como o comprador digitou. */
  studentName: string | null;
  rowLabel: string;
  seatNumber: string;
  ticketTypeName: string;
  /** EMITIDO ou USADO. */
  status: string;
}

export interface PedidoAdminResumo {
  id: string;
  orderNumber: string;
  status: "CONFIRMADO" | "USADO";
  sessionId: string;
  sessionStartsAt: Date;
  buyerName: string | null;
  buyerEmail: string | null;
  buyerPhone: string | null;
  totalCents: number;
  confirmedAt: Date | null;
  ingressos: IngressoPedidoAdmin[];
}

export interface AlunaConvidados {
  /** Nome normalizado; identifica a aluna nas ações de juntar e separar. */
  chave: string;
  nome: string;
  total: number;
  grafias: Array<{ chave: string; nome: string; total: number; juntada: boolean }>;
  ingressos: IngressoDaAluna[];
}

export interface ConvidadosPorAluna {
  alunas: AlunaConvidados[];
  /** Ingressos pagos em que a aluna não foi informada. */
  semAluna: number;
  totalPagantes: number;
}

export interface ConflitoAssentoCortesia {
  inventorySeatId: string;
  rowLabel: string;
  seatNumber: string;
  motivo: "VENDIDO" | "RESERVADO" | "BLOQUEADO" | "OUTRA_SESSAO" | "INEXISTENTE";
}

/** Mapa da sessão para o painel: `inventarioPorAssento` leva seat.id → inventorySeatId. */
export interface MapaAdminSessao extends PublicMap { inventarioPorAssento: Record<string, string>; }

export type { TipoPrecoCupom, CupomPreco, CupomAdmin, CupomAplicado } from "../eventos/cupons";

export interface CabecalhoRelatorioEvento {
  eventId: string;
  titulo: string;
  geradoEm: string; // ISO 8601
}

export interface RelatorioVendasEvento extends CabecalhoRelatorioEvento {
  resumo: {
    pedidosPagos: number;
    ingressosVendidos: number;
    cortesias: number;
    lugaresAVenda: number;
    lugaresLivres: number;
    ocupacao: number; // 0 a 1
    entraram: number;
    presenca: number; // 0 a 1
  };
  sessoes: Array<{
    sessionId: string;
    startsAt: string;
    lugaresAVenda: number;
    vendidos: number;
    cortesias: number;
    bloqueados: number;
    emReserva: number;
    livres: number;
    ocupacao: number;
    entraram: number;
    presenca: number; // 0 a 1
  }>;
  tiposIngresso: Array<{
    ticketTypeId: string;
    nome: string;
    lugaresPorPacote: number;
    ingressos: number;
    pacotes: number | null;
    valorPagoCents: number;
  }>;
  cupons: Array<{
    cupomId: string;
    codigo: string;
    nome: string | null;
    pedidos: number;
    ingressos: number;
    descontoCents: number;
  }>;
  descontoQuantidadeAntigo: { pedidos: number; descontoCents: number } | null;
}

export type FormaPagamentoRelatorio = "PIX" | "CARTAO" | "SEM_COBRANCA" | "SEM_PAGAMENTO_REGISTRADO";

export interface ValoresFinanceirosRelatorio {
  receitaCents: number;
  taxasCents: number;
  estornosCents: number;
  liquidoCents: number;
}

export interface RelatorioFinanceiroEvento extends CabecalhoRelatorioEvento {
  resumo: ValoresFinanceirosRelatorio & {
    valorTabelaCents: number;
    descontoQuantidadeCents: number;
    descontoCuponsCents: number;
    liquidoProvisorio: boolean;
  };
  formasPagamento: Array<ValoresFinanceirosRelatorio & { forma: FormaPagamentoRelatorio; pedidos: number }>;
  sessoes: Array<ValoresFinanceirosRelatorio & { sessionId: string; startsAt: string }>;
  avisos: {
    taxaEmApuracao: { pagamentos: number; receitaCents: number } | null;
    estornadosComIngressosValidos: Array<{
      orderNumber: string;
      sessionStartsAt: string;
      estornadoCents: number;
    }>;
  };
}

export type SituacaoCheckin = "VALIDO" | "JA_UTILIZADO" | "OUTRA_SESSAO" | "CANCELADO" | "ESTORNADO" | "NAO_ENCONTRADO";
export type MotivoNaoEncontradoCheckin = "QR_INVALIDO" | "NUMERO_INEXISTENTE" | "OUTRO_EVENTO";

export interface CartaoCheckin {
  situacao: SituacaoCheckin;
  motivoNaoEncontrado?: MotivoNaoEncontradoCheckin;
  ingresso?: {
    id: string;
    numero: string;
    participantName: string;
    studentName: string | null;
    rowLabel: string;
    seatNumber: string;
    ticketTypeName: string; // "Cortesia" quando origin = CORTESIA
    orderNumber: string;
  };
  sessaoDoIngresso?: { id: string; startsAt: string }; // só em OUTRA_SESSAO
  ultimaEntrada?: { em: string; porNome: string; tipo: "VALIDO" | "REENTRADA" }; // só em JA_UTILIZADO
  estornoParcialCents?: number;
}

export interface ContagemCheckin {
  entraram: number;
  total: number;
}

export interface SessaoCheckin {
  id: string;
  startsAt: string;
  endsAt: string;
  status: string;
  entraram: number;
  total: number;
}

/** Link avulso da portaria, sem login. */
export interface LinkPortaria {
  codigo: string;
  criadoEm: string;
  criadoPorNome: string;
  validoAte: string | null;
  vencido: boolean;
}

export interface RespostaLinkPortaria {
  link: LinkPortaria | null;
}

export interface SessoesCheckin {
  evento: { id: string; nome: string };
  sessoes: SessaoCheckin[];
}

export interface RespostaEntradaCheckin {
  checkinId: string;
  cartao: CartaoCheckin;
  contagem: ContagemCheckin;
}

export interface EntradaCheckinResumo {
  id: string;
  tipo: "VALIDO" | "REENTRADA";
  em: string;
  numero: string;
  participantName: string;
  rowLabel: string;
  seatNumber: string;
}
