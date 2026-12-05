import { z } from "zod";

// User role schema
export const userRoleSchema = z.enum([
  "master",
  "diretora_geral",
  "gerente_unidade",
  "gerente_financeiro",
  "coordenadora_geral",
  "coordenadora_bercario",
  "coordenadora_infantil",
  "coordenadora_fundamental_i",
  "coordenadora_fundamental_ii",
  "coordenadora_medio",
  "analista_pedagogico",
  "professora",
  "auxiliar_administrativo",
  "auxiliar_sala",
]);

// Roles that require a unit
const unitRequiredRoles = [
  "gerente_unidade",
  "gerente_financeiro",
  "coordenadora_geral",
  "coordenadora_bercario",
  "coordenadora_infantil",
  "coordenadora_fundamental_i",
  "coordenadora_fundamental_ii",
  "coordenadora_medio",
  "analista_pedagogico",
  "professora",
  "auxiliar_administrativo",
  "auxiliar_sala",
] as const;

// Roles that require a stage
const stageRequiredRoles = [
  "coordenadora_bercario",
  "coordenadora_infantil",
  "coordenadora_fundamental_i",
  "coordenadora_fundamental_ii",
  "coordenadora_medio",
  "professora",
  "auxiliar_sala",
] as const;

// Education stage schema
export const educationStageSchema = z.object({
  id: z.string().uuid(),
  code: z.enum([
    "BERCARIO",
    "INFANTIL",
    "FUNDAMENTAL_I",
    "FUNDAMENTAL_II",
    "MEDIO",
  ]),
  name: z.string().min(2).max(200),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

// School schemas
export const schoolSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(2).max(200),
  code: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const createSchoolSchema = z.object({
  name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres").max(200),
  code: z
    .string()
    .min(2)
    .max(50)
    .regex(
      /^[a-z0-9-]+$/,
      "Codigo deve conter apenas letras minusculas, numeros e hifens",
    ),
});

export const updateSchoolSchema = createSchoolSchema.partial();

// Unit schemas
export const unitSchema = z.object({
  id: z.string().uuid(),
  schoolId: z.string().uuid(),
  name: z.string().min(2).max(200),
  code: z.string().min(2).max(50),
  address: z.string().max(500).nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const createUnitSchema = z.object({
  schoolId: z.string().uuid("Escola invalida"),
  name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres").max(200),
  code: z
    .string()
    .min(2)
    .max(50)
    .regex(
      /^[a-z0-9-]+$/,
      "Codigo deve conter apenas letras minusculas, numeros e hifens",
    ),
  address: z.string().max(500).optional(),
});

export const updateUnitSchema = createUnitSchema
  .omit({ schoolId: true })
  .partial();

const unitStageIdsSchema = z
  .array(z.string().uuid("Etapa inválida"))
  .refine((stageIds) => new Set(stageIds).size === stageIds.length, {
    message: "Uma etapa não pode ser informada mais de uma vez",
  });

export const assignUnitStagesSchema = z.object({
  stageIds: unitStageIdsSchema,
});

export const replaceUnitStagesSchema = assignUnitStagesSchema;

export const createSchoolProvisioningSchema = z.object({
  school: createSchoolSchema,
  unit: createUnitSchema.omit({ schoolId: true }),
  stageIds: unitStageIdsSchema,
  director: z.object({
    name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres").max(100),
    email: z.string().email("Email inválido"),
    password: z.string().min(6, "Senha deve ter pelo menos 6 caracteres"),
  }),
});

// User schemas
export const userSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().min(2).max(100),
  role: userRoleSchema,
  schoolId: z.string().uuid().nullable(),
  unitId: z.string().uuid().nullable(),
  stageId: z.string().uuid().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

// Auth schemas
export const loginSchema = z.object({
  email: z.string().email("Email invalido"),
  password: z.string().min(6, "Senha deve ter pelo menos 6 caracteres"),
});

// Base user data schema (before refinement)
const baseUserDataSchema = z.object({
  email: z.string().email("Email invalido"),
  password: z.string().min(6, "Senha deve ter pelo menos 6 caracteres"),
  name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
  role: userRoleSchema,
  schoolId: z.string().uuid("Escola invalida").nullable(),
  unitId: z.string().uuid("Unidade invalida").nullable(),
  stageId: z.string().uuid("Etapa invalida").nullable(),
});

// Validation function for role/scope consistency
const validateRoleScope = (
  data: z.infer<typeof baseUserDataSchema>,
): boolean => {
  // master: both null
  if (data.role === "master") {
    return (
      data.schoolId === null && data.unitId === null && data.stageId === null
    );
  }
  // diretora_geral: schoolId required, unitId optional (can be null or set)
  if (data.role === "diretora_geral") {
    return data.schoolId !== null && data.stageId === null;
  }
  // unit-scoped roles: both required
  if (
    unitRequiredRoles.includes(data.role as (typeof unitRequiredRoles)[number])
  ) {
    const hasUnitScope = data.schoolId !== null && data.unitId !== null;
    if (!hasUnitScope) return false;

    const isStageRequired = stageRequiredRoles.includes(
      data.role as (typeof stageRequiredRoles)[number],
    );
    if (isStageRequired) {
      return data.stageId !== null;
    }

    return data.stageId === null;
  }
  return true;
};

export const registerSchema = baseUserDataSchema.refine(validateRoleScope, {
  message: "schoolId/unitId invalidos para o role selecionado",
});

export const createUserSchema = baseUserDataSchema.refine(validateRoleScope, {
  message: "schoolId/unitId invalidos para o role selecionado",
});

export const updateUserSchema = z.object({
  email: z.string().email("Email invalido").optional(),
  name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres").optional(),
  password: z
    .string()
    .min(6, "Senha deve ter pelo menos 6 caracteres")
    .optional(),
  role: userRoleSchema.optional(),
  schoolId: z.string().uuid("Escola invalida").nullable().optional(),
  unitId: z.string().uuid("Unidade invalida").nullable().optional(),
  stageId: z.string().uuid("Etapa invalida").nullable().optional(),
});

// Pagination schemas
export const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

// Export types from schemas
export type UserRole = z.infer<typeof userRoleSchema>;
export type School = z.infer<typeof schoolSchema>;
export type CreateSchoolInput = z.infer<typeof createSchoolSchema>;
export type UpdateSchoolInput = z.infer<typeof updateSchoolSchema>;
export type Unit = z.infer<typeof unitSchema>;
export type CreateUnitInput = z.infer<typeof createUnitSchema>;
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;
export type AssignUnitStagesInput = z.infer<typeof assignUnitStagesSchema>;
export type ReplaceUnitStagesInput = z.infer<typeof replaceUnitStagesSchema>;
export type CreateSchoolProvisioningInput = z.infer<
  typeof createSchoolProvisioningSchema
>;
export type User = z.infer<typeof userSchema>;
export type EducationStage = z.infer<typeof educationStageSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type PaginationInput = z.infer<typeof paginationSchema>;

// Calendar schemas
export {
  calendarEventTypeSchema,
  calendarEventSchema,
  createCalendarEventSchema,
  updateCalendarEventSchema,
  queryCalendarEventsSchema,
  calendarStatsQuerySchema,
} from "./calendar";
export type {
  CalendarEventType,
  CalendarEvent,
  CreateCalendarEventInput,
  UpdateCalendarEventInput,
  QueryCalendarEventsInput,
} from "./calendar";

// Turmas schemas
export {
  assignProfessoraSchema,
  createTurmaSchema,
  updateTurmaSchema,
} from "./turmas";
export type {
  AssignProfessoraInput,
  CreateTurmaInput,
  UpdateTurmaInput,
} from "./turmas";

// Plannings schemas
export { turmaSchema } from "./plannings";
export type { Turma } from "./plannings";

// Shop schemas (CEF Shop module)
export {
  productCategorySchema,
  orderStatusSchema,
  orderSourceSchema,
  paymentMethodSchema,
  movementTypeSchema,
  createProductVariantSchema,
  createProductSchema,
  updateProductSchema,
  updateProductVariantSchema,
  phoneSchema,
  createOrderItemSchema,
  createOrderSchema,
  cancelOrderSchema,
  markOrderPickedUpSchema,
  createInterestItemSchema,
  createInterestRequestSchema,
  inventoryAdjustmentSchema,
  updateShopSettingsSchema,
  productListQuerySchema,
  orderFilterQuerySchema,
  interestRequestQuerySchema,
  checkoutSchema,
} from "./shop";
export type {
  CreateProductInput,
  UpdateProductInput,
  CreateOrderInput,
  CreateInterestRequestInput,
  InventoryAdjustmentInput,
  ProductListQuery,
  OrderFilterQuery,
} from "./shop";

export { tipoIngressoAdminSchema, eventoStatusSchema, eventoSessaoStatusSchema, eventoParticipanteTipoSchema, criarEventoSchema, criarEventoInputSchema, atualizarEventoSchema, criarRascunhoSchema, atualizarRascunhoSchema, localEventoSchema, atualizarLocalEventoSchema, atualizarLocalPadraoEventoSchema, classificacaoEtariaSchema, atualizarClassificacaoEtariaSchema, criarSessaoSchema, politicaSchema, eventoListQuerySchema, politicaPublicaTipoSchema, reservaPublicaSchema, finalizarPedidoSchema, pagamentoEmbutidoSchema, meusIngressosSchema, emitirCortesiasSchema, cancelarCortesiaSchema, juntarAlunasSchema, separarAlunaSchema, criarCupomSchema, atualizarCupomSchema, aplicarCupomSchema, corrigirContatoPedidoSchema, consultarCheckinSchema, confirmarCheckinSchema, reentradaCheckinSchema } from "./eventos";
export type { TipoIngressoAdminInput, CriarEventoInput, AtualizarEventoInput, CriarRascunhoInput, AtualizarRascunhoInput, LocalEventoInput, AtualizarLocalEventoInput, AtualizarLocalPadraoEventoInput, AtualizarClassificacaoEtariaInput, CriarSessaoInput, EventoListQuery, ReservaPublicaInput, FinalizarPedidoInput, PagamentoEmbutidoInput, MeusIngressosInput, EmitirCortesiasInput, CancelarCortesiaInput, JuntarAlunasInput, SepararAlunaInput, CriarCupomInput, AtualizarCupomInput, AplicarCupomInput, CorrigirContatoPedidoInput, ConsultarCheckinInput, ConfirmarCheckinInput, ReentradaCheckinInput } from "./eventos";
