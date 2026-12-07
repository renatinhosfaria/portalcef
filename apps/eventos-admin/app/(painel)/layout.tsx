import { Shell } from "@essencia/components/shell/shell";
import { serverApi } from "@essencia/shared/fetchers/server";
import { TenantProvider } from "@essencia/shared/providers/tenant";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

async function exigirSessao() {
  const cookieString = (await cookies()).toString();
  try {
    await serverApi.get("/api/auth/me", { cookies: cookieString });
  } catch {
    const loginUrl = process.env.LOGIN_PUBLIC_URL ?? (process.env.NODE_ENV === "production" ? "https://www.portalcef.com.br/login" : "http://localhost:3003/login");
    redirect(loginUrl);
  }
}

export default async function PainelLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await exigirSessao();
  return (
    <TenantProvider>
      <Shell>{children}</Shell>
    </TenantProvider>
  );
}
