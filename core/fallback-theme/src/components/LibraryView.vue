<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import Artwork from "../../../../shared/ui/components/Artwork.vue";
import SkyIcon from "../../../../shared/ui/components/SkyIcon.vue";
import TrackList from "./TrackList.vue";
import LibraryCommunity from "./LibraryCommunity.vue";
import type { CuratedList } from "../../../../model/index.ts";
const community = ref<InstanceType<typeof LibraryCommunity>>();
import PlaylistDialog from "./PlaylistDialog.vue";
import ArtistAvatar from "./ArtistAvatar.vue";
import { api } from "../lib/storage.ts";
import { artistKey, collectArtists, trackArtistNames } from "../../../../shared/artists.ts";
const props = defineProps({
  catalog: Object,
  currentId: String,
  loading: Boolean,
  refreshing: Boolean,
  error: String,
  query: String,
  active: Boolean,
});
const emit = defineEmits([
  "play",
  "favorite",
  "settings",
  "refresh",
  "clear-search",
  "enqueue",
  "play-next",
  "playlists",
  "search-artist",
]);
const page = ref("home"),
  albumId = ref(""),
  artistName = ref(""),
  artistTab = ref("songs"),
  albumQuery = ref(""),
  detailTab = ref("songs"),
  slide = ref(0),
  paused = ref(false),
  searchFocused = ref(false);
const playlistId = ref(""),
  playlistDialog = ref(null),
  playlistError = ref("");
