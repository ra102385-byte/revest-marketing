import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { count, eq, sql } from "drizzle-orm";
import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { db } from "../../db/index.ts";
import { appSettings, users } from "../../db/schema.ts";

export type Role = "admin" | "editor";
export type SessionUser = { id: number; name: string; username: string; role: Role };
export type Env = { Variables: { user: SessionUser | null } };

const COOKIE = "session";
const SESSION_DAYS = 30;

export const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const ROLES: Role[] = ["admin", "editor"];
const asRole = (v: unknown): Role | null => (typeof v === "string" && (ROLES as string[]).includes(v) ? (v as Role) : null);
/** Telefone só com dígitos e DDI (12–15). Com 10–11 dígitos assume Brasil (55). Retorna "" se vazio e null se inválido. */
export function normalizePhone(v: unknown): string | null {
  const digits = typeof v === "string" ? v.replace(/\D/g, "") : "";
  if (!digits) return "";
  const full = digits.length <= 11 ? `55${digits}` : digits;
  return full.length >= 12 && full.length <= 15 ? full : null;
}
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalizeEmail = (v: unknown): string | null => {
  const e = str(v, 160).toLowerCase();
  if (!e) return "";
  return EMAIL_RE.test(e) ? e : null;
};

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

/**
 * O token leva também nome e usuário (`nm`, `un`) e a hora da última conferência no banco (`chk`). Assim a maioria das
 * requisições identifica o usuário sem consultar a tabela `users` (o banco cobra pelo tempo ligado). A cada
 * RECHECK_MS o middleware confere no banco de novo, então usuário removido/renomeado perde o acesso em até esse prazo.
 */
const RECHECK_MS = 6 * 3_600_000;

async function makeToken(user: SessionUser) {
  const payload = Buffer.from(
    JSON.stringify({ uid: user.id, nm: user.name, un: user.username, rl: user.role, chk: Date.now(), exp: Date.now() + SESSION_DAYS * 86_400_000 }),
  ).toString("base64url");
  return `${payload}.${sign(await getSecret(), payload)}`;
}

type TokenData = { uid: number; nm?: string; un?: string; rl?: Role; chk?: number };

