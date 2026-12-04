import { Controller, Get, Param, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ExactRoles, Roles } from "../../common/decorators/roles.decorator";
import { EVENTOS_ADMIN_ROLES } from "./eventos.constants";
import { EventosRelatoriosService } from "./eventos-relatorios.service";

/** Relatórios de vendas e financeiro do evento, para o painel administrativo. */
@Controller("eventos/admin/:id/relatorios")
@UseGuards(AuthGuard, RolesGuard)
@ExactRoles()
@Roles(...EVENTOS_ADMIN_ROLES)
export class EventosRelatoriosController {
  constructor(private readonly service: EventosRelatoriosService) {}

  @Get("vendas")
  vendas(@Param("id") id: string, @CurrentUser() actor: any) { return this.service.vendas(id, actor); }

  @Get("financeiro")
  financeiro(@Param("id") id: string, @CurrentUser() actor: any) { return this.service.financeiro(id, actor); }
}
