<script setup lang="ts">
import { onMounted, ref } from "vue";
import type { Article, CommentDto, UserProfile } from "../../../model/index.ts";
import { useManagement, type AdminRequest } from "../management.ts";

const props = defineProps<{ kind:"users"|"articles"|"comments"; request:AdminRequest }>();
const { busy, error, message, run, send } = useManagement(props.request);
const endpoint = "/internal/admin/" + props.kind;
const q = ref(""), offset = ref(0), total = ref(0);
const users = ref<UserProfile[]>([]);
const articles = ref<Pick<Article,"id"|"title"|"published"|"updatedAt">[]>([]);
const comments = ref<(CommentDto & {hidden:boolean; title:string})[]>([]);
const author = ref({id:"",handle:"",displayName:"",status:"active",password:""});
const article = ref({id:"",title:"",body:"",published:false});
const date = (timestamp:number) => new Date(timestamp).toLocaleString();

async function load(start = 0) {
  const result = await props.request(endpoint + "?q=" + encodeURIComponent(q.value.trim()) + "&offset=" + start);
  total.value = result.total;
  if (start && start >= result.total) return load(Math.max(0, Math.floor((result.total-1)/30)*30));
  offset.value = start;
  if (props.kind === "users") users.value = result.items;
  else if (props.kind === "comments") comments.value = result.items;
  else articles.value = result.items;
}
function reset() {
  author.value = {id:"",handle:"",displayName:"",status:"active",password:""};
  article.value = {id:"",title:"",body:"",published:false};
  message.value = error.value = "";
}
function save() {
  const draft = props.kind === "users" ? author.value : article.value;
  run(async () => {
    await send(endpoint + (draft.id ? "/" + draft.id : ""), draft.id ? "PUT" : "POST",draft);
    reset();
    if (!draft.id) q.value = "";
    await load(draft.id ? offset.value : 0);
  }, "保存成功");
}
function remove(id:string, label:string) {
  if (!confirm("确定永久删除" + label + "？" + (props.kind !== "comments" ? "关联评论也会删除。" : ""))) return;
  run(async () => {
    await send(endpoint + "/" + id,"DELETE");
    if (author.value.id === id || article.value.id === id) reset();
    await load(offset.value);
  },"已删除");
}
function moderate(id:string, hidden:boolean) {
  run(async () => {
    await send(endpoint + "/" + id,"PUT",{hidden});
    await load(offset.value);
  }, hidden ? "已隐藏评论" : "已恢复评论");
}
onMounted(() => run(() => load()));
</script>

<template>
  <section class="settings-card manager">
    <form class="tools" @submit.prevent="run(() => load())">
      <input v-model="q" type="search" maxlength="120" :placeholder="kind === 'users' ? '用户名或昵称' : kind === 'articles' ? '标题或正文' : '评论、作者或对象名称'" />
      <button class="outline" :disabled="busy">搜索</button>
      <small>共 {{ total }} 条</small>
    </form>
    <p v-if="error" class="form-error banner" role="alert">{{ error }}</p>
    <p v-if="message" class="notice" role="status">{{ message }}</p>
    <fieldset :disabled="busy" :class="{ split:kind !== 'comments' }">
      <div>
        <div class="records">
          <button v-for="user in users" :key="user.id" class="record" :class="{chosen:author.id === user.id}"
            @click="reset(); author = {...user,password:''}">
            <strong>{{ user.displayName }}</strong>
            <span>@{{ user.handle }} · {{ user.status === 'active' ? '正常' : '已停用' }}</span>
            <small>{{ date(user.createdAt) }}</small>
          </button>
          <button v-for="row in articles" :key="row.id" class="record" :class="{chosen:article.id === row.id}"
            @click="run(async () => { article = await request(endpoint + '/' + row.id) })">
            <strong>{{ row.title }}</strong>
            <small>{{ row.published ? '已发布' : '草稿' }} · {{ date(row.updatedAt) }}</small>
          </button>
          <article class="discussion" v-for="row in comments" :key="row.id">
            <b>{{ row.author.displayName }}</b> @{{ row.author.handle }} · {{ row.title }}
            <small>{{ date(row.createdAt) }} · {{ row.hidden ? '已隐藏' : '公开' }}</small>
            <p>{{ row.body }}</p>
            <div class="tools">
              <button class="outline" @click="moderate(row.id,!row.hidden)">{{ row.hidden ? '恢复显示' : '隐藏' }}</button>
              <button class="outline danger" @click="remove(row.id,'这条评论')">删除</button>
            </div>
          </article>
          <p v-if="!total">{{ busy ? '加载中…' : '暂无匹配记录' }}</p>
        </div>
        <div class="tools" v-if="total > 30">
          <button class="outline" :disabled="!offset" @click="run(() => load(offset-30))">上一页</button>
          {{ offset/30 + 1 }} / {{ Math.ceil(total/30) }}
          <button class="outline" :disabled="offset+30 >= total" @click="run(() => load(offset+30))">下一页</button>
        </div>
      </div>
      <form v-if="kind === 'users'" @submit.prevent="save">
        <h3>{{ author.id ? '编辑用户' : '新建用户' }}</h3>
        <div class="form-grid">
          <label class="wide">用户名<input v-model.trim="author.handle" :readonly="!!author.id" required minlength="3" maxlength="32" placeholder="3–32 位字母、数字、短横线或下划线" /></label>
          <label class="wide">昵称<input v-model.trim="author.displayName" :required="!!author.id" maxlength="50" placeholder="默认使用用户名" /></label>
          <label class="wide">{{ author.id ? '重置密码' : '初始密码' }}<input v-model="author.password" autocomplete="new-password" type="password" :required="!author.id" minlength="10" maxlength="128" :placeholder="author.id ? '留空保留当前密码' : '至少 10 位'" /></label>
          <label v-if="author.id" class="wide">账号状态<select v-model="author.status"><option value="active">正常</option><option value="suspended">停用</option></select>
            <small>停用或重置密码后，此用户需要重新登录。</small>
          </label>
        </div>
        <div class="tools"><button class="save">{{ author.id ? '保存用户' : '创建用户' }}</button>
          <template v-if="author.id"><button type="button" class="outline" @click="reset">新建用户</button>
          <button type="button" class="outline danger" @click="remove(author.id,'用户 '+author.handle)">删除用户</button></template>
        </div>
      </form>
      <form v-else-if="kind === 'articles'" @submit.prevent="save">
        <h3>{{ article.id ? '编辑文章' : '撰写文章' }}</h3>
        <div class="form-grid">
          <label class="wide">标题<input v-model="article.title" required maxlength="140" /></label>
          <label class="wide">正文<textarea v-model="article.body" required maxlength="100000" rows="14" placeholder="支持纯文本和换行"></textarea></label>
          <label class="wide check"><input v-model="article.published" type="checkbox" />发布到音乐库</label>
        </div>
        <div class="tools">
          <button class="save">{{ article.published ? '保存并发布' : '保存为草稿' }}</button>
          <template v-if="article.id"><button class="outline" type="button" @click="reset">新建文章</button>
          <button class="outline danger" type="button" @click="remove(article.id,'文章及其评论')">删除文章</button></template>
        </div>
      </form>
    </fieldset>
  </section>
</template>
