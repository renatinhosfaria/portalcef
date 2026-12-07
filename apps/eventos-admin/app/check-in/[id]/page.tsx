import { CheckInPainel } from "@/features/eventos/check-in/check-in-painel";

type Params = Promise<{ id: string }>;

export default async function CheckInPage({ params }: { params: Params }): Promise<React.JSX.Element> {
  const { id } = await params;
  return <CheckInPainel eventId={id} />;
}
