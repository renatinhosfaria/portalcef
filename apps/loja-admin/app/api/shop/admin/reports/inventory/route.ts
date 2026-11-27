import { NextResponse } from "next/server";

const API_URL = process.env.API_INTERNAL_URL || "http://localhost:3001";

export async function GET(request: Request) {
  try {
    const incoming = new URL(request.url);
    const query = new URLSearchParams();
    for (const key of ["startDate", "endDate"]) {
      const value = incoming.searchParams.get(key);
      if (value) query.set(key, value);
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    const response = await fetch(`${API_URL}/api/shop/admin/reports/inventory${suffix}`, {
      method: "GET",
      headers: { "Content-Type": "application/json", Cookie: request.headers.get("cookie") || "" },
      credentials: "include",
    });
    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    console.error("Erro ao buscar relatório inventory:", error);
    return NextResponse.json({ success: false, error: { code: "FETCH_ERROR", message: "Erro ao buscar relatório inventory" } }, { status: 500 });
  }
}
