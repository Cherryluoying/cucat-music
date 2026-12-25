import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CommentTarget, UserRegistration } from "../../model/index.ts";
import { community as db, writeLog } from "../../data/repositories/store.ts";

const derive = promisify(scrypt);
const sessions = new Map<string, { id: string; expires: number }>();
const limits = new Map<string, { count: number; until: number }>();
function fail(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}
function field(value: unknown, max: number, name: string) {
  if (typeof value !== "string" || !value.trim() || value.length > max) fail(`${name}需要 1–${max} 个字符`);
  return value.trim();
}
function offset(query: any) {
  return Math.min(1_000_000, Math.max(0, parseInt(query.offset,10) || 0));
}
function search(query: any) { return String(query.q || "").slice(0,120); }
function throttle(key: string, max: number) {
  const now = Date.now();
  const entry = limits.get(key);
  if (!entry || entry.until <= now) limits.set(key, { count:1, until:now + 60_000 });
  else if (++entry.count > max) fail("操作过于频繁，请稍后再试",429);
}
function token(request: FastifyRequest) {
  return request.headers.cookie?.match(/(?:^|;\s*)cucat_member=([^;]+)/)?.[1] || "";
}
function current(request: FastifyRequest) {
  const key = token(request);
  const session = sessions.get(key);
  if (!session) return null;
  const user = session.expires > Date.now() && db.member(session.id);
  if (user && user.status === "active") return user;
  sessions.delete(key);
  return null;
}
function revoke(id: string) {
  for (const [key,s] of sessions) if (s.id === id) sessions.delete(key);
}
async function hash(password: unknown) {
  if (typeof password !== "string" || password.length < 10 || password.length > 128) fail("密码需要 10–128 个字符");
  const salt = randomBytes(16).toString("hex");
  const result = await derive(password,salt,64) as Buffer;
  return salt + ":" + result.toString("hex");
}
async function create(body: any) {
  const handle = field(body?.handle,32,"用户名");
  if (!/^[a-zA-Z0-9_-]{3,32}$/.test(handle)) fail("用户名限 3–32 位英文字母、数字、短横线或下划线");
  const name = field(body.displayName || handle,50,"昵称");
  return db.createMember(handle,name,await hash(body.password)) || fail("用户名已占用",409);
}
function changed(result: unknown) {
  if (!result) fail("记录不存在",404);
  return { ok:true };
}

// Mounted inside the existing Core administrator scope.
export function registerCommunityAdmin(admin: FastifyInstance) {
  admin.get("/users", r => db.members(search(r.query),offset(r.query)));
  admin.post("/users", r => create(r.body));
  admin.put<{ Params:{id:string}; Body:{displayName:string;password?:string;status:string} }>("/users/:id", async ({params,body}) => {
    const name = field(body?.displayName,50,"昵称");
    if (!["active","suspended"].includes(body.status)) fail("用户状态无效");
    const next = body.password ? await hash(body.password) : null;
    const user = db.updateMember(params.id,name,body.status,next) || fail("用户不存在",404);
    if (next || user.status !== "active") revoke(user.id);
    writeLog("info","更新普通用户",{id:user.id,status:user.status});
    return user;
  });
  admin.delete<{Params:{id:string}}>("/users/:id", ({params}) => {
    revoke(params.id);
    const result = changed(db.deleteMember(params.id));
    writeLog("info","删除普通用户",{id:params.id});
    return result;
  });
  admin.get("/articles", r => db.articles(search(r.query),offset(r.query)));
  admin.get<{Params:{id:string}}>("/articles/:id", r => db.article(r.params.id) || fail("文章不存在",404));
  const save = (id:string | null, body:any) => db.saveArticle(id,field(body?.title,140,"标题"),
    field(body?.body,100000,"正文"),body.published === true) || fail("文章不存在",404);
  admin.post("/articles", r => save(null,r.body));
  admin.put<{Params:{id:string}}>("/articles/:id", r => save(r.params.id,r.body));
  admin.delete<{Params:{id:string}}>("/articles/:id", r => changed(db.deleteArticle(r.params.id)));
  admin.get("/comments", r => db.comments(search(r.query),offset(r.query)));
  admin.put<{Params:{id:string};Body:{hidden:boolean}}>("/comments/:id", ({params,body}) => {
    if (typeof body?.hidden !== "boolean") fail("请选择评论状态");
    const result = changed(db.moderate(params.id,body.hidden));
    writeLog("info",body.hidden ? "隐藏评论" : "恢复评论",{id:params.id});
    return result;
  });
  admin.delete<{Params:{id:string}}>("/comments/:id", r => {
    const result = changed(db.deleteComment(r.params.id));
    writeLog("info","删除评论",{id:r.params.id});
    return result;
  });
}

