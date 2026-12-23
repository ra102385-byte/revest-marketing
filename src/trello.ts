export type TrelloSyncConfig = {
  enabled: boolean;
  onlyWithDue: boolean;
  ignoredListNames: string[];
  flowTypeMap: Record<string, number>; // listName -> ActivityType.id
  lastSyncedAt?: string;
};

export const DEFAULT_TRELLO_CONFIG: TrelloSyncConfig = {
  enabled: false,
  onlyWithDue: true,
  ignoredListNames: ["Backlog", "IDEIAS", "Pausadas", "Finalizadas"],
  flowTypeMap: {},
};

export type TrelloSyncedCard = {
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
};
