import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { count, eq, sql } from "drizzle-orm";
import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { db } from "../../db/index.js";
import { appSettings, users } from "../../db/schema.js";

export type SessionUser = { id: number; name: string; username: string };
export type Env = { Variables: { user: SessionUser | null } };

const COOKIE = "session";
const SESSION_DAYS = 30;

export const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/* ---------- Segredo da sessão ---------- */

let cachedSecret: string | null = null;
/** Usa SESSION_SECRET se existir; senão gera um segredo aleatório e guarda no banco (app_settings). */
async function getSecret() {
  if (cachedSecret) return cachedSecret;
  if (process.env.SESSION_SECRET) return (cachedSecret = process.env.SESSION_SECRET);
  const read = async () => (await db.select().from(appSettings).where(eq(appSettings.key, "session_secret")))[0]?.value;
  let value = await read();
  if (!value) {
    await db
      .insert(appSettings)
      .values({ key: "session_secret", value: randomBytes(32).toString("hex") })
      .onConflictDoNothing();
    value = await read();
  }
  return (cachedSecret = value!);
}

const sign = (secret: string, payload: string) => createHmac("sha256", secret).update(payload).digest("base64url");

async function makeToken(userId: number) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + SESSION_DAYS * 86_400_000 })).toString("base64url");
  return `${payload}.${sign(await getSecret(), payload)}`;
}

async function readToken(token: string | undefined): Promise<number | null> {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(await getSecret(), payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof uid === "number" && typeof exp === "number" && exp > Date.now() ? uid : null;
  } catch {
    return null;
  }
}

/* ---------- Senhas (scrypt) ---------- */

