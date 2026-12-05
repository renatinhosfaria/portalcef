import { hora, partesNoFuso } from "@essencia/shared/eventos/datas";
import type { SessaoCheckin } from "@essencia/shared/types";

const DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

function mesmoDia(a: Date, b: Date): boolean {
  const pa = partesNoFuso(a);
  const pb = partesNoFuso(b);
  return pa.day === pb.day && pa.month === pb.month && pa.year === pb.year;
}

/**
 * Sessão aberta ao entrar na tela: a única, ou a de hoje que ainda não terminou
 * (se todas as de hoje terminaram, a última). Sem sessão hoje, nenhuma é escolhida.
 */
export function escolherSessaoInicial(sessoes: SessaoCheckin[], agora: Date): string | null {
  if (sessoes.length === 1) return sessoes[0]!.id;

  const hoje = sessoes
    .filter((sessao) => mesmoDia(new Date(sessao.startsAt), agora))
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  if (hoje.length === 0) return null;

  const emAndamentoOuProxima = hoje.find((sessao) => new Date(sessao.endsAt) > agora);
  return (emAndamentoOuProxima ?? hoje[hoje.length - 1]!).id;
}

/** Ex.: "Domingo 06/12, 19h", sempre no fuso de São Paulo. */
export function formatarSessaoCurta(startsAt: string): string {
  const data = new Date(startsAt);
  const { weekday, day, month } = partesNoFuso(data);
  const dia = String(day).padStart(2, "0");
  const mes = String(month).padStart(2, "0");
  return `${DIAS_SEMANA[weekday]} ${dia}/${mes}, ${hora(data)}`;
}
