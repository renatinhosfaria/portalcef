import { BadRequestException } from "@nestjs/common";
import type { ZodTypeAny, z } from "zod";

/** Valida um valor com o schema e devolve o dado já tratado; erro vira 400 `VALIDATION_ERROR`. */
export function validar<S extends ZodTypeAny>(schema: S, corpo: unknown): z.infer<S> {
  const parsed = schema.safeParse(corpo);
  if (!parsed.success) {
    throw new BadRequestException({ code: "VALIDATION_ERROR", message: "Dados inválidos", details: parsed.error.flatten() });
  }
  return parsed.data;
}
