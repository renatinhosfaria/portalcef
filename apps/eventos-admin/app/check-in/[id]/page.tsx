import { TelaCheckIn } from "@/features/eventos/check-in/tela-check-in";

type Params = Promise<{ id: string }>;

export default async function CheckInPage({ params }: { params: Params }): Promise<React.JSX.Element> {
  const { id } = await params;
  return <TelaCheckIn eventId={id} />;
}
