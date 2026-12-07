"use client";

import { useCallback, useMemo, useState } from "react";

import { criarClientePortaria } from "./api-portaria";
import { obterAparelho } from "./aparelho-portaria";
import { TelaCheckIn } from "./tela-check-in";

export const MSG_LINK_ENCERRADO = "Este link não funciona mais. Peça o link novo à escola.";

export function TelaPortaria({ codigo }: { codigo: string }): React.JSX.Element {
  // O cliente precisa ser estável: os efeitos da TelaCheckIn dependem dele.
  const cliente = useMemo(() => criarClientePortaria(codigo, obterAparelho()), [codigo]);
  const [encerrado, setEncerrado] = useState(false);
  // Idempotente: pode ser chamado mais de uma vez (recargas em paralelo).
  const aoEncerrar = useCallback(() => setEncerrado(true), []);

  if (encerrado) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-6 text-center">
        <p className="max-w-sm text-lg font-medium">{MSG_LINK_ENCERRADO}</p>
      </main>
    );
  }

  return <TelaCheckIn modo="PORTARIA" cliente={cliente} onLinkEncerrado={aoEncerrar} />;
}
