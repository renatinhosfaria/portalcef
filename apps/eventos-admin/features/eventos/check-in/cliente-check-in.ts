import type { ConfirmarCheckinInput, ConsultarCheckinInput, ReentradaCheckinInput } from "@essencia/shared/schemas";
import type { CartaoCheckin, ContagemCheckin, EntradaCheckinResumo, RespostaEntradaCheckin, SessoesCheckin } from "@essencia/shared/types";
import {
  confirmarEntrada,
  consultarIngresso,
  desfazerEntrada,
  liberarReentrada,
  listarMinhasEntradas,
  listarSessoesCheckin,
} from "./api-check-in";

/** O que a tela do check-in usa para falar com a API: o painel (com login) e a portaria (com link) implementam o mesmo contrato. */
export interface ClienteCheckin {
  listarSessoes(): Promise<SessoesCheckin>;
  consultar(input: ConsultarCheckinInput): Promise<CartaoCheckin>;
  confirmar(input: ConfirmarCheckinInput): Promise<RespostaEntradaCheckin>;
  reentrada(input: ReentradaCheckinInput): Promise<RespostaEntradaCheckin>;
  desfazer(checkinId: string): Promise<{ contagem: ContagemCheckin }>;
  ultimasEntradas(sessaoId: string): Promise<EntradaCheckinResumo[]>;
}

export function criarClientePainel(eventId: string): ClienteCheckin {
  return {
    listarSessoes: () => listarSessoesCheckin(eventId),
    consultar: (input) => consultarIngresso(eventId, input),
    confirmar: (input) => confirmarEntrada(eventId, input),
    reentrada: (input) => liberarReentrada(eventId, input),
    desfazer: (checkinId) => desfazerEntrada(eventId, checkinId),
    ultimasEntradas: (sessaoId) => listarMinhasEntradas(eventId, sessaoId),
  };
}