const libraryScroll = ref(null);
let scrollSaveFrame = 0;
const scrollStoragePrefix = "music-library-scroll:";
const playlists = computed(() => props.catalog.playlists || []);
const selectedPlaylist = computed(() =>
  playlists.value.find((p) => p.id === playlistId.value)
);
const playlistTracks = computed(() => byIds(selectedPlaylist.value?.trackIds));
function openPlaylist(item) {
  saveScrollPosition();
  page.value = "playlists";
  playlistId.value = item.id;
  albumId.value = "";
  albumQuery.value = "";
  emit("clear-search");
  saveLocation();
  restoreScrollPosition();
}
function updatePlaylist({ playlist, deletedId }) {
  const items = playlists.value.filter((p) => p.id !== deletedId);
  if (playlist) {
    const index = items.findIndex((p) => p.id === playlist.id);
    if (index < 0) items.push(playlist);
    else items[index] = playlist;
  }
  emit("playlists", items);
  if (deletedId === playlistId.value) {
    playlistId.value = "";
    saveLocation(true);
  }
}
async function removePlaylistTrack(track) {
  playlistError.value = "";
  try {
    updatePlaylist({
      playlist: await api(`/playlists/${playlistId.value}/tracks/${track.id}`, {
        method: "DELETE",
      }),
    });
  } catch (e) {
    playlistError.value = e.message;
  }
}
function playTrack(track, list) {
  emit("play", track, selectedPlaylist.value ? playlistTracks.value : list);
}
function scrollStateKey() {
  const query = String(props.query || albumQuery.value || "").trim();
  return [
    page.value,
    albumId.value,
    artistName.value,
    playlistId.value,
    query,
    detailTab.value,
  ].join("|");
}
function saveScrollPosition() {
  if (scrollSaveFrame) {
    cancelAnimationFrame(scrollSaveFrame);
    scrollSaveFrame = 0;
  }
  const element = libraryScroll.value;
  if (!element) return;
  try {
    sessionStorage.setItem(
      `${scrollStoragePrefix}${scrollStateKey()}`,
      String(Math.max(0, Math.round(element.scrollTop)))
    );
  } catch {
    // Storage can be unavailable in private browsing; in-memory scrolling still works.
  }
}
function rememberScroll() {
  if (scrollSaveFrame) return;
  scrollSaveFrame = requestAnimationFrame(() => {
    scrollSaveFrame = 0;
    saveScrollPosition();
  });
}
async function restoreScrollPosition() {
  await nextTick();
  const element = libraryScroll.value;
  if (!element) return;
  let top = 0;
  try {
    top = Number(sessionStorage.getItem(`${scrollStoragePrefix}${scrollStateKey()}`)) || 0;
  } catch {
    top = 0;
  }
  element.scrollTop = Math.max(0, top);
}
function restoreLocation() {
  saveScrollPosition();
  const params = new URL(location.href).searchParams;
  page.value = ["favorites", "playlists"].includes(params.get("view"))
    ? params.get("view")
    : "home";
  if (params.get("view") === "artist") page.value = "artist";
  artistName.value = params.get("artist") || "";
  playlistId.value = page.value === "playlists" ? params.get("playlist") || "" : "";
  albumId.value = page.value === "home" ? params.get("album") || "" : "";
  albumQuery.value = params.get("q") || "";
  detailTab.value = params.get("tab") === "details" ? "details" : "songs";
  restoreScrollPosition();
}
function saveLocation(replace = false) {
  const url = new URL(location.href);
  for (const key of ["view", "album", "playlist", "artist", "q", "tab"])
    url.searchParams.delete(key);
  if (page.value !== "home") url.searchParams.set("view", page.value);
  if (playlistId.value) url.searchParams.set("playlist", playlistId.value);
  if (page.value === "artist" && artistName.value) url.searchParams.set("artist", artistName.value);
  if (albumId.value) url.searchParams.set("album", albumId.value);
  if (albumQuery.value) url.searchParams.set("q", albumQuery.value);
  if (detailTab.value === "details" && albumId.value)
    url.searchParams.set("tab", "details");
  if (url.href !== location.href)
    history[replace ? "replaceState" : "pushState"]({}, "", url);
}
restoreLocation();
watch([albumQuery, detailTab], () => saveLocation(true));
watch(
  () => props.loading,
  (loading) => {
    if (
      !loading &&
      !props.error &&
      albumId.value &&
      !props.catalog.albums.some((a) => a.id === albumId.value)
    ) {
      albumId.value = "";
      saveLocation(true);
    }
    if (!loading && !props.error && playlistId.value && !selectedPlaylist.value) {
      playlistId.value = "";
      saveLocation(true);
    }
    if (!loading && !props.error) restoreScrollPosition();
  }
);
watch(
  () => [page.value, albumId.value, artistName.value, playlistId.value, props.query, albumQuery.value, detailTab.value],
  () => restoreScrollPosition()
);
const selectedAlbum = computed(() =>
  props.catalog.albums.find((a) => a.id === albumId.value)
);
const home = computed(() => props.catalog.homepage || {});
const albums = computed(() =>
  props.catalog.albums.filter(
    (a) =>
      !a.isSingles &&
      (!props.query || `${a.title} ${props.catalog.tracks.filter(t => t.albumId === a.id).map(t => `${t.title} ${t.artist}`).join(' ')}`.toLowerCase().includes(props.query.toLowerCase()))
  )
);
const favoriteCount = computed(
  () => props.catalog.tracks.filter((t) => t.favorite).length
);
const tracks = computed(() =>
  (selectedPlaylist.value ? playlistTracks.value : props.catalog.tracks).filter(
    (t) =>
      (!albumId.value || t.albumId === albumId.value) &&
      (page.value !== "favorites" || t.favorite) &&
      `${t.title} ${t.artist} ${t.album}`
        .toLowerCase()
        .includes((props.query || albumQuery.value).toLowerCase())
  )
);
const searchTracks = computed(() => {
  const query = String(props.query || '').trim().toLowerCase();
  return query
    ? props.catalog.tracks.filter((track) =>
        `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(query)
      )
    : [];
});
const tracksById = computed(() => new Map(props.catalog.tracks.map((t) => [t.id, t])));
const byIds = (ids) => (ids || []).map((id) => tracksById.value.get(id)).filter(Boolean);
const featured = computed(() => {
  const { daily, rankings = [] } = props.catalog;
  const items:CuratedList[] = daily ? [daily,...rankings] : rankings;
  return items.map(item => ({ ...item, tracks:byIds(item.trackIds) })).filter(item => item.tracks.length);
});
const recommendations = computed(() =>
  home.value.recommendedTrackIds?.length
    ? byIds(home.value.recommendedTrackIds)
    : [...new Map(props.catalog.tracks.map((t) => [t.albumId, t])).values()].slice(0, 6)
);
const artists = computed(() => collectArtists(props.catalog.tracks, props.catalog.artists));
const searchArtists = computed(() => {
  const query = String(props.query || '').trim().toLowerCase();
  return query ? artists.value.filter((artist) => artist.name.toLowerCase().includes(query)) : [];
});
const searchAlbums = computed(() => String(props.query || '').trim() ? albums.value : []);
const selectedArtist = computed(() => {
  const key = artistKey(artistName.value);
  const configured = home.value.featuredArtist;
  const match = artists.value.find((artist) => artistKey(artist.name) === key);
  if (match) {
    return configured?.name && artistKey(configured.name) === key
      ? { ...match, name: configured.name, avatar: configured.avatar || match.avatar }
      : match;
  }
  return configured?.name && artistKey(configured.name) === key
    ? { name: configured.name, avatar: configured.avatar || '', count: 0 }
    : null;
});
const selectedArtistKey = computed(() => {
  const requested = artistKey(artistName.value);
  if (artists.value.some((artist) => artistKey(artist.name) === requested)) return requested;
  const configured = home.value.featuredArtist;
  if (configured?.name && artistKey(configured.name) === requested) {
    const source = artists.value.find((artist) => artistKey(artist.name) === requested);
    return source ? artistKey(source.name) : requested;
  }
  return requested;
});
const artistTracks = computed(() => selectedArtist.value
  ? props.catalog.tracks.filter((track) => trackArtistNames(track).some((name) => artistKey(name) === selectedArtistKey.value))
  : []);
const artistAlbums = computed(() => [...new Map(artistTracks.value.map((track) => [track.albumId, props.catalog.albums.find((album) => album.id === track.albumId)]).filter(([, album]) => album)).values()]);
const homepageArtists = computed(() => {
  const configured = home.value.featuredArtist;
  let result = artists.value;
  if (configured?.name?.trim()) {
    const key = artistKey(configured.name);
    const index = result.findIndex((artist) => artistKey(artist.name) === key);
    result = index < 0
      ? [{ name: configured.name.trim(), avatar: configured.avatar || '', count: 0 }, ...result]
      : result.map((artist, i) =>
    i === index
      ? { ...artist, name: configured.name.trim(), avatar: configured.avatar || artist.avatar }
      : artist
      );
  }
  if (home.value.artistSelection !== "custom") return result;
  const selected = new Set((home.value.artistNames || []).map(artistKey));
  const configuredKey = configured?.name?.trim() ? artistKey(configured.name) : "";
  const originalFeaturedKey = configuredKey && artists.value.find((artist) => artistKey(artist.name) === configuredKey)
    ? configuredKey
    : "";
  return result.filter((artist) => {
    const key = artistKey(artist.name);
    return selected.has(key) || (configuredKey && key === configuredKey && selected.has(originalFeaturedKey));
  });
});
const singles = computed(() =>
  home.value.singleSelection === "custom"
    ? byIds(home.value.singleTrackIds)
    : props.catalog.tracks.filter((t) => t.isSingle)
);
const slides = computed(() => {
  const custom = home.value.banners || [];
  if (custom.length)
    return custom
      .map((b) => {
        const item = (b.targetType === "album"
          ? props.catalog.albums
          : props.catalog.tracks
        ).find((t) => t.id === b.targetId);
        return item
          ? {
              ...b,
              title: b.title || item.title,
              subtitle:
                b.subtitle ||
                (b.targetType === "album" ? "整张专辑，慢慢听。" : item.artist),
              image: b.image || item.coverUrl,
            }
          : null;
      })
      .filter(Boolean);
  return props.catalog.albums
    .filter((a) => !a.isSingles)
    .slice(0, 3)
    .map((a) => ({
      id: a.id,
      title: a.title,
      subtitle: `${a.count} 首歌曲`,
      image: a.coverUrl,
      targetType: "album",
      targetId: a.id,
    }));
});
const banner = computed(() => slides.value[slide.value % (slides.value.length || 1)]);
const albumArtist = computed(
  () =>
    [
      ...new Map(
        props.catalog.tracks
          .filter((t) => t.albumId === albumId.value)
          .flatMap(trackArtistNames)
          .map((name) => [artistKey(name), name])
      ).values(),
    ].join(" / ") || "未知歌手"
);
let timer;
watch(
  () => [home.value.carouselInterval, slides.value.length],
  () => {
    clearInterval(timer);
    slide.value = 0;
    timer = setInterval(() => {
      if (props.active && !paused.value && !document.hidden && slides.value.length > 1)
        slide.value = (slide.value + 1) % slides.value.length;
    }, (home.value.carouselInterval || 6) * 1000);
  },
  { immediate: true }
);
watch(
  () => props.query,
  (value) => {
    if (value) {
      albumId.value = "";
      playlistId.value = "";
      artistName.value = "";
      page.value = "home";
      albumQuery.value = "";
      saveLocation(true);
    }
  }
);
onBeforeUnmount(() => {
  clearInterval(timer);
  if (scrollSaveFrame) cancelAnimationFrame(scrollSaveFrame);
  saveScrollPosition();
  window.removeEventListener("popstate", restoreLocation);
});
onMounted(() => {
  window.addEventListener("popstate", restoreLocation);
  restoreScrollPosition();
});
function navigate(view) {
  saveScrollPosition();
  page.value = view;
  albumId.value = "";
  playlistId.value = "";
  artistName.value = "";
  albumQuery.value = "";
  emit("clear-search");
  saveLocation();
  restoreScrollPosition();
}
function openAlbum(album) {
  saveScrollPosition();
  page.value = "home";
  playlistId.value = "";
  artistName.value = "";
  albumId.value = album.id;
  detailTab.value = "songs";
  albumQuery.value = "";
  emit("clear-search");
  saveLocation();
  restoreScrollPosition();
}
function openArtist(name) {
  saveScrollPosition();
  page.value = "artist";
  artistName.value = name;
  albumId.value = "";
  playlistId.value = "";
  albumQuery.value = "";
  artistTab.value = "songs";
  emit("clear-search");
  saveLocation();
  restoreScrollPosition();
}
function back() {
  navigate("home");
}
function activateBanner() {
  const b = banner.value;
  if (!b) return;
  if (b.targetType === "album") {
    const album = props.catalog.albums.find((a) => a.id === b.targetId);
    if (album) openAlbum(album);
  } else
    emit(
      "play",
      props.catalog.tracks.find((t) => t.id === b.targetId),
      props.catalog.tracks
    );
}
function turnSlide(delta) {
  slide.value = (slide.value + delta + slides.value.length) % slides.value.length;
}
defineExpose({ back, openArtist });
</script>
<template>
  <div class="library-layout" :class="{ 'album-open': selectedAlbum }">
    <aside class="sidebar">
      <span class="navigation-group">音乐</span
      ><button :class="{ selected: page === 'home' }" @click="navigate('home')">
        <SkyIcon name="home" />主页</button
      ><span class="navigation-group">我的音乐</span
      ><button :class="{ selected: page === 'favorites' }" @click="navigate('favorites')">
        <SkyIcon name="heart" />我喜欢的<span class="nav-count">{{
          favoriteCount
        }}</span></button
      ><button :class="{ selected: page === 'playlists' }" @click="navigate('playlists')">
        <SkyIcon name="playlist" />我的歌单<span class="nav-count">{{
          playlists.length
        }}</span>
      </button>
    </aside>
    <section class="library-main">
      <div
        class="library-scroll"
        ref="libraryScroll"
        @scroll="rememberScroll"
        :key="selectedPlaylist?.id || selectedAlbum?.id || page + Boolean(query)"
      >
        <div v-if="loading" class="notice">正在整理你的音乐收藏…</div>
        <div v-else-if="refreshing" class="notice" role="status">
          正在后台更新曲库，当前列表仍可浏览和播放。
        </div>
        <div v-if="error" class="error-notice">
          {{ error
          }}<button class="secondary" :disabled="loading" @click="emit('refresh')">
            重试
          </button>
        </div>
        <div v-if="catalog.warnings?.length" class="notice" role="status">
          {{ catalog.warnings.join("；") }}
        </div>
        <template v-if="page === 'home' && !albumId && query">
          <section class="search-results">
            <div class="search-results-heading">
              <div>
                <span class="album-eyebrow">SEARCH</span>
                <h1>搜索结果</h1>
              </div>
              <small>“{{ query }}”</small>
            </div>
            <section v-if="searchArtists.length" class="search-result-section">
              <div class="section-heading"><h2>歌手 <small>{{ searchArtists.length }}</small></h2></div>
              <div class="artist-grid search-artist-grid">
                <button v-for="artist in searchArtists" :key="artistKey(artist.name)" class="artist-card" @click="openArtist(artist.name)">
                  <ArtistAvatar :name="artist.name" :artists="[artist]" /><strong>{{ artist.name }}</strong><small>{{ artist.count }} 首歌曲</small>
                </button>
              </div>
            </section>
            <section v-if="searchAlbums.length" class="search-result-section">
              <div class="section-heading"><h2>专辑 <small>{{ searchAlbums.length }}</small></h2></div>
              <div class="album-grid search-album-grid">
                <button v-for="album in searchAlbums" :key="album.id" class="album-card" @click="openAlbum(album)">
                  <Artwork :cover="album.coverUrl" :title="album.title" /><strong>{{ album.title }}</strong><small>{{ album.count }} 首歌曲</small>
                </button>
              </div>
            </section>
            <section class="search-result-section">
              <div class="section-heading"><h2>歌曲 <small>{{ searchTracks.length }}</small></h2></div>
              <TrackList
                v-if="searchTracks.length"
                :tracks="searchTracks"
                :current-id="currentId"
                @play="playTrack"
                @favorite="emit('favorite', $event)"
                @settings="emit('settings', $event)"
                @play-next="emit('play-next', $event)"
                @add-playlist="playlistDialog = { track: $event }"
                @comment="community?.discuss('track',$event)"
                @artist="openArtist"
              />
              <div v-else-if="!searchArtists.length && !searchAlbums.length" class="empty-library">
                <SkyIcon name="search" /><h2>没有找到匹配内容</h2><p>换一个歌曲、歌手或专辑名称试试。</p>
              </div>
            </section>
          </section>
        </template>
        <template v-else-if="page === 'home' && !albumId">
          <template v-if="!query">
            <section
              v-if="banner"
              class="home-carousel"
              aria-label="精选轮播"
              @mouseenter="paused = true"
              @mouseleave="paused = false"
              @focusin="paused = true"
              @focusout="paused = false"
            >
              <button class="hero-banner" :key="banner.id" @click="activateBanner">
                <img
                  v-if="banner.image"
                  :src="banner.image"
                  alt=""
                  referrerpolicy="no-referrer"
                /><Artwork v-else class="banner-artwork" :title="banner.title" /><span
                  class="hero-shade"
                /><span class="hero-content"
                  ><span class="hero-tag">{{
                    banner.targetType === "album" ? "精选专辑" : "精选歌曲"
                  }}</span
                  ><strong>{{ banner.title }}</strong
                  ><small>{{ banner.subtitle }}</small
                  ><span class="banner-cta"
                    >{{ banner.targetType === "album" ? "探索专辑" : "立即聆听" }}
                    <SkyIcon name="forward" /></span
                ></span>
              </button>
              <template v-if="slides.length > 1"
                ><button
                  class="carousel-arrow prev"
                  aria-label="上一张轮播"
                  @click="turnSlide(-1)"
                >
                  <SkyIcon name="back" /></button
                ><button
                  class="carousel-arrow next"
                  aria-label="下一张轮播"
                  @click="turnSlide(1)"
                >
                  <SkyIcon name="forward" />
                </button>
                <div class="carousel-dots">
                  <button
                    v-for="(b, i) in slides"
                    :key="b.id"
                    :class="{ selected: slide % slides.length === i }"
                    :aria-label="`轮播第 ${i + 1} 张`"
                    :aria-pressed="slide % slides.length === i"
                    @click="slide = i"
                  /></div
              ></template>
            </section>
            <section class="section-heading community-links">
              <button class="text-button" @click="community?.open()">音乐专栏</button>
              <button class="text-button" @click="community?.account()">用户中心</button>
            </section>
            <section v-for="item in featured" :key="item.id" class="home-recommendations">
              <div class="section-heading">
                <h2>{{ item.kind === 'rankings' ? '排行榜' : '今日推荐' }} · {{ item.name }}</h2>
                <button class="text-button" @click="emit('play',item.tracks[0],item.tracks)">播放全部</button>
              </div>
              <p v-if="item.description">{{ item.description }}</p>
              <TrackList :tracks="item.tracks" :current-id="currentId" :compact="item.kind !== 'rankings'"
                @play="playTrack" @favorite="emit('favorite',$event)" @settings="emit('settings',$event)"
                @play-next="emit('play-next',$event)" @add-playlist="playlistDialog = {track:$event}"
                @artist="openArtist" @comment="community?.discuss('track',$event)" />
            </section>
            <section
              v-if="home.showRecommendations !== false && recommendations.length"
              class="home-recommendations"
            >
              <div class="section-heading">
                <h2>推荐歌曲 <SkyIcon name="forward" /></h2>
                <button
                  class="text-button"
                  @click="emit('play', recommendations[0], recommendations)"
                >
                  播放全部
                </button>
              </div>
              <TrackList
                :tracks="recommendations"
                :current-id="currentId"
                compact
                @play="playTrack"
                @favorite="emit('favorite', $event)"
                @settings="emit('settings', $event)"
                @play-next="emit('play-next', $event)"
                @add-playlist="playlistDialog = { track: $event }"
                @comment="community?.discuss('track',$event)"
                @artist="openArtist"
              />
            </section>
            <section v-if="home.showArtists !== false && homepageArtists.length" class="home-artists">
              <div class="section-heading"><h2>歌手</h2><small>从你的曲库中发现</small></div>
              <div class="artist-grid">
                <button v-for="artist in homepageArtists" :key="artistKey(artist.name)" class="artist-card" @click="openArtist(artist.name)">
                  <ArtistAvatar :name="artist.name" :artists="[artist]" /><strong>{{ artist.name }}</strong>
                </button>
              </div>
            </section>
          </template>
          <template v-if="home.showAlbums !== false || query">
            <div class="section-heading">
              <h2>
                {{ query ? "专辑搜索" : "专辑收藏" }} <small>{{ albums.length }}</small>
              </h2>
              <button class="text-button" :disabled="loading" @click="emit('refresh')">
                <SkyIcon name="refresh" />刷新曲库
              </button>
            </div>
            <div class="album-grid">
              <button
                v-for="album in albums"
                :key="album.id"
                class="album-card"
                @click="openAlbum(album)"
              >
                <Artwork :cover="album.coverUrl" :title="album.title" /><span
                  class="album-hover"
                  ><SkyIcon name="play" /></span
                ><strong>{{ album.title }}</strong
                ><small>{{ album.count }} 首歌曲</small>
              </button>
            </div>
          </template>
          <section
            v-if="!query && home.showSingles !== false && singles.length"
            class="home-singles"
          >
            <div class="section-heading">
              <h2>
                单曲收藏 <small>{{ singles.length }}</small>
              </h2>
              <button class="text-button" @click="emit('play', singles[0], singles)">
                播放全部
              </button>
            </div>
            <TrackList
              :tracks="singles"
              :current-id="currentId"
              @play="playTrack"
              @favorite="emit('favorite', $event)"
              @settings="emit('settings', $event)"
              @play-next="emit('play-next', $event)"
              @add-playlist="playlistDialog = { track: $event }"
              @comment="community?.discuss('track',$event)"
              @artist="openArtist"
            />
          </section>
        </template>
        <template v-if="page === 'artist'">
          <section v-if="selectedArtist" class="artist-detail">
            <div class="artist-detail-avatar">
              <ArtistAvatar :name="selectedArtist.name" :artists="[selectedArtist]" />
            </div>
            <div class="artist-detail-intro">
              <span class="album-eyebrow">歌手</span>
              <h1>{{ selectedArtist.name }}</h1>
              <p>{{ artistTracks.length }} 首歌曲 · {{ artistAlbums.length }} 张专辑</p>
              <button class="primary" :disabled="!artistTracks.length" @click="emit('play', artistTracks[0], artistTracks)">
                <SkyIcon name="play" />播放全部
              </button>
            </div>
          </section>
          <div v-if="selectedArtist" class="artist-tabs">
            <div>
              <button :class="{ selected: artistTab === 'songs' }" @click="artistTab = 'songs'">歌曲 <small>{{ artistTracks.length }}</small></button>
              <button :class="{ selected: artistTab === 'albums' }" @click="artistTab = 'albums'">专辑 <small>{{ artistAlbums.length }}</small></button>
            </div>
            <button class="text-button" @click="navigate('home')">返回主页</button>
          </div>
          <section v-if="selectedArtist && artistTab === 'albums' && artistAlbums.length" class="artist-albums">
            <div class="album-grid">
              <button v-for="album in artistAlbums" :key="album.id" class="album-card" @click="openAlbum(album)">
                <Artwork :cover="album.coverUrl" :title="album.title" /><strong>{{ album.title }}</strong><small>{{ album.count }} 首歌曲</small>
              </button>
            </div>
          </section>
          <TrackList
            v-if="selectedArtist && artistTab === 'songs' && artistTracks.length"
            :tracks="artistTracks"
            :current-id="currentId"
            @play="playTrack"
            @favorite="emit('favorite', $event)"
            @settings="emit('settings', $event)"
            @play-next="emit('play-next', $event)"
            @add-playlist="playlistDialog = { track: $event }"
            @comment="community?.discuss('track',$event)"
            @artist="openArtist"
          />
          <div v-else-if="!loading && !error && selectedArtist && ((artistTab === 'songs' && !artistTracks.length) || (artistTab === 'albums' && !artistAlbums.length))" class="empty-library"><SkyIcon name="user" /><h2>{{ artistTab === 'albums' ? '这个歌手还没有专辑' : '这个歌手还没有歌曲' }}</h2><p>返回主页选择其他歌手。</p></div>
          <div v-else-if="!loading && !error && !selectedArtist" class="empty-library"><SkyIcon name="user" /><h2>没有找到这个歌手</h2><p>返回主页选择其他歌手。</p></div>
        </template>
        <template v-if="page === 'playlists'">
          <p v-if="playlistError" class="error-notice" role="alert">
            {{ playlistError }}
          </p>
          <div v-if="!selectedPlaylist" class="section-heading">
            <h2>
              我的歌单 <small>{{ playlists.length }}</small>
            </h2>
            <button class="secondary" @click="playlistDialog = { create: true }">
              <SkyIcon name="add" />新建歌单
            </button>
          </div>
          <div v-if="!selectedPlaylist" class="album-grid playlist-grid">
            <button
              v-for="item in playlists"
              :key="item.id"
              class="album-card"
              @click="openPlaylist(item)"
            >
              <Artwork
                :cover="byIds(item.trackIds)[0]?.coverUrl"
                :title="item.name"
              /><span class="album-hover"><SkyIcon name="play" /></span
              ><strong>{{ item.name }}</strong
              ><small>{{ byIds(item.trackIds).length }} 首歌曲</small>
            </button>
          </div>
          <div v-if="!selectedPlaylist && !playlists.length" class="empty-library">
            <SkyIcon name="playlist" />
            <h2>创建你的第一份歌单</h2>
            <p>在歌曲旁点击添加图标，把喜欢的音乐收进歌单。</p>
          </div>
          <section v-if="selectedPlaylist" class="album-detail playlist-detail">
            <div class="album-jacket">
              <Artwork
                :cover="playlistTracks[0]?.coverUrl"
                :title="selectedPlaylist.name"
              />
            </div>
            <div class="album-intro">
              <span class="album-eyebrow">我的歌单</span>
              <h1>{{ selectedPlaylist.name }}</h1>
              <p class="playlist-description">
                {{ selectedPlaylist.description || "收藏此刻喜欢的音乐。" }}
              </p>
              <p>{{ playlistTracks.length }} 首歌曲</p>
              <button class="text-button" @click="community?.discuss('playlist',selectedPlaylist)">歌单评论</button>
              <div class="album-buttons">
                <button
                  class="primary"
                  :disabled="!playlistTracks.length"
                  @click="emit('play', playlistTracks[0], playlistTracks)"
                >
                  <SkyIcon name="play" />播放全部</button
                ><button
                  class="secondary"
                  @click="playlistDialog = { playlist: selectedPlaylist }"
                >
                  <SkyIcon name="more" />编辑歌单
                </button>
              </div>
            </div>
          </section>
          <div v-if="selectedPlaylist" class="album-tabs">
            <h2>
              歌曲 <small>{{ playlistTracks.length }}</small>
            </h2>
            <label class="album-search"
              ><SkyIcon name="search" /><input
                v-model="albumQuery"
                placeholder="搜索歌单"
                aria-label="搜索歌单内歌曲"
            /></label>
          </div>
        </template>
        <section v-if="selectedAlbum" class="album-detail">
          <div class="album-jacket">
            <div class="album-disc" />
            <Artwork :cover="selectedAlbum.coverUrl" :title="selectedAlbum.title" />
          </div>
          <div class="album-intro">
            <span class="album-eyebrow">专辑</span>
            <h1>{{ selectedAlbum.title }}</h1>
            <p class="album-byline">
              <ArtistAvatar :name="albumArtist" :artists="catalog.artists" /><button
                class="album-artist-link"
                @click="openArtist(albumArtist.split(' / ')[0])"
              >{{ albumArtist }}</button
              ><span v-if="selectedAlbum.releaseDate"
                >{{ selectedAlbum.releaseDate }} 发布</span
              ><span v-else>{{ selectedAlbum.count }} 首歌曲</span>
            </p>
            <div class="album-buttons">
              <button
                class="primary"
                :disabled="!tracks.length"
                @click="emit('play', tracks[0], tracks)"
              >
                <SkyIcon name="play" />播放全部</button
              ><button
                class="secondary"
                :disabled="!tracks.length"
                @click="emit('enqueue', tracks)"
              >
                <SkyIcon name="add" />加入播放列表</button
              ><button
                class="icon-button"
                aria-label="专辑封面与歌词设置"
                :disabled="!tracks.length"
                @click="emit('settings', tracks[0])"
              >
                <SkyIcon name="more" />
              </button>
            </div>
          </div>
        </section>
        <div v-if="page === 'favorites'" class="favorites-banner">
          <div class="favorites-art"><SkyIcon name="heart" /></div>
          <div>
            <small>MY COLLECTION</small>
            <h2>我喜欢的音乐</h2>
            <p>{{ favoriteCount }} 首，让热爱一直在。</p>
            <button
              class="primary"
              :disabled="!tracks.length"
              @click="emit('play', tracks[0], tracks)"
            >
              <SkyIcon name="play" />播放全部
            </button>
          </div>
        </div>
        <div v-if="selectedAlbum" class="album-tabs">
          <div>
            <button
              :class="{ selected: detailTab === 'songs' }"
              @click="detailTab = 'songs'"
            >
              歌曲 <sup>{{ selectedAlbum.count }}</sup></button
            ><button
              :class="{ selected: detailTab === 'details' }"
              @click="detailTab = 'details'"
            >
              专辑详情
            </button>
          </div>
          <label v-if="detailTab === 'songs'" class="album-search" :class="{ focused: searchFocused }"
            ><SkyIcon name="search" /><input
              v-model="albumQuery"
              placeholder="搜索"
              aria-label="搜索专辑内歌曲"
              @focus="searchFocused = true"
              @blur="searchFocused = false"
          /></label>
        </div>
        <button v-if="selectedAlbum" class="text-button" @click="community?.discuss('album',selectedAlbum)">专辑评论</button>
        <div v-if="selectedAlbum && detailTab === 'details'" class="album-description">
          <h2>专辑介绍</h2>
          <p>{{ selectedAlbum.description || "暂无专辑介绍。" }}</p>
          <p>{{ albumArtist }} · {{ selectedAlbum.count }} 首歌曲</p>
        </div>
        <template
          v-else-if="selectedAlbum || page === 'favorites' || selectedPlaylist"
        >
          <div v-if="query" class="section-heading">
            <h2>
              歌曲搜索 <small>{{ tracks.length }}</small>
            </h2>
          </div>
          <TrackList
            v-if="tracks.length"
            :tracks="tracks"
            :current-id="currentId"
            :album="Boolean(selectedAlbum)"
            :removable="Boolean(selectedPlaylist)"
            @play="playTrack"
            @favorite="emit('favorite', $event)"
            @settings="emit('settings', $event)"
            @play-next="emit('play-next', $event)"
            @add-playlist="playlistDialog = { track: $event }"
            @comment="community?.discuss('track',$event)"
            @remove-playlist-track="removePlaylistTrack"
            @artist="openArtist"
          />
          <div v-else-if="!loading && !error" class="empty-library">
            <SkyIcon :name="page === 'favorites' ? 'heart' : 'search'" />
            <h2>{{ page === "favorites" ? "把喜欢的音乐留在这里" : "没有找到歌曲" }}</h2>
            <p>
              {{
                page === "favorites"
                  ? "点击歌曲旁的爱心，收藏就会出现在这里。"
                  : "换一个关键词试试。"
              }}
            </p>
          </div>
        </template>
      </div>
    </section>
    <LibraryCommunity ref="community" />
    <PlaylistDialog
      v-if="playlistDialog"
      v-bind="playlistDialog"
      :playlists="playlists"
      @close="playlistDialog = null"
      @changed="updatePlaylist"
    />
  </div>
</template>
