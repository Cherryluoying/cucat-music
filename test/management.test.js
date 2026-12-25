import test from "node:test";
import assert from "node:assert/strict";
import { calendarDate, publishedLists } from "../core/server/curation.ts";
import { runIsolated } from "./management-fixture.mjs";

test("Shanghai daily schedule takes priority over rotation and skips drafts", () => {
  const date = calendarDate(new Date("2026-03-01T16:00:00Z"));
  assert.equal(date,"2026-03-02");
  const a = {kind:"daily-playlists",published:true,id:"a"};
  const b = {...a,id:"b"};
  const today = {kind:"daily",date,published:true,id:"c"};
  assert.equal(publishedLists([],date).daily,null);
  assert.equal(publishedLists([a,b,today],date).daily.id,"c");
  assert.notEqual(publishedLists([a,b,{...today,published:false}],date).daily.id,
    publishedLists([a,b],"2026-03-03").daily.id);
});

test("management and listener routes share persistent changes under separate sessions", () => runIsolated("management-api.mjs"));
