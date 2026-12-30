const TIMEOUT_MS = 15000;

function statusMessage(status: number, serverMsg?: string): string {
  if (status === 401) return serverMsg || "Sessão expirada. Entre novamente na aba Admin.";
  if (status === 409) return serverMsg || "Este registro foi alterado por outra pessoa. Atualize e tente de novo.";
  if (status >= 500) return "Erro no servidor. Aguarde um instante e tente novamente.";
  return serverMsg || "Não foi possível concluir. Tente novamente.";
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export async function api<T = unknown>(url: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    throw new DOMException("Requisição cancelada.", "AbortError");
  }
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, TIMEOUT_MS);
  const onAbort = () => ac.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      signal: ac.signal,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (isAbortError(err)) {
      if (signal?.aborted && !timedOut) {
        throw new DOMException("Requisição cancelada.", "AbortError");
      }
      throw new Error("A requisição demorou demais. Verifique a conexão e tente de novo.");
    }
    throw new Error("Sem conexão. Verifique a internet e tente de novo.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    throw new Error(statusMessage(res.status, data?.error));
  }
  return data as T;
}

export async function apiBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  if (signal?.aborted) {
    throw new DOMException("Requisição cancelada.", "AbortError");
  }
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, TIMEOUT_MS);
  const onAbort = () => ac.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  let res: Response;
  try {
    res = await fetch(url, { signal: ac.signal });
  } catch (err) {
    if (isAbortError(err)) {
      if (signal?.aborted && !timedOut) {
        throw new DOMException("Requisição cancelada.", "AbortError");
      }
      throw new Error("O download demorou demais. Tente novamente.");
    }
    throw new Error("Sem conexão. Verifique a internet e tente de novo.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(statusMessage(res.status, data?.error));
  }
  return res.blob();
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível concluir.");
export const unitLabel = (u: string) => u || "Sem unidade";
export const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
