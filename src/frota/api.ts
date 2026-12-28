export async function api<T = unknown>(url: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error("Sem conexão. Verifique a internet e tente de novo.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw new Error(data?.error ?? "Não foi possível concluir. Tente novamente.");
  return data as T;
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível concluir.");
export const unitLabel = (u: string) => u || "Sem unidade";
export const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
