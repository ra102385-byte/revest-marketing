import type { Hono } from "hono";
import { requireAdmin, type Env } from "./auth.ts";

type TrelloList = { id: string; name: string; closed: boolean };
type TrelloCard = {
  id: string;
  name: string;
  desc: string;
  due: string | null;
  dueComplete: boolean;
  idList: string;
  url: string;
  closed: boolean;
};

type SyncResponsePayload = {
  boardId: string;
  syncedAt: string;
  lists: TrelloList[];
  totalEligible: number;
  items: Array<{
    externalSource: "trello";
    externalId: string;
    externalUrl: string;
    title: string;
    notes: string;
    due: string | null;
    dueComplete: boolean;
    listId: string;
    listName: string;
    responsibles: string[];
    ignoredByDefault: boolean;
  }>;
  cached?: boolean;
};

const DEFAULT_IGNORED = new Set(["backlog", "ideias", "pausadas", "finalizadas"]);
const PEOPLE_LISTS = new Set(["ketlyn", "gabi", "gi", "gabriel", "prata", "pedro"]);

// Cache em memória do board bruto (5 min) para não depender de chave vinda do cliente (evita crescimento ilimitado).
const CACHE_TTL_MS = 5 * 60 * 1000;
let boardCache: { boardId: string; expiresAt: number; syncedAt: string; openLists: TrelloList[]; cards: TrelloCard[] } | null = null;

const norm = (s: string) => s.trim().toLowerCase();

/** Converte timestamp ISO do Trello para data local (AAAA-MM-DD) no fuso de Brasília. */
function dueToBrDate(due: string | null): string | null {
  if (!due) return null;
  const dt = new Date(due);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

export function trelloRoutes(app: Hono<Env>) {
  app.post("/trello/sync", requireAdmin, async (c) => {
    const key = process.env.TRELLO_API_KEY;
    const token = process.env.TRELLO_TOKEN;
    const boardId = process.env.TRELLO_BOARD_ID;

    if (!key || !token || !boardId) {
      return c.json({ error: "Variáveis TRELLO_API_KEY, TRELLO_TOKEN ou TRELLO_BOARD_ID ausentes." }, 500);
    }

    const body = (await c.req.json().catch(() => ({}))) as {
      ignoredLists?: unknown;
      onlyWithDue?: unknown;
      force?: unknown;
    };

    const ignoredLists = Array.isArray(body.ignoredLists)
      ? new Set(body.ignoredLists.filter((x): x is string => typeof x === "string").slice(0, 100).map(norm).filter(Boolean))
      : DEFAULT_IGNORED;
    const onlyWithDue = typeof body.onlyWithDue === "boolean" ? body.onlyWithDue : true;
    const forceRefresh = body.force === true;

    const now = Date.now();
    let cached = false;
    let source = boardCache;

    if (!forceRefresh && source && source.boardId === boardId && source.expiresAt > now) {
      cached = true;
    } else {
      const base = `https://api.trello.com/1/boards/${encodeURIComponent(boardId)}`;
      const auth = `key=${encodeURIComponent(key)}&token=${encodeURIComponent(token)}`;
      const [listsRes, cardsRes] = await Promise.all([
        fetch(`${base}/lists?fields=id,name,closed&${auth}`, { signal: AbortSignal.timeout(15_000) }),
        fetch(`${base}/cards?filter=open&fields=id,name,desc,due,dueComplete,idList,url,closed&${auth}`, { signal: AbortSignal.timeout(15_000) }),
      ]).catch(() => [null, null] as const);

      if (!listsRes || !cardsRes || !listsRes.ok || !cardsRes.ok) {
        return c.json({ error: "Falha ao consultar a API do Trello." }, 502);
      }

      const lists = (await listsRes.json()) as TrelloList[];
      const cards = (await cardsRes.json()) as TrelloCard[];
      source = {
        boardId,
        expiresAt: now + CACHE_TTL_MS,
        syncedAt: new Date().toISOString(),
        openLists: lists.filter((l) => !l.closed),
        cards: cards.filter((card) => !card.closed),
      };
      boardCache = source;
    }

    const listById = new Map(source.openLists.map((l) => [l.id, l.name]));
    const items = source.cards
      .map((card) => {
        const listName = listById.get(card.idList) ?? "Sem lista";
        const listNorm = norm(listName);
        return {
          externalSource: "trello" as const,
          externalId: card.id,
          externalUrl: card.url,
          title: card.name,
          notes: card.desc,
          due: dueToBrDate(card.due),
          dueComplete: card.dueComplete,
          listId: card.idList,
          listName,
          responsibles: PEOPLE_LISTS.has(listNorm) ? [listName] : [],
          ignoredByDefault: ignoredLists.has(listNorm),
        };
      })
      .filter((item) => !item.ignoredByDefault && (!onlyWithDue || Boolean(item.due)));

    const payload: SyncResponsePayload = {
      boardId,
      syncedAt: source.syncedAt,
      lists: source.openLists,
      totalEligible: items.length,
      items,
      cached,
    };

    return c.json(payload, 200, {
      "Cache-Control": "private, no-store",
      "X-Trello-Cache": cached ? "HIT" : "MISS",
    });
  });
}
