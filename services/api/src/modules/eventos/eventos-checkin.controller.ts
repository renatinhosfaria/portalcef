import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { confirmarCheckinSchema, consultarCheckinSchema, reentradaCheckinSchema } from "@essencia/shared/schemas";
import { z } from "zod";
import { AuthGuard } from "../../common/guards/auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { ExactRoles, Roles } from "../../common/decorators/roles.decorator";
import { EVENTOS_ADMIN_ROLES } from "./eventos.constants";
import { EventosCheckinService } from "./eventos-checkin.service";
import { EventosLinkPortariaService } from "./eventos-link-portaria.service";
import { validar } from "./validar-corpo";

const uuidSchema = z.string().uuid();

/** Check-in na portaria: consulta do ingresso, confirmação, reentrada e desfazer. */
@Controller("eventos/admin/:id/check-in")
@UseGuards(AuthGuard, RolesGuard)
@ExactRoles()
@Roles(...EVENTOS_ADMIN_ROLES)
export class EventosCheckinController {
  constructor(private readonly service: EventosCheckinService, private readonly links: EventosLinkPortariaService) {}

  @Get("sessoes")
  sessoes(@Param("id") id: string, @CurrentUser() actor: any) { return this.service.sessoes(id, { tipo: "USUARIO", actor }); }

  @Post("consultar")
  @HttpCode(200)
  consultar(@Param("id") id: string, @Body() body: unknown, @CurrentUser() actor: any) {
    return this.service.consultar(id, validar(consultarCheckinSchema, body), { tipo: "USUARIO", actor });
  }

  @Post("confirmar")
  @HttpCode(200)
  confirmar(@Param("id") id: string, @Body() body: unknown, @CurrentUser() actor: any) {
    return this.service.confirmar(id, validar(confirmarCheckinSchema, body), { tipo: "USUARIO", actor });
  }

  @Post("reentrada")
  @HttpCode(200)
  reentrada(@Param("id") id: string, @Body() body: unknown, @CurrentUser() actor: any) {
    return this.service.reentrada(id, validar(reentradaCheckinSchema, body), { tipo: "USUARIO", actor });
  }

  @Post("entradas/:checkinId/desfazer")
  @HttpCode(200)
  desfazer(@Param("id") id: string, @Param("checkinId") checkinId: string, @CurrentUser() actor: any) {
    return this.service.desfazer(id, validar(uuidSchema, checkinId), { tipo: "USUARIO", actor });
  }

  @Get("minhas-entradas")
  minhasEntradas(@Param("id") id: string, @Query("sessaoId") sessaoId: string, @CurrentUser() actor: any) {
    return this.service.minhasEntradas(id, validar(uuidSchema, sessaoId), { tipo: "USUARIO", actor });
  }

  @Get("link")
  linkAtual(@Param("id") id: string, @CurrentUser() actor: any) { return this.links.atual(id, actor); }

  @Post("link")
  @HttpCode(200)
  linkGerar(@Param("id") id: string, @CurrentUser() actor: any) { return this.links.gerar(id, actor); }

  @Post("link/desativar")
  @HttpCode(200)
  linkDesativar(@Param("id") id: string, @CurrentUser() actor: any) { return this.links.desativar(id, actor); }
}
