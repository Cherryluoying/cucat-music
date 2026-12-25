<script setup lang="ts">
import { ref } from "vue";
import type { UserProfile, Article, CommentDto, CommentTarget } from "../../../../model/index.ts";
import { api } from "../lib/storage.ts";

const modal = ref<HTMLDialogElement>();
const page = ref<"account"|"articles"|"comments">("articles");
const user = ref<UserProfile|null>(null);
const registering = ref(false), busy = ref(false), error = ref("");
const handle = ref(""), password = ref(""), displayName = ref("");
const target = ref<CommentTarget>();
const title = ref(""), body = ref(""), text = ref("");
const articles = ref<(Article & {summary:string})[]>([]);
const comments = ref<CommentDto[]>([]);
const offset = ref(0), total = ref(0);
const format = (timestamp:number) => new Date(timestamp).toLocaleDateString();
function show() {
  if (!modal.value?.open) modal.value?.showModal();
}
async function run(action:()=>Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try { await action(); }
  catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    if ((e as {status:number}).status === 401) user.value = null;
  } finally { busy.value = false; }
}
async function member(action = "") {
  const options = action ? {
    method: action === "profile" ? "PUT" : "POST",
    body: JSON.stringify(action === "profile" ? {displayName:displayName.value} :
       action === "logout" ? {} : {handle:handle.value,password:password.value,displayName:displayName.value})
  } : {};
  const data = await api("/member" + (action && action !== "profile" ? "/" + action : ""),options);
  user.value = data.user;
  displayName.value = user.value?.displayName || "";
  password.value = "";
  registering.value = false;
}
function account() {
  show();
  page.value = "account";
  run(()=>member());
}
function open() {
  show();
  target.value = undefined;
  page.value = "articles";
  run(()=>load(0));
}
function path() {
  return "/comments/" + target.value!.kind + "/" + encodeURIComponent(target.value!.id);
}
async function load(start:number) {
  const isArticleList = page.value === "articles";
  const data = await api((isArticleList ? "/articles" : path()) + "?offset=" + start);
  if (isArticleList) articles.value = data.items;
  else comments.value = data.items;
  total.value = data.total;
  offset.value = start;
  modal.value?.scrollTo(0,0);
}
function discuss(kind:CommentTarget["kind"], item:{id:string;title?:string;name?:string}) {
  show();
  target.value = {kind,id:item.id};
  page.value = "comments";
  title.value = item.title || item.name || "";
  comments.value = [];
  text.value = body.value = "";
  total.value = 0;
  run(async () => {
    if (kind === "article") body.value = (await api("/articles/"+item.id)).body;
    await member();
    await load(0);
  });
}
function post() {
  run(async () => {
    await api(path(),{method:"POST",body:JSON.stringify({body:text.value})});
    text.value = "";
    await load(0);
  });
}
defineExpose({open,account,discuss});
</script>

<template>
  <dialog ref="modal" class="community" aria-label="音乐社区" @close="password = ''; target = undefined">
    <div class="bar">
      <button :disabled="busy" @click="open">音乐专栏</button>
      <button :disabled="busy" @click="account">用户中心</button>
      <button @click="modal?.close()">关闭</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <fieldset :disabled="busy">
      <template v-if="page === 'account'">
        <h2>{{ user ? '@'+ user.handle : registering ? '注册账号' : '用户登录' }}</h2>
        <form v-if="user" @submit.prevent="run(()=>member('profile'))">
          <label>昵称<input v-model.trim="displayName" required maxlength="50" /></label>
          <div class="bar">
            <button class="action">保存昵称</button>
            <button type="button" @click="run(()=>member('logout'))">退出登录</button>
          </div>
        </form>
        <form v-else @submit.prevent="run(()=>member(registering ? 'register' : 'login'))">
          <input v-model.trim="handle" placeholder="用户名，3–32 位字母、数字、短横线或下划线" autocomplete="username" minlength="3" maxlength="32" required />
          <input v-if="registering" v-model.trim="displayName" placeholder="昵称（选填）" maxlength="50" />
          <input v-model="password" placeholder="密码，至少 10 位" type="password" :autocomplete="registering ? 'new-password' : 'current-password'" minlength="10" maxlength="128" required />
          <div class="bar">
            <button class="action">{{ registering ? '注册并登录' : '登录' }}</button>
            <button type="button" @click="registering = !registering">{{ registering ? '已有账号' : '注册账号' }}</button>
          </div>
        </form>
        <button v-if="target" @click="page='comments'">返回评论</button>
      </template>
      <template v-if="page === 'articles'">
        <h2>音乐专栏</h2>
        <button class="entry" v-for="item in articles" :key="item.id" @click="discuss('article',item)">
          <strong>{{ item.title }}</strong> · {{ format(item.updatedAt) }}
          <p>{{ item.summary }}</p>
        </button>
        <p v-if="!busy && !articles.length">暂无已发布的文章</p>
      </template>
      <template v-if="page === 'comments'">
        <h2>{{ title }}</h2>
        <p v-if="body">{{ body }}</p>
        <h3>评论 · {{ total }}</h3>
        <form v-if="user" @submit.prevent="post">
          <textarea v-model.trim="text" rows="3" maxlength="1000" required placeholder="写下你的想法"></textarea>
          <button class="action" :disabled="!text">发表评论</button>
        </form>
        <button v-else @click="account">登录后发表评论</button>
        <article class="entry" v-for="row in comments" :key="row.id">
          <strong>{{ row.author.displayName }}</strong> · {{ format(row.createdAt) }}
          <p>{{ row.body }}</p>
        </article>
      </template>
      <div v-if="page !== 'account' && total > 30" class="bar">
        <button :disabled="!offset" @click="run(()=>load(offset-30))">上一页</button>
        <button :disabled="offset+30>=total" @click="run(()=>load(offset+30))">下一页</button>
      </div>
    </fieldset>
  </dialog>
</template>

<style scoped lang="scss">
.community {
  margin:auto; padding:24px; width:min(580px,94vw); max-height:80dvh;
  background:var(--cucat-surface,#fff); color:var(--cucat-text,#1c2940);
  border:none; border-radius:20px; overflow:auto; overflow-wrap:anywhere;
  &::backdrop {background:rgb(8 22 36 / .44)}
  fieldset {border:0; min-width:0; margin:0; padding:0}
  .bar {display:flex; align-items:center; gap:10px; flex-wrap:wrap}
  .bar button:last-child {margin-left:auto}
  p {white-space:pre-wrap; line-height:1.75; margin:10px 0}
  h2,h3 {margin:20px 0 12px}
  button {color:inherit; border:0; padding:10px 4px; background:none; cursor:pointer}
  .entry {display:block; text-align:left; width:100%; padding:16px 0; border-top:1px solid #939ba944}
  .action {padding:10px 18px; border-radius:15px; background:#265966; color:white}
  form {display:grid; gap:12px; margin:12px 0}
  input, textarea {width:100%; padding:12px; font:inherit; color:inherit; border:1px solid #939ba977; border-radius:12px; background:transparent}
  [role=alert] {color:#b9544a}
}
</style>
