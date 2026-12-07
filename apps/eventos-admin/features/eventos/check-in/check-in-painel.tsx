"use client";

import { useMemo } from "react";
import { criarClientePainel } from "./cliente-check-in";
import { TelaCheckIn } from "./tela-check-in";

/** Tela de check-in do painel (com login): o cliente fica estável enquanto o evento não muda. */
export function CheckInPainel({ eventId }: { eventId: string }) {
  const cliente = useMemo(() => criarClientePainel(eventId), [eventId]);
  return <TelaCheckIn modo="PAINEL" cliente={cliente} eventId={eventId} />;
}
