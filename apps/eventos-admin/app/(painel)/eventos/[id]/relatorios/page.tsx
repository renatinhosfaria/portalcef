import { PainelRelatorios } from "@/features/eventos/relatorios/painel-relatorios";

type Params = Promise<{ id: string }>;

export default async function RelatoriosPage({ params }: { params: Params }): Promise<React.JSX.Element> {
  const { id } = await params;
  return <PainelRelatorios eventId={id} />;
}
