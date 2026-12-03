import { BadRequestException, Body, Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import { corrigirContatoPedidoSchema } from "@essencia/shared/schemas";
import type { ZodTypeAny, z } from "zod";
import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ExactRoles, Roles } from "../../common/decorators/roles.decorator";
import { EVENTOS_ADMIN_ROLES } from "./eventos.constants";
import { EventosPedidosAdminService } from "./eventos-pedidos-admin.service";

function validar<S extends ZodTypeAny>(schema: S, corpo: unknown): z.infer<S> {
  const parsed = schema.safeParse(corpo);
  if (!parsed.success) {
    throw new BadRequestException({ code: "VALIDATION_ERROR", message: "Dados inválidos", details: parsed.error.flatten() });
  }
  return parsed.data;
}

/** Aba "Pedidos" do painel: pedidos pagos, voucher em PDF e correção de contato. */
@Controller("eventos/admin/:id")
@UseGuards(AuthGuard, RolesGuard)
@ExactRoles()
@Roles(...EVENTOS_ADMIN_ROLES)
export class EventosPedidosAdminController {
  constructor(private readonly service: EventosPedidosAdminService) {}

  @Get("pedidos")
  listar(@Param("id") id: string, @CurrentUser() actor: any) { return this.service.listar(id, actor); }

  @Get("pedidos/:orderId/voucher")
  voucher(@Param("id") id: string, @Param("orderId") orderId: string, @CurrentUser() actor: any) {
    return this.service.obterVoucher(id, orderId, actor);
  }

  @Patch("pedidos/:orderId/contato")
  async corrigirContato(@Param("id") id: string, @Param("orderId") orderId: string, @Body() body: unknown, @CurrentUser() actor: any) {
    return this.service.corrigirContato(id, orderId, validar(corrigirContatoPedidoSchema, body), actor);
  }
}
