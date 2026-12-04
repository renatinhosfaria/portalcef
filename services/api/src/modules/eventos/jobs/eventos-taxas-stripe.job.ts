import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { EventosTaxasStripeService, type ResumoSincronizacaoTaxas } from "../eventos-taxas-stripe.service";

@Injectable()
export class EventosTaxasStripeJob {
  private readonly logger = new Logger(EventosTaxasStripeJob.name);
  private emExecucao = false;

  constructor(private readonly taxas: EventosTaxasStripeService) {}

  @Cron("*/5 * * * *")
  async sincronizarTaxas(agora = new Date()): Promise<ResumoSincronizacaoTaxas | null> {
    if (this.emExecucao) return null;
    this.emExecucao = true;
    try {
      const resumo = await this.taxas.sincronizar(agora);
      if (resumo.gravados + resumo.adiados + resumo.erros > 0) {
        this.logger.log(`Taxas do Stripe: ${resumo.gravados} gravadas, ${resumo.adiados} adiadas, ${resumo.erros} com erro`);
      }
      return resumo;
    } catch (erro) {
      this.logger.error("Falha ao sincronizar as taxas do Stripe", erro instanceof Error ? erro.stack : String(erro));
      return null;
    } finally {
      this.emExecucao = false;
    }
  }
}
