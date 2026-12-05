ALTER TABLE "evento_checkins" ADD COLUMN "desfeito_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "evento_checkins" ADD COLUMN "desfeito_por" uuid;--> statement-breakpoint
ALTER TABLE "evento_checkins" ADD CONSTRAINT "evento_checkins_desfeito_por_users_id_fk" FOREIGN KEY ("desfeito_por") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
