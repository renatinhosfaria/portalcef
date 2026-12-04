import { Inject, Injectable, Logger, forwardRef } from "@nestjs/common";
import { and, desc, eq, eventoPagamentos, isNotNull, isNull, lt, or, sql, type Database } from "@essencia/db";
import { DatabaseService } from "../../common/database/database.service";
import { PaymentsService, type FinanceiroCobrancaStripe } from "../payments/payments.service";

export const LIMITE_TAXAS_POR_RODADA = 100;
export const ESPERA_APOS_ERRO_MS = 60 * 60 * 1000;
const LIMITE_MOTIVO_ERRO = 500;

export interface PagamentoSemTaxa {
  id: string;
  stripePaymentIntentId: string | null;
  stripeCheckoutSessionId: string | null;
}

export interface ResumoSincronizacaoTaxas {
  gravados: number;
  adiados: number;
  erros: number;
}

@Injectable()
export class EventosTaxasStripeService {
  private readonly logger = new Logger(EventosTaxasStripeService.name);

  constructor(
    private readonly database: DatabaseService,
    @Inject(forwardRef(() => PaymentsService)) private readonly payments: PaymentsService,
  ) {}

  private get db(): Database { return this.database.db; }

  async buscarPendentes(agora: Date, limite = LIMITE_TAXAS_POR_RODADA): Promise<PagamentoSemTaxa[]> {
    const tentarDepoisDe = new Date(agora.getTime() - ESPERA_APOS_ERRO_MS);
    return this.db
      .select({
        id: eventoPagamentos.id,
        stripePaymentIntentId: eventoPagamentos.stripePaymentIntentId,
        stripeCheckoutSessionId: eventoPagamentos.stripeCheckoutSessionId,
      })
      .from(eventoPagamentos)
      .where(and(
        eq(eventoPagamentos.status, "APROVADO"),
        isNull(eventoPagamentos.taxaSincronizadaEm),
        or(isNotNull(eventoPagamentos.stripePaymentIntentId), isNotNull(eventoPagamentos.stripeCheckoutSessionId)),
        or(isNull(eventoPagamentos.taxaTentativaEm), lt(eventoPagamentos.taxaTentativaEm, tentarDepoisDe)),
      ))
      .orderBy(desc(eventoPagamentos.processedAt))
      .limit(limite);
  }

  async gravarTaxa(pagamentoId: string, financeiro: FinanceiroCobrancaStripe, agora: Date): Promise<void> {
    await this.db
      .update(eventoPagamentos)
      .set({
        stripeChargeId: financeiro.chargeId,
        stripePaymentIntentId: sql`COALESCE(${eventoPagamentos.stripePaymentIntentId}, ${financeiro.paymentIntentId})`,
        taxaStripeCents: financeiro.taxaCents,
        liquidoStripeCents: financeiro.liquidoCents,
        // O webhook de estorno pode ter chegado antes: nunca diminui o que já foi registrado.
        estornadoCents: sql`GREATEST(${eventoPagamentos.estornadoCents}, ${financeiro.estornadoCents})`,
        taxaSincronizadaEm: agora,
        taxaTentativaEm: null,
        taxaErro: null,
        updatedAt: agora,
      })
      .where(eq(eventoPagamentos.id, pagamentoId));
  }

  async gravarFalha(pagamentoId: string, motivo: string, agora: Date): Promise<void> {
    const motivoGravado = motivo.slice(0, LIMITE_MOTIVO_ERRO);
    await this.db
      .update(eventoPagamentos)
      .set({ taxaTentativaEm: agora, taxaErro: motivoGravado })
      .where(eq(eventoPagamentos.id, pagamentoId));
    // Sem este aviso, um pagamento que falha sempre ficaria com o líquido provisório sem deixar rastro.
    this.logger.warn(`Falha ao sincronizar a taxa do pagamento ${pagamentoId}: ${motivoGravado}`);
  }

  async sincronizar(agora = new Date()): Promise<ResumoSincronizacaoTaxas> {
    const resumo: ResumoSincronizacaoTaxas = { gravados: 0, adiados: 0, erros: 0 };
    const pendentes = await this.buscarPendentes(agora);

    // Em sequência, de propósito: não pressiona a API do Stripe.
    for (const pagamento of pendentes) {
      try {
        const financeiro = await this.payments.obterFinanceiroCobranca({
          paymentIntentId: pagamento.stripePaymentIntentId,
          checkoutSessionId: pagamento.stripeCheckoutSessionId,
        });
        if (!financeiro) {
          resumo.adiados += 1;
        } else if (financeiro.moeda.toLowerCase() !== "brl") {
          await this.gravarFalha(pagamento.id, `Moeda inesperada: ${financeiro.moeda}`, agora);
          resumo.erros += 1;
        } else {
          await this.gravarTaxa(pagamento.id, financeiro, agora);
          resumo.gravados += 1;
        }
      } catch (erro) {
        await this.gravarFalha(pagamento.id, erro instanceof Error ? erro.message : String(erro), agora);
        resumo.erros += 1;
      }
    }
    return resumo;
  }
}