async function readToken(token: string | undefined): Promise<TokenData | null> {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(await getSecret(), payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const { uid, exp, nm, un, rl, chk } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof uid !== "number" || typeof exp !== "number" || exp <= Date.now()) return null;
    return { uid, nm: typeof nm === "string" ? nm : undefined, un: typeof un === "string" ? un : undefined, rl: asRole(rl) ?? undefined, chk: typeof chk === "number" ? chk : undefined };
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
 * Se ainda não existe nenhum usuário e ADMIN_PASSWORD está definida no ambiente, cria o administrador inicial.
 * Sem ADMIN_PASSWORD, o sistema libera /auth/setup para criação segura do primeiro administrador (evita senha padrão exposta).
 */
let usersExist = false; // depois de visto uma vez, não consulta mais (não dá para apagar o último usuário)
async function ensureDefaultAdmin() {
  if (usersExist) return;
  const [{ total }] = await db.select({ total: count() }).from(users);
  if (total > 0) {
    usersExist = true;
    return;
  }
  const initialPassword = process.env.ADMIN_PASSWORD;
  if (!initialPassword || initialPassword.length < 6) return;
  const username = (process.env.ADMIN_USER || "admin").toLowerCase();
  await db
    .insert(users)
    .values({ name: "Administrador", username, role: "admin", passwordHash: await hashPassword(initialPassword) })
    .onConflictDoNothing();
  usersExist = true;
}

/* ---------- Limite de tentativas de login (por instância, melhor esforço) ---------- */

const attempts = new Map<string, { n: number; until: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60_000;
const DUMMY_SALT = randomBytes(16);
const DUMMY_HASH_PROMISE = scryptAsync("senha-invalida-comparacao-constante", DUMMY_SALT);

function pruneAttempts(now: number) {
  if (attempts.size < 200) return;
  for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
}

function throttled(key: string) {
  const now = Date.now();
  const a = attempts.get(key);
  if (a && a.until <= now) {
    attempts.delete(key);
    return false;
  }
  return !!a && a.n >= MAX_ATTEMPTS;
}
function registerFailure(key: string) {
  const now = Date.now();
  pruneAttempts(now);
  const a = attempts.get(key);
  if (!a || a.until <= now) attempts.set(key, { n: 1, until: now + WINDOW_MS });
  else a.n++;
}

const positiveId = (raw: string) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/* ---------- Middleware ---------- */

/** Rotas abertas: login/estado, retirada pelo QR Code e leitura das fotos (o Image CDN busca sem cookie). */
function isPublic(method: string, path: string) {
  if (path.startsWith("/api/auth/") || path.startsWith("/api/public/")) return true;
  if (method === "GET" && /^\/api\/(photos|vehicle-photos|material-photos|material-inspection-photos)\/\d+$/.test(path)) return true;
  return false;
}

export const authMiddleware: MiddlewareHandler<Env> = async (c, next) => {
  const data = await readToken(getCookie(c, COOKIE));
  let user: SessionUser | null = null;
  if (data) {
    if (data.nm !== undefined && data.un !== undefined && data.rl !== undefined && data.chk !== undefined && Date.now() - data.chk < RECHECK_MS) {
      user = { id: data.uid, name: data.nm, username: data.un, role: data.rl }; // sem consulta ao banco
    } else {
      const [row] = await db.select({ id: users.id, name: users.name, username: users.username, role: users.role }).from(users).where(eq(users.id, data.uid));
      user = row ?? null;
      if (user) await startSession(c, user); // renova o cookie com os dados e a data da conferência
    }
  }
  c.set("user", user);
  if (!user && !isPublic(c.req.method, c.req.path)) return c.json({ error: "Faça login para continuar." }, 401);
  await next();
};

export const currentUser = (c: Context<Env>) => c.get("user") as SessionUser;

/**
 * Rotas só de administrador. Editor leva 403 sem consultar o banco; para admin confirma o papel no banco (essas rotas
 * são raras), assim quem foi rebaixado perde o poder na hora, sem esperar o cookie vencer.
 */
export const requireAdmin: MiddlewareHandler<Env> = async (c, next) => {
  const u = c.get("user");
  if (!u) return c.json({ error: "Faça login para continuar." }, 401);
  const deny = () => c.json({ error: "Apenas administradores podem realizar esta ação." }, 403);
  if (u.role !== "admin") return deny();
  const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, u.id));
  if (!row || row.role !== "admin") return deny();
  await next();
};

