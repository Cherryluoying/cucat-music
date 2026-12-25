import { randomUUID } from "node:crypto";
import type { CuratedList, ListKind } from "../../model/index.ts";

export function validateTrackIds(input: unknown, tracks: {id:string}[]) {
  const valid = new Set(tracks.map(track => track.id));
  if (!Array.isArray(input) || input.length > 5000 || input.some(id => !valid.has(id))) {
    throw new Error("请移除失效歌曲，每个列表最多 5000 首");
  }
  return [...new Set<string>(input)];
}

export function calendarDate(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone:"Asia/Shanghai" }).format(date);
}

export function publishedLists(lists: CuratedList[], date = calendarDate()) {
  const live = lists.filter(item => item.published);
  const rotation = live.filter(item => item.kind === "daily-playlists");
  const day = Math.floor(Date.parse(date) / 86400000);
  const daily = live.find(item => item.kind === "daily" && item.date === date)
    ?? (rotation.length ? rotation[day % rotation.length] : null);
  return { daily, date, rankings:live.filter(item => item.kind === "rankings") };
}

export function createCuration({read,write,getCatalog}) {
  const all = (): CuratedList[] => read("curation",[]);
  function kindOf(kind: string): ListKind {
    if (kind !== "daily-playlists" && kind !== "daily" && kind !== "rankings") throw new Error("列表类型无效");
    return kind;
  }
  return {
    discovery(available:Set<string>) {
      const lists = all().filter(item => item.published).map(item => ({
        ...item,trackIds:item.trackIds.filter(id=>available.has(id))
      }));
      return publishedLists(lists.filter(item => item.trackIds.length));
    },
    listCuration(kind:string) {
      const type = kindOf(kind);
      return all().filter(item => item.kind === type);
    },
    async saveCuration(kind:string,id:string | null,body:Partial<CuratedList>) {
      const type = kindOf(kind);
      const name = String(body.name || "").trim();
      const description = String(body.description || "").trim();
      if (!name || name.length > 100 || description.length > 2000) throw new Error("名称应为 1–100 字，简介最多 2000 字");
      const date = type === "daily" ? String(body.date || "") : "";
      if (type === "daily" && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0,10) !== date)) throw new Error("日推日期无效");
      const trackIds = validateTrackIds(body.trackIds,(await getCatalog()).tracks);
      if (body.published && !trackIds.length) throw new Error("发布前请至少选择一首歌曲");
      const lists = all();
      const index = lists.findIndex(item => item.id === id && item.kind === type);
      if (id && index < 0) throw new Error("列表已删除");
      if (!id && lists.length >= 1000) throw new Error("已达到列表上限，请清理过期日推");
      if (date && lists.some(item => item.date === date && item.id !== id)) throw new Error("该日期已有日推，请编辑已有排期");
      const item = { id:id || randomUUID(),kind:type,name,description,date,trackIds,published:body.published === true };
      write("curation",id ? lists.map((old,i) => i === index ? item : old) : [...lists,item]);
      return item;
    },
    deleteCuration(kind:string,id:string) {
      const before = all();
      const after = before.filter(item => item.id !== id || item.kind !== kindOf(kind));
      if (after.length === before.length) throw new Error("列表不存在");
      write("curation",after);
      return {ok:true};
    }
  };
}
