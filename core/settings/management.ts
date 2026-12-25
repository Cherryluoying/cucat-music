import { ref } from "vue";

export type AdminRequest = (url:string, options?:RequestInit) => Promise<any>;
export type TrackSummary = {
  id:string; title:string; artist:string; album:string; hidden:boolean; hasLyrics:boolean;
};
export const libraryRoot = "/internal/admin/library";
export function matches(track:TrackSummary, search:string) {
  return [track.title, track.artist, track.album].join(" ").toLowerCase().includes(search.trim().toLowerCase());
}
export function useManagement(request: AdminRequest) {
  const busy = ref(false);
  const error = ref("");
  const message = ref("");
  async function run(action:() => Promise<void>, success = "") {
    if (busy.value) return;
    busy.value = true;
    message.value = error.value = "";
    try {
      await action();
      message.value = success;
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
    } finally {
      busy.value = false;
    }
  }
  function send(path:string, method:string, body?:unknown) {
    return request(path, { method, ...(body === undefined ? {} : {
      headers: { "Content-Type":"application/json" }, body: JSON.stringify(body)
    }) });
  }
  return { busy,error,message,run,send };
}
