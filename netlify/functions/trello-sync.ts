import type { Handler } from "@netlify/functions";

/**
 * Rota antiga desativada por segurança: o endpoint agora exige login de administrador
 * em POST /api/trello/sync (netlify/server/trello.ts).
 */
export const handler: Handler = async () => ({
  statusCode: 410,
  headers: {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  },
  body: JSON.stringify({ error: "Este endpoint foi desativado. Use POST /api/trello/sync autenticado como administrador." }),
});
