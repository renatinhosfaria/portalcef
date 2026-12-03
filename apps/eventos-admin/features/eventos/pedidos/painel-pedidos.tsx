"use client";

import { useEffect, useMemo, useState } from "react";
import type { PedidoAdminResumo } from "@essencia/shared/types";
import { listarPedidos } from "./api-pedidos";
import { CartaoPedido } from "./cartao-pedido";
import { filtrarPedidos, ordenarPedidos } from "./filtrar-pedidos";

export function PainelPedidos({ eventId }: { eventId: string }): React.JSX.Element {
  const [pedidos, setPedidos] = useState<PedidoAdminResumo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [falhou, setFalhou] = useState(false);
  const [busca, setBusca] = useState("");
  // Mudar o número força um novo carregamento (botão "Tentar de novo").
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    void listarPedidos(eventId)
      .then((resultado) => { if (ativo) { setPedidos(resultado); setFalhou(false); } })
      .catch(() => { if (ativo) setFalhou(true); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [eventId, tentativa]);

  const ordenados = useMemo(() => ordenarPedidos(pedidos), [pedidos]);
  const visiveis = useMemo(() => filtrarPedidos(ordenados, busca), [ordenados, busca]);

  function substituir(atualizado: PedidoAdminResumo): void {
    setPedidos((atuais) => atuais.map((atual) => (atual.id === atualizado.id ? atualizado : atual)));
  }

  if (carregando) return <p role="status">Carregando pedidos…</p>;
  if (falhou) {
    return (
      <div role="alert" className="space-y-3">
        <p>Não foi possível carregar os pedidos.</p>
        <button type="button" onClick={() => setTentativa((n) => n + 1)} className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 font-semibold text-slate-700">Tentar de novo</button>
      </div>
    );
  }

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-950">Pedidos</h1>
        <p className="mt-1 text-sm text-slate-600">{visiveis.length} de {pedidos.length} pedidos pagos</p>
      </header>
      <input
        type="search"
        aria-label="Buscar pedidos"
        placeholder="Buscar por nome, aluna, e-mail, telefone, pedido ou ingresso"
        value={busca}
        onChange={(event) => setBusca(event.target.value)}
        className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
      />
      {pedidos.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Nenhum pedido pago neste evento ainda.</p>
      ) : visiveis.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Nenhum pedido encontrado para «{busca}».</p>
      ) : (
        <div className="space-y-3">
          {visiveis.map((pedido) => <CartaoPedido key={pedido.id} eventId={eventId} pedido={pedido} aoAtualizar={substituir} />)}
        </div>
      )}
    </section>
  );
}