// These routes inherit the private library session and write checks.
export function registerCommunity(app: FastifyInstance, library: {commentTitle(kind:string,id:string): Promise<string | undefined>}) {
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key,value] of sessions) if (value.expires <= now) sessions.delete(key);
    for (const [key,value] of limits) if (value.until <= now) limits.delete(key);
  },60_000);
  cleanup.unref();
  app.addHook("onClose",async () => clearInterval(cleanup));
  app.get("/member", request => ({ user:current(request) }));
  app.put<{Body:{displayName:string}}>("/member", request => {
    const user = current(request) || fail("请先登录",401);
    return {user:db.updateMember(user.id,field(request.body?.displayName,50,"昵称"),user.status,null)};
  });
  for (const action of ["register","login","logout"]) {
    app.post<{ Body:UserRegistration }>("/member/"+action, async (r,reply) => {
      const cookie = (value:string, seconds:number) => reply.header("Set-Cookie",
        `cucat_member=${value}; Path=/internal/library; HttpOnly; SameSite=Strict; Max-Age=${seconds}${r.protocol === "https" ? "; Secure" : ""}`);
      if (action === "logout") {
        sessions.delete(token(r));
        cookie("",0);
        return {user:null};
      }
      throttle("auth:"+r.ip,12);
      let user;
      if (action === "register") user = await create(r.body);
      else {
        const handle = field(r.body?.handle,32,"用户名");
        const password = r.body?.password;
        if (typeof password !== "string" || password.length > 128) fail("请输入密码");
        const account = db.credentials(handle);
        const [salt,expected] = account?.passwordHash.split(":") || ["",""];
        const derived = await derive(password,salt,64) as Buffer;
        if (!account || !timingSafeEqual(derived,Buffer.from(expected,"hex")) ||
            db.credentials(handle)?.passwordHash !== account.passwordHash) fail("用户名或密码错误",401);
        user = db.member(account.id);
      }
      if (!user || user.status !== "active") fail("账户已停用",403);
      const key = randomBytes(32).toString("hex");
      sessions.delete(token(r));
      sessions.set(key,{id:user.id,expires:Date.now()+604800000});
      cookie(key,604800);
      return {user};
    });
  }
  const published = (id:string) => {
    const article = db.article(id);
    if (!article?.published) fail("文章未发布或已删除");
    return article;
  };
  app.get("/articles", r => db.articles("",offset(r.query),true));
  app.get<{Params:{id:string}}>("/articles/:id", r => published(r.params.id));
  const title = async (target: CommentTarget) => {
    if (target.kind === "article") return published(target.id).title;
    return await library.commentTitle(target.kind,target.id) || fail("评论对象不存在");
  };
  app.get<{Params:CommentTarget}>("/comments/:kind/:id", async r => {
    await title(r.params);
    return db.comments("",offset(r.query),r.params);
  });
  app.post<{Params:CommentTarget;Body:{body:string}}>("/comments/:kind/:id", async r => {
    const text = field(r.body?.body,1000,"评论");
    const targetTitle = await title(r.params);
    const user = current(r) || fail("请先登录",401);
    throttle("comment:"+user.id,10);
    return db.addComment(user.id,r.params,targetTitle,text);
  });
}
