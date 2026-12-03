import { PainelPedidos } from "@/features/eventos/pedidos/painel-pedidos";

type Params = Promise<{ id: string }>;

export default async function PedidosPage({ params }: { params: Params }): Promise<React.JSX.Element> {
  const { id } = await params;
  return <PainelPedidos eventId={id} />;
}
