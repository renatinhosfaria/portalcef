import type { Metadata } from "next";

import { TelaPortaria } from "@/features/eventos/check-in/tela-portaria";

export const metadata: Metadata = {
  title: "Check-in | Essência",
  description: "Check-in na portaria do evento.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Params = Promise<{ codigo: string }>;

export default async function PortariaPage({ params }: { params: Params }): Promise<React.JSX.Element> {
  const { codigo } = await params;
  return <TelaPortaria codigo={codigo} />;
}
