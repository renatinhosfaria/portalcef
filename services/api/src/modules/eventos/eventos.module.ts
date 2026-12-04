import { forwardRef, Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../../common/database/database.module";
import { StorageModule } from "../../common/storage/storage.module";
import { EventosAdminController } from "./eventos-admin.controller";
import { EventosPublicController } from "./eventos-public.controller";
import { EventosRulesService } from "./eventos-rules.service";
import { EventosService } from "./eventos.service";
import { EventosReadinessService } from "./eventos-readiness.service";
import { MapasController } from "./mapas/mapas.controller";
import { MapasService } from "./mapas/mapas.service";
import { GeradorMapaPdf } from "./mapas/gerador/gerador-mapa-pdf";
import { EventosPublicSalesService } from "./eventos-public-sales.service";
import { EventosPagamentosService } from "./eventos-pagamentos.service";
import { EventosCuponsService } from "./eventos-cupons.service";
import { EventosConfirmacaoService } from "./eventos-confirmacao.service";
import { EventosCortesiasController } from "./eventos-cortesias.controller";
import { EventosCortesiasService } from "./eventos-cortesias.service";
import { EventosAlunasController } from "./eventos-alunas.controller";
import { EventosAlunasService } from "./eventos-alunas.service";
import { EventosPedidosAdminController } from "./eventos-pedidos-admin.controller";
import { EventosPedidosAdminService } from "./eventos-pedidos-admin.service";
import { EventosExpirationJob } from "./jobs/eventos-expiration.job";
import { EventosTaxasStripeService } from "./eventos-taxas-stripe.service";
import { EventosTaxasStripeJob } from "./jobs/eventos-taxas-stripe.job";
import { PaymentsModule } from "../payments/payments.module";
@Module({ imports: [AuthModule, DatabaseModule, StorageModule.forRoot(), forwardRef(() => PaymentsModule)], controllers: [EventosAdminController, EventosPublicController, MapasController, EventosCortesiasController, EventosAlunasController, EventosPedidosAdminController], providers: [EventosRulesService, EventosService, EventosReadinessService, EventosPublicSalesService, EventosPagamentosService, EventosConfirmacaoService, EventosCuponsService, EventosCortesiasService, EventosAlunasService, EventosPedidosAdminService, EventosExpirationJob, EventosTaxasStripeService, EventosTaxasStripeJob, MapasService, GeradorMapaPdf], exports: [EventosRulesService, EventosService, EventosPublicSalesService, EventosPagamentosService, EventosConfirmacaoService, EventosCuponsService, MapasService] })
export class EventosModule {}
