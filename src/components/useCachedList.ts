import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { listStore } from "../api";

/**
 * Lista da página (veículos, itens de uma aba) com cache em memória: ao voltar para a aba, mostra a lista guardada
 * na hora e só refaz o GET se ela estiver velha — assim menos requisições chegam ao banco. `setItems` continua
 * servindo para o modal atualizar um card sem recarregar.
 */
export function useCachedList<T>(key: string, fetcher: () => Promise<T[]>) {
  const [items, setItems] = useState<T[] | null>(() => listStore.peek<T[]>(key)?.data ?? null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const hit = attempt === 0 ? listStore.peek<T[]>(key) : null; // "Tentar de novo" ignora o cache
    setItems(hit?.data ?? null);
    setError("");
    if (hit?.fresh) return;
    let alive = true;
    const gen = listStore.generation();
    fetcher()
      .then((data) => {
        if (!alive) return;
        listStore.put(key, data, gen);
        setItems(data);
      })
      .catch((e) => alive && !hit && setError(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  useEffect(() => {
    if (items) listStore.touch(key, items);
  }, [key, items]);

  return [items, setItems as Dispatch<SetStateAction<T[] | null>>, error, () => setAttempt((n) => n + 1)] as const;
}