const scryptAsync = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key))));

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${(await scryptAsync(password, salt)).toString("hex")}`;
}

async function verifyPassword(password: string, stored: string) {
  const [alg, saltHex, hashHex] = stored.split("$");
  if (alg !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Se ainda não existe nenhum usuário, cria o administrador padrão (admin / 123456).
 * Dá para trocar com as variáveis de ambiente ADMIN_USER e ADMIN_PASSWORD.
 * Depois do primeiro acesso, crie seus usuários em "Usuários" e remova o admin padrão.
 */
async function ensureDefaultAdmin() {
  const [{ total }] = await db.select({ total: count() }).from(users);
  if (total > 0) return;
  const username = (process.env.ADMIN_USER || "admin").toLowerCase();
  await db
    .insert(users)
    .values({ name: "Administrador", username, passwordHash: await hashPassword(process.env.ADMIN_PASSWORD || "123456") })
    .onConflictDoNothing();
}

/* ---------- Limite de tentativas de login (por instância, melhor esforço) ---------- */

const attempts = new Map<string, { n: number; until: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60_000;

function throttled(key: string) {
  const a = attempts.get(key);
  return !!a && a.n >= MAX_ATTEMPTS && a.until > Date.now();
}
function registerFailure(key: string) {
  const a = attempts.get(key);
  if (!a || a.until <= Date.now()) attempts.set(key, { n: 1, until: Date.now() + WINDOW_MS });
  else a.n++;
}

/* ---------- Middleware ---------- */

/** Rotas abertas: login/estado, retirada pelo QR Code e leitura das fotos (o Image CDN busca sem cookie). */
function isPublic(method: string, path: string) {
  if (path.startsWith("/api/auth/") || path.startsWith("/api/public/")) return true;
  if (method === "GET" && /^\/api\/(photos|vehicle-photos|material-photos|material-inspection-photos)\/\d+$/.test(path)) return true;
  return false;
}

export const authMiddleware: MiddlewareHandler<Env> = async (c, next) => {
  const uid = await readToken(getCookie(c, COOKIE));
  let user: SessionUser | null = null;
  if (uid) {
    const [row] = await db.select({ id: users.id, name: users.name, username: users.username }).from(users).where(eq(users.id, uid));
    user = row ?? null;
  }
  c.set("user", user);
  if (!user && !isPublic(c.req.method, c.req.path)) return c.json({ error: "Faça login para continuar." }, 401);
  await next();
};

export const currentUser = (c: Context<Env>) => c.get("user") as SessionUser;

async function startSession(c: Context<Env>, userId: number) {
  setCookie(c, COOKIE, await makeToken(userId), {
    httpOnly: true,
    sameSite: "Lax",
    secure: new URL(c.req.url).protocol === "https:",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

const normalizeUsername = (v: unknown) => str(v, 40).toLowerCase().replace(/\s+/g, "");

/* ---------- Rotas ---------- */

export function authRoutes(app: Hono<Env>) {
  app.get("/auth/status", async (c) => {
    try {
      await ensureDefaultAdmin();
      const [{ total }] = await db.select({ total: count() }).from(users);
      return c.json({ user: c.get("user"), needsSetup: total === 0 });
    } catch (err) {
      console.error("Falha ao consultar a tabela users:", err);
      const text = String((err as any)?.message ?? "") + String((err as any)?.cause?.message ?? "");
      const missing = /relation .*users.* does not exist|42P01/i.test(text);
      return c.json(
        {
          error: missing
            ? "O banco está acessível, mas a migração mais recente ainda não foi aplicada (tabela \"users\" não existe)."
            : "Não foi possível conectar ao banco de dados.",
        },
        500,
      );
    }
  });

  app.post("/auth/setup", async (c) => {
    const [{ total }] = await db.select({ total: count() }).from(users);
    if (total > 0) return c.json({ error: "O sistema já possui usuários." }, 409);
    const body = await c.req.json().catch(() => ({}));
    const name = str(body.name, 80);
    const username = normalizeUsername(body.username);
    const password = typeof body.password === "string" ? body.password : "";
    if (!name || !username || password.length < 6) return c.json({ error: "Informe nome, usuário e uma senha de pelo menos 6 caracteres." }, 400);
    const [created] = await db.insert(users).values({ name, username, passwordHash: await hashPassword(password) }).returning();
    await startSession(c, created.id);
    return c.json({ id: created.id, name: created.name, username: created.username }, 201);
  });

  app.post("/auth/login", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const username = normalizeUsername(body.username);
    const password = typeof body.password === "string" ? body.password : "";
    const key = `${username}|${c.req.header("x-nf-client-connection-ip") ?? c.req.header("x-forwarded-for") ?? ""}`;
    if (throttled(key)) return c.json({ error: "Muitas tentativas. Aguarde alguns minutos e tente de novo." }, 429);
    try {
      await ensureDefaultAdmin();

      const [user] = username ? await db.select().from(users).where(eq(users.username, username)) : [];
      const ok = user ? await verifyPassword(password, user.passwordHash) : false;
      if (!user || !ok) {
        registerFailure(key);
        return c.json({ error: "Usuário ou senha incorretos." }, 401);
      }
      attempts.delete(key);
      await startSession(c, user.id);
      return c.json({ id: user.id, name: user.name, username: user.username });
    } catch (err) {
      console.error("Falha no login:", err);
      const text = String((err as any)?.message ?? "") + String((err as any)?.cause?.message ?? "");
      const missing = /relation .*users.* does not exist|42P01/i.test(text);
      return c.json(
        { error: missing ? "A tabela \"users\" não existe: a migração ainda não foi aplicada no banco." : "Não foi possível conectar ao banco de dados." },
        500,
      );
    }
  });

  app.post("/auth/logout", (c) => {
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  /* ----- Usuários (exige login) ----- */

  app.get("/users", async (c) => {
    const rows = await db.select({ id: users.id, name: users.name, username: users.username }).from(users);
    return c.json(rows.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })));
  });

  app.post("/users", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const name = str(body.name, 80);
    const username = normalizeUsername(body.username);
    const password = typeof body.password === "string" ? body.password : "";
    if (!name || !username) return c.json({ error: "Nome e usuário são obrigatórios." }, 400);
    if (password.length < 6) return c.json({ error: "A senha precisa ter pelo menos 6 caracteres." }, 400);
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.username, username));
    if (exists) return c.json({ error: "Já existe um usuário com esse login." }, 409);
    const [created] = await db.insert(users).values({ name, username, passwordHash: await hashPassword(password) }).returning();
    return c.json({ id: created.id, name: created.name, username: created.username }, 201);
  });

  app.delete("/users/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return c.json({ error: "Usuário não encontrado." }, 404);
    if (id === currentUser(c).id) return c.json({ error: "Você não pode remover o seu próprio acesso." }, 400);
    const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(users);
    if (total <= 1) return c.json({ error: "É preciso manter pelo menos um usuário." }, 400);
    await db.delete(users).where(eq(users.id, id));
    return c.json({ ok: true });
  });
}
