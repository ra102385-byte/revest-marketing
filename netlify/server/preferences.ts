import type { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { userPreferences } from "../../db/schema.ts";
import { currentUser, type Env } from "./auth.ts";

/** Preferências pessoais: sempre lidas/gravadas pelo user_id da sessão. Nunca aceitam um id vindo do cliente. */
export const THEMES = ["gradient", "cream", "white", "dark"] as const;
export const TAB_LAYOUTS = ["extended", "compact"] as const;
export const ITEM_SIZES = ["small", "medium", "large"] as const;
export const CALENDAR_WIDTHS = ["compact", "medium", "full"] as const;

export const DEFAULT_PREFS = { theme: "gradient", tabsLayout: "extended", itemSize: "large", calendarWidth: "full", autoFillName: true } as const;

const out = (r: Partial<typeof userPreferences.$inferSelect> | undefined) => ({
  theme: r?.theme ?? DEFAULT_PREFS.theme,
  tabsLayout: r?.tabsLayout ?? DEFAULT_PREFS.tabsLayout,
  itemSize: r?.itemSize ?? DEFAULT_PREFS.itemSize,
  calendarWidth: r?.calendarWidth ?? DEFAULT_PREFS.calendarWidth,
  autoFillName: r?.autoFillName ?? DEFAULT_PREFS.autoFillName,
  calendarHiddenTypes: r?.calendarHiddenTypes ?? [],
});

export function preferencesRoutes(app: Hono<Env>) {
  // Uma leitura por carregamento do app (o navegador espelha o resultado no localStorage, escopado por usuário).
  app.get("/preferences", async (c) => {
    const [row] = await db.select().from(userPreferences).where(eq(userPreferences.userId, currentUser(c).id));
    return c.json(out(row));
  });

  app.put("/preferences", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const set: Partial<typeof userPreferences.$inferInsert> = {};
    if (body.theme !== undefined) {
      if (!(THEMES as readonly string[]).includes(body.theme)) return c.json({ error: "Tema inválido." }, 400);
      set.theme = body.theme;
    }
    if (body.tabsLayout !== undefined) {
      if (!(TAB_LAYOUTS as readonly string[]).includes(body.tabsLayout)) return c.json({ error: "Layout do menu inválido." }, 400);
      set.tabsLayout = body.tabsLayout;
    }
    if (body.itemSize !== undefined) {
      if (!(ITEM_SIZES as readonly string[]).includes(body.itemSize)) return c.json({ error: "Tamanho de item inválido." }, 400);
      set.itemSize = body.itemSize;
    }
    if (body.calendarWidth !== undefined) {
      if (!(CALENDAR_WIDTHS as readonly string[]).includes(body.calendarWidth)) return c.json({ error: "Largura do calendário inválida." }, 400);
      set.calendarWidth = body.calendarWidth;
    }
    if (body.autoFillName !== undefined) {
      if (typeof body.autoFillName !== "boolean") return c.json({ error: "Valor inválido para preenchimento automático." }, 400);
      set.autoFillName = body.autoFillName;
    }
    if (body.calendarHiddenTypes !== undefined) {
      if (!Array.isArray(body.calendarHiddenTypes)) return c.json({ error: "Lista de tipos inválida." }, 400);
      set.calendarHiddenTypes = [...new Set(body.calendarHiddenTypes.map(Number).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 200) as number[];
    }
    return c.json(await upsert(currentUser(c).id, set, c));
  });

  // Restaurar padrões (só tema, layout, tamanho e preenchimento). Não mexe em dados nem em outras contas.
  app.post("/preferences/reset", async (c) => c.json(await upsert(currentUser(c).id, { ...DEFAULT_PREFS }, c)));
}

async function upsert(userId: number, set: Partial<typeof userPreferences.$inferInsert>, c: any) {
  try {
    const [row] = await db
      .insert(userPreferences)
      .values({ userId, ...set })
      .onConflictDoUpdate({ target: userPreferences.userId, set: { ...set, updatedAt: new Date() } })
      .returning();
    return out(row);
  } catch (err: any) {
    // Cookie de um usuário que já foi removido: a sessão não vale mais.
    if (err?.code === "23503" || err?.cause?.code === "23503") throw Object.assign(new Error("Sessão inválida"), { status: 401 });
    throw err;
  }
}
