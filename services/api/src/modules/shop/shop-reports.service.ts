import { Injectable } from "@nestjs/common";
import {
  and, eq, gte, inArray, isNotNull, lt, getDb,
  shopOrders, shopInventory, shopInventoryLedger, shopInterestRequests,
} from "@essencia/db";
import { assertShopTenantScope, isMasterShopScope, type ShopTenantScope } from "./shop-tenant-scope";
import { getReportDateRange, type ReportFiltersDto } from "./dto/report-filters.dto";

const MOVEMENT_TYPES = ["ENTRADA", "VENDA_ONLINE", "VENDA_PRESENCIAL", "AJUSTE", "RESERVA", "LIBERACAO"] as const;
type MovementType = (typeof MOVEMENT_TYPES)[number];
type Scope = ShopTenantScope;
type DateColumn = Parameters<typeof gte>[0];

function emptyMovements(): Record<MovementType, number> {
  return Object.fromEntries(MOVEMENT_TYPES.map((type) => [type, 0])) as Record<MovementType, number>;
}

@Injectable()
export class ShopReportsService {
  private conditions(
    scope: Scope,
    table: typeof shopOrders | typeof shopInterestRequests,
    dateColumn: DateColumn,
    start: Date,
    end: Date,
  ) {
    assertShopTenantScope(scope);
    const conditions = [gte(dateColumn, start), lt(dateColumn, end)];
    if (!isMasterShopScope(scope)) {
      conditions.push(eq(table.schoolId, scope.schoolId!));
      if (scope.unitId) conditions.push(eq(table.unitId, scope.unitId));
    }
    return conditions;
  }

  async getSalesReport(filters: ReportFiltersDto = {}, scope: Scope) {
    const { start, end } = getReportDateRange(filters);
    const db = getDb();
    const orders = await db.query.shopOrders.findMany({
      where: and(...this.conditions(scope, shopOrders, shopOrders.paidAt, start, end), inArray(shopOrders.status, ["PAGO", "RETIRADO"]), isNotNull(shopOrders.paidAt)),
      with: { items: { with: { variant: { with: { product: true } } } } },
    });
    const grouped = new Map<string, { productId: string; productName: string; variantId: string; size: string; quantity: number; totalAmount: number }>();
    let totalAmount = 0;
    let totalItems = 0;
    for (const order of orders) {
      totalAmount += Number(order.totalAmount);
      for (const item of order.items ?? []) {
        totalItems += Number(item.quantity);
        const variant = item.variant;
        if (!variant?.product) continue;
        const key = `${variant.product.id}:${variant.id}`;
        const current = grouped.get(key) ?? { productId: variant.product.id, productName: variant.product.name, variantId: variant.id, size: variant.size, quantity: 0, totalAmount: 0 };
        current.quantity += Number(item.quantity);
        current.totalAmount += Number(item.quantity) * Number(item.unitPrice);
        grouped.set(key, current);
      }
    }
    return { totalOrders: orders.length, totalAmount, totalItems, items: [...grouped.values()] };
  }

  async getInventoryReport(filters: ReportFiltersDto = {}, scope: Scope) {
    const { start, end } = getReportDateRange(filters);
    assertShopTenantScope(scope);
    const db = getDb();
    const inventories = await db.query.shopInventory.findMany({
      where: scope.unitId ? eq(shopInventory.unitId, scope.unitId) : undefined,
      with: { variant: { with: { product: true } }, ledger: { where: and(gte(shopInventoryLedger.createdAt, start), lt(shopInventoryLedger.createdAt, end), inArray(shopInventoryLedger.movementType, MOVEMENT_TYPES)) } },
    });
    const summary = emptyMovements();
    const items = [];
    for (const inventory of inventories) {
      const product = inventory.variant?.product;
      if (!product || (!isMasterShopScope(scope) && product.schoolId !== scope.schoolId)) continue;
      const movements = emptyMovements();
      for (const entry of inventory.ledger ?? []) {
        if (entry.createdAt < start || entry.createdAt >= end) continue;
        const type = entry.movementType as MovementType;
        if (!(type in movements)) continue;
        movements[type] += Number(entry.quantityChange);
        summary[type] += Number(entry.quantityChange);
      }
      items.push({ productId: product.id, productName: product.name, variantId: inventory.variant.id, size: inventory.variant.size, quantity: inventory.quantity, reservedQuantity: inventory.reservedQuantity, movements });
    }
    return { summary, items };
  }

  async getInterestReport(filters: ReportFiltersDto = {}, scope: Scope) {
    const { start, end } = getReportDateRange(filters);
    const db = getDb();
    const requests = await db.query.shopInterestRequests.findMany({
      where: and(...this.conditions(scope, shopInterestRequests, shopInterestRequests.createdAt, start, end)),
      with: { items: { with: { variant: { with: { product: true } } } } },
    });
    const byStatus: Record<string, number> = {};
    const grouped = new Map<string, { productId: string; productName: string; variantId: string; size: string; quantity: number }>();
    let totalItems = 0;
    for (const request of requests) {
      byStatus[request.status] = (byStatus[request.status] ?? 0) + 1;
      for (const item of request.items ?? []) {
        totalItems += Number(item.quantity);
        const variant = item.variant;
        if (!variant?.product) continue;
        const key = `${variant.product.id}:${variant.id}`;
        const current = grouped.get(key) ?? { productId: variant.product.id, productName: variant.product.name, variantId: variant.id, size: variant.size, quantity: 0 };
        current.quantity += Number(item.quantity);
        grouped.set(key, current);
      }
    }
    return { totalRequests: requests.length, totalItems, byStatus, items: [...grouped.values()] };
  }
}
