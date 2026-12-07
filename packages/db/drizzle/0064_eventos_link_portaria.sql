CREATE TABLE "evento_links_portaria" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "event_id" uuid NOT NULL,
  "criado_por" uuid NOT NULL,
  "desativado_em" timestamp with time zone,
  "desativado_por" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "evento_links_portaria_event_id_eventos_id_fk"
    FOREIGN KEY ("event_id") REFERENCES "public"."eventos"("id") ON DELETE restrict,
  CONSTRAINT "evento_links_portaria_criado_por_users_id_fk"
    FOREIGN KEY ("criado_por") REFERENCES "public"."users"("id") ON DELETE restrict,
  CONSTRAINT "evento_links_portaria_desativado_por_users_id_fk"
    FOREIGN KEY ("desativado_por") REFERENCES "public"."users"("id") ON DELETE restrict,
  CONSTRAINT "ck_evento_links_portaria_desativado"
    CHECK (("desativado_em" IS NULL) = ("desativado_por" IS NULL))
);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_evento_links_portaria_ativo"
  ON "evento_links_portaria" ("event_id") WHERE "desativado_em" IS NULL;--> statement-breakpoint
ALTER TABLE "evento_checkins" ALTER COLUMN "checked_in_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "evento_checkins" ADD COLUMN "link_id" uuid;--> statement-breakpoint
ALTER TABLE "evento_checkins" ADD COLUMN "aparelho" varchar(64);--> statement-breakpoint
ALTER TABLE "evento_checkins" ADD COLUMN "desfeito_por_link_id" uuid;--> statement-breakpoint
ALTER TABLE "evento_checkins" ADD CONSTRAINT "evento_checkins_link_id_evento_links_portaria_id_fk"
  FOREIGN KEY ("link_id") REFERENCES "public"."evento_links_portaria"("id") ON DELETE restrict;--> statement-breakpoint
ALTER TABLE "evento_checkins" ADD CONSTRAINT "evento_checkins_desfeito_por_link_id_evento_links_portaria_id_fk"
  FOREIGN KEY ("desfeito_por_link_id") REFERENCES "public"."evento_links_portaria"("id") ON DELETE restrict;--> statement-breakpoint
-- Toda entrada tem exatamente uma origem: um usuário do painel ou um link.
ALTER TABLE "evento_checkins" ADD CONSTRAINT "ck_evento_checkins_origem"
  CHECK (("checked_in_by" IS NULL) <> ("link_id" IS NULL));--> statement-breakpoint
-- O celular só existe nas entradas feitas pelo link, e é obrigatório nelas.
ALTER TABLE "evento_checkins" ADD CONSTRAINT "ck_evento_checkins_aparelho"
  CHECK (("link_id" IS NULL) = ("aparelho" IS NULL));--> statement-breakpoint
-- Entrada ativa não tem autor de desfazer. Entrada desfeita tem exatamente um.
ALTER TABLE "evento_checkins" ADD CONSTRAINT "ck_evento_checkins_desfeito"
  CHECK (
    ("desfeito_em" IS NULL AND "desfeito_por" IS NULL AND "desfeito_por_link_id" IS NULL)
    OR ("desfeito_em" IS NOT NULL AND (("desfeito_por" IS NULL) <> ("desfeito_por_link_id" IS NULL)))
  );
