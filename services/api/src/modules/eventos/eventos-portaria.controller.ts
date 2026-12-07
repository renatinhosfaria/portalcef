import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { confirmarCheckinSchema, consultarCheckinSchema, reentradaCheckinSchema } from "@essencia/shared/schemas";
import { z } from "zod";
import { Public } from "../../common/decorators/public.decorator";
import { UsarIpRealDoProxy } from "../../common/guards/throttler-ip-real.guard";
import { EventosCheckinService, OperadorCheckin } from "./eventos-checkin.service";
import { EventosLinkPortariaService } from "./eventos-link-portaria.service";
import { validar } from "./validar-corpo";

const uuidSchema = z.string().uuid();
const aparelhoSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

/** Check-in na portaria por link avulso, sem login: o código vai no cabeçalho `x-portaria-codigo`. */
@Controller("eventos/portaria/check-in")
@Public()
@UsarIpRealDoProxy()
export class EventosPortariaController {
  constructor(
    private readonly links: EventosLinkPortariaService,
    private readonly checkin: EventosCheckinService,
  ) {}

  /** Resolve o link primeiro, para um link vencido sempre responder "encerrado"; só então valida o aparelho. */
  private async operador(codigo: string | undefined, aparelho: string | undefined): Promise<{ eventId: string; operador: OperadorCheckin }> {
    const { linkId, eventId } = await this.links.resolver(codigo);
    return { eventId, operador: { tipo: "LINK", linkId, aparelho: validar(aparelhoSchema, aparelho) } };
  }

  @Get("sessoes")
  @Throttle({ strict: { limit: 300, ttl: 60000 } })
  async sessoes(@Headers("x-portaria-codigo") codigo: string | undefined, @Headers("x-portaria-aparelho") aparelho: string | undefined) {
    const { eventId, operador } = await this.operador(codigo, aparelho);
    return this.checkin.sessoes(eventId, operador);
  }

  @Post("consultar")
  @HttpCode(200)
  @Throttle({ strict: { limit: 300, ttl: 60000 } })
  async consultar(@Body() body: unknown, @Headers("x-portaria-codigo") codigo: string | undefined, @Headers("x-portaria-aparelho") aparelho: string | undefined) {
    const { eventId, operador } = await this.operador(codigo, aparelho);
    return this.checkin.consultar(eventId, validar(consultarCheckinSchema, body), operador);
  }

  @Post("confirmar")
  @HttpCode(200)
  @Throttle({ strict: { limit: 300, ttl: 60000 } })
  async confirmar(@Body() body: unknown, @Headers("x-portaria-codigo") codigo: string | undefined, @Headers("x-portaria-aparelho") aparelho: string | undefined) {
    const { eventId, operador } = await this.operador(codigo, aparelho);
    return this.checkin.confirmar(eventId, validar(confirmarCheckinSchema, body), operador);
  }

  @Post("reentrada")
  @HttpCode(200)
  @Throttle({ strict: { limit: 300, ttl: 60000 } })
  async reentrada(@Body() body: unknown, @Headers("x-portaria-codigo") codigo: string | undefined, @Headers("x-portaria-aparelho") aparelho: string | undefined) {
    const { eventId, operador } = await this.operador(codigo, aparelho);
    return this.checkin.reentrada(eventId, validar(reentradaCheckinSchema, body), operador);
  }

  @Post("entradas/:checkinId/desfazer")
  @HttpCode(200)
  @Throttle({ strict: { limit: 300, ttl: 60000 } })
  async desfazer(@Param("checkinId") checkinId: string, @Headers("x-portaria-codigo") codigo: string | undefined, @Headers("x-portaria-aparelho") aparelho: string | undefined) {
    const { eventId, operador } = await this.operador(codigo, aparelho);
    return this.checkin.desfazer(eventId, validar(uuidSchema, checkinId), operador);
  }

  @Get("minhas-entradas")
  @Throttle({ strict: { limit: 300, ttl: 60000 } })
  async minhasEntradas(@Query("sessaoId") sessaoId: string, @Headers("x-portaria-codigo") codigo: string | undefined, @Headers("x-portaria-aparelho") aparelho: string | undefined) {
    const { eventId, operador } = await this.operador(codigo, aparelho);
    return this.checkin.minhasEntradas(eventId, validar(uuidSchema, sessaoId), operador);
  }
}
