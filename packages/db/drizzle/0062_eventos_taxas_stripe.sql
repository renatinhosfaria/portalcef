ALTER TABLE "evento_pagamentos" ADD COLUMN "stripe_charge_id" varchar(255);--> statement-breakpoint
ALTER TABLE "evento_pagamentos" ADD COLUMN "taxa_stripe_cents" integer;--> statement-breakpoint
ALTER TABLE "evento_pagamentos" ADD COLUMN "liquido_stripe_cents" integer;--> statement-breakpoint
ALTER TABLE "evento_pagamentos" ADD COLUMN "estornado_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "evento_pagamentos" ADD COLUMN "taxa_sincronizada_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "evento_pagamentos" ADD COLUMN "taxa_tentativa_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "evento_pagamentos" ADD COLUMN "taxa_erro" text;--> statement-breakpoint
ALTER TABLE "evento_pagamentos" ADD CONSTRAINT "evento_pagamentos_taxas_nao_negativas" CHECK (("taxa_stripe_cents" IS NULL OR "taxa_stripe_cents" >= 0) AND ("liquido_stripe_cents" IS NULL OR "liquido_stripe_cents" >= 0) AND "estornado_cents" >= 0);--> statement-breakpoint
CREATE INDEX "idx_evento_pagamentos_taxa_pendente" ON "evento_pagamentos" USING btree ("processed_at") WHERE "status" = 'APROVADO' AND "taxa_sincronizada_em" IS NULL;
