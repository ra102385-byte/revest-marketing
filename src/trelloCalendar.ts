import { DEFAULT_TRELLO_CONFIG, type TrelloSyncConfig } from "./trello";

export const TRELLO_STORAGE_KEY = "revest:trello-sync-config:v1";
export const TRELLO_ITEMS_STORAGE_KEY = "revest:trello-sync-items:v1";
export const TRELLO_CONFIG_EVENT = "revest:trello-config-changed";
export const TRELLO_SYNC_EVENT = "revest:trello-sync-updated";

export interface TrelloSyncedItem {
  externalSource: "trello";
  externalId: string;
  externalUrl: string;
  title: string;
  notes: string;
  due: string | null; // "YYYY-MM-DD"
  dueComplete: boolean;
  listId: string;
  listName: string;
  responsibles: string[];
  ignoredByDefault: boolean;
}

export interface TrelloCalendarActivity {
  id: string;
  title: string;
  date: string; // "YYYY-MM-DD"
  notes: string;
  url: string;
  source: "trello";
  listId: string;
  listName: string;
  responsibles: string[];
  done: boolean;
  typeId?: number | string;
}

export function loadTrelloConfigFromStorage(): TrelloSyncConfig {
  try {
    const raw = localStorage.getItem(TRELLO_STORAGE_KEY);
    if (!raw) return DEFAULT_TRELLO_CONFIG;
    return { ...DEFAULT_TRELLO_CONFIG, ...(JSON.parse(raw) as Partial<TrelloSyncConfig>) };
  } catch {
    return DEFAULT_TRELLO_CONFIG;
  }
}

export function loadTrelloItemsFromStorage(): TrelloSyncedItem[] {
  try {
    const raw = localStorage.getItem(TRELLO_ITEMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { items?: TrelloSyncedItem[] } | TrelloSyncedItem[];
    if (Array.isArray(parsed)) return parsed;
    return Array.isArray(parsed?.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

/** Retorna todos os itens elegíveis (com ou sem data de entrega, respeitando o toggle). */
export function getEligibleTrelloItems(
  config = loadTrelloConfigFromStorage(),
  items = loadTrelloItemsFromStorage(),
): TrelloSyncedItem[] {
  if (!config.enabled) return [];

  const ignored = new Set((config.ignoredListNames ?? []).map((n) => n.trim().toLowerCase()));
  const seen = new Set<string>();
  const result: TrelloSyncedItem[] = [];

  for (const item of items) {
    if (!item?.externalId || !item?.title) continue;
    if (ignored.has((item.listName ?? "").trim().toLowerCase())) continue;
    if (config.onlyWithDue && !item.due) continue;

    const id = `trello-${item.externalId}`;
    if (seen.has(id)) continue;
    seen.add(id);

    result.push(item);
  }

  return result;
}

/** Converte apenas os cartões com data (`due`) para exibição na grade do calendário. */
export function buildTrelloCalendarActivities(
  config = loadTrelloConfigFromStorage(),
  items = loadTrelloItemsFromStorage(),
): TrelloCalendarActivity[] {
  const eligible = getEligibleTrelloItems(config, items);
  const result: TrelloCalendarActivity[] = [];

  for (const item of eligible) {
    if (!item.due) continue;

    const mappedType = config.flowTypeMap?.[item.listName];
    result.push({
      id: `trello-${item.externalId}`,
      title: item.title,
      date: item.due.slice(0, 10),
      notes: item.notes ?? "",
      url: item.externalUrl ?? "",
      source: "trello",
      listId: item.listId ?? "",
      listName: item.listName ?? "",
      responsibles: Array.isArray(item.responsibles) ? item.responsibles : [],
      done: Boolean(item.dueComplete),
      ...(mappedType ? { typeId: mappedType } : {}),
    });
  }

  return result;
}