async function startSession(c: Context<Env>, user: SessionUser) {
  setCookie(c, COOKIE, await makeToken(user), {
    httpOnly: true,
    sameSite: "Lax",
    // Cookie "secure" é descartado pelo navegador em http://localhost. Atrás do proxy do `netlify dev` a URL da
    // requisição pode chegar como https, o que deixava o login "preso" (o cookie nunca era salvo).
    secure: (() => {
      const url = new URL(c.req.url);
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || /^(localhost|127\.0\.0\.1)(:|$)/.test(c.req.header("host") ?? "");
      return url.protocol === "https:" && !local;
    })(),
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

const normalizeUsername = (v: unknown) => str(v, 40).toLowerCase().replace(/\s+/g, "");

/* ---------- Rotas ---------- */

export function authRoutes(app: Hono<Env>) {
  app.get("/auth/status", async (c) => {
    try {
      // Com sessão válida não há o que conferir no banco: abrir o app logado não gera nenhuma consulta.
      const user = c.get("user");
      if (user) return c.json({ user, needsSetup: false });
      await ensureDefaultAdmin();
      const [{ total }] = usersExist ? [{ total: 1 }] : await db.select({ total: count() }).from(users);
      return c.json({ user: null, needsSetup: total === 0 });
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
    const body = await c.req.json().catch(() => ({}));
    const name = str(body.name, 80);
    const username = normalizeUsername(body.username);
    const password = typeof body.password === "string" ? body.password : "";
    if (!name || !username || password.length < 6) return c.json({ error: "Informe nome, usuário e uma senha de pelo menos 6 caracteres." }, 400);
    const passwordHash = await hashPassword(password);
    const created = await db.transaction(async (tx) => {
      await tx.execute(sql`lock table users in share row exclusive mode`);
      const [{ total }] = await tx.select({ total: count() }).from(users);
      if (total > 0) return null;
      const [row] = await tx.insert(users).values({ name, username, role: "admin", passwordHash }).returning();
      return row;
    });
    if (!created) return c.json({ error: "O sistema já possui usuários." }, 409);
    usersExist = true;
    const me: SessionUser = { id: created.id, name: created.name, username: created.username, role: created.role };
    await startSession(c, me);
    return c.json(me, 201);
  });

  app.post("/auth/login", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const username = normalizeUsername(body.username);
    const password = typeof body.password === "string" ? body.password : "";
    const ip = c.req.header("x-nf-client-connection-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
    const key = `${username}|${ip}`;
    if (throttled(key)) return c.json({ error: "Muitas tentativas. Aguarde alguns minutos e tente de novo." }, 429);
    try {
      await ensureDefaultAdmin();

      const [user] = username ? await db.select().from(users).where(eq(users.username, username)) : [];
      let ok = false;
      if (user) {
        ok = await verifyPassword(password, user.passwordHash);
      } else {
        // Executa scrypt mesmo sem usuário encontrado para dificultar enumeração por tempo de resposta.
        const expected = await DUMMY_HASH_PROMISE;
        const actual = await scryptAsync(password, DUMMY_SALT);
        timingSafeEqual(expected, actual);
      }
      if (!user || !ok) {
        registerFailure(key);
        return c.json({ error: "Usuário ou senha incorretos." }, 401);
      }
      attempts.delete(key);
      const me: SessionUser = { id: user.id, name: user.name, username: user.username, role: user.role };
      await startSession(c, me);
      return c.json(me);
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

  /* ----- Usuários ----- */

  // Qualquer usuário logado lista nome/usuário (filtros do calendário). Telefone, e-mail e papel só para administradores.
  app.get("/users", async (c) => {
    const admin = currentUser(c).role === "admin";
    const rows = await db
      .select({ id: users.id, name: users.name, username: users.username, role: users.role, phone: users.phone, email: users.email })
      .from(users);
    const out = rows.map((u) => (admin ? u : { id: u.id, name: u.name, username: u.username }));
    return c.json(out.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })));
  });

  const userOut = (u: typeof users.$inferSelect) => ({ id: u.id, name: u.name, username: u.username, role: u.role, phone: u.phone, email: u.email });

  app.post("/users", requireAdmin, async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const name = str(body.name, 80);
    const username = normalizeUsername(body.username);
    const password = typeof body.password === "string" ? body.password : "";
    const role = body.role === undefined ? "editor" : asRole(body.role);
    const phone = normalizePhone(body.phone);
    const email = normalizeEmail(body.email);
    if (!name || !username) return c.json({ error: "Nome e usuário são obrigatórios." }, 400);
    if (password.length < 6) return c.json({ error: "A senha precisa ter pelo menos 6 caracteres." }, 400);
    if (!role) return c.json({ error: "Perfil inválido. Use Admin ou Editor." }, 400);
    if (phone === null) return c.json({ error: "WhatsApp/telefone inválido. Informe DDD e número (ex.: 44 99123-4567)." }, 400);
    if (email === null) return c.json({ error: "E-mail inválido." }, 400);
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.username, username));
    if (exists) return c.json({ error: "Já existe um usuário com esse login." }, 409);
    const [created] = await db
      .insert(users)
      .values({ name, username, role, phone: phone || null, email: email || null, passwordHash: await hashPassword(password) })
      .returning();
    return c.json(userOut(created), 201);
  });

  app.patch("/users/:id", requireAdmin, async (c) => {
    const id = positiveId(c.req.param("id"));
    if (!id) return c.json({ error: "Usuário não encontrado." }, 404);
    const body = await c.req.json().catch(() => ({}));
    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`lock table users in share row exclusive mode`);
      const [before] = await tx.select().from(users).where(eq(users.id, id));
      if (!before) return { status: 404 as const, error: "Usuário não encontrado." };
      const set: Partial<typeof users.$inferInsert> = {};

      if (body.name !== undefined) {
        const name = str(body.name, 80);
        if (!name) return { status: 400 as const, error: "O nome não pode ficar vazio." };
        set.name = name;
      }
      if (body.username !== undefined) {
        const username = normalizeUsername(body.username);
        if (!username) return { status: 400 as const, error: "O usuário não pode ficar vazio." };
        if (username !== before.username) {
          const [dup] = await tx.select({ id: users.id }).from(users).where(eq(users.username, username));
          if (dup) return { status: 409 as const, error: "Já existe um usuário com esse login." };
          set.username = username;
        }
      }
      if (body.role !== undefined) {
        const role = asRole(body.role);
        if (!role) return { status: 400 as const, error: "Perfil inválido. Use Admin ou Editor." };
        if (before.role === "admin" && role !== "admin") {
          const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(users).where(eq(users.role, "admin"));
          if (total <= 1) return { status: 400 as const, error: "Não é possível rebaixar o único administrador ativo." };
        }
        set.role = role;
      }
      if (body.phone !== undefined) {
        const phone = normalizePhone(body.phone);
        if (phone === null) return { status: 400 as const, error: "WhatsApp/telefone inválido. Informe DDD e número (ex.: 44 99123-4567)." };
        set.phone = phone || null;
      }
      if (body.email !== undefined) {
        const email = normalizeEmail(body.email);
        if (email === null) return { status: 400 as const, error: "E-mail inválido." };
        set.email = email || null;
      }
      // Senha vazia/omitida mantém a atual.
      if (typeof body.password === "string" && body.password.length > 0) {
        if (body.password.length < 6) return { status: 400 as const, error: "A senha precisa ter pelo menos 6 caracteres." };
        set.passwordHash = await hashPassword(body.password);
      }
      if (!Object.keys(set).length) return { status: 200 as const, user: before };

      const [updated] = await tx.update(users).set(set).where(eq(users.id, id)).returning();
      return { status: 200 as const, user: updated };
    });
    if ("error" in outcome) return c.json({ error: outcome.error }, outcome.status);
    // Se o admin alterou a própria conta, renova o cookie para refletir nome/perfil na hora.
    if (id === currentUser(c).id) await startSession(c, { id: outcome.user.id, name: outcome.user.name, username: outcome.user.username, role: outcome.user.role });
    return c.json(userOut(outcome.user));
  });

  app.delete("/users/:id", requireAdmin, async (c) => {
    const id = positiveId(c.req.param("id"));
    if (!id) return c.json({ error: "Usuário não encontrado." }, 404);
    if (id === currentUser(c).id) return c.json({ error: "Você não pode remover o seu próprio acesso." }, 400);
    const err = await db.transaction(async (tx) => {
      await tx.execute(sql`lock table users in share row exclusive mode`);
      const [target] = await tx.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, id));
      if (!target) return { status: 404 as const, error: "Usuário não encontrado." };
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(users);
      if (total <= 1) return { status: 400 as const, error: "É preciso manter pelo menos um usuário." };
      if (target.role === "admin") {
        const [{ admins }] = await tx.select({ admins: sql<number>`count(*)::int` }).from(users).where(eq(users.role, "admin"));
        if (admins <= 1) return { status: 400 as const, error: "Não é possível remover o único administrador ativo." };
      }
      await tx.delete(users).where(eq(users.id, id)); // user_preferences some junto (ON DELETE CASCADE)
      return null;
    });
    if (err) return c.json({ error: err.error }, err.status);
    return c.json({ ok: true });
  });
}
