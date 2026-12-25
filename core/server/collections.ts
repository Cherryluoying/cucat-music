import {
  randomUUID,
  createHash
} from 'node:crypto';
import {
  coverValue
} from './homepage.ts';

// Collections belong to the existing personal library and use its SQLite settings.
export function createCollections({
  read,
  write,
  find
}) {
  const fail = (message, statusCode = 400) => {
    throw Object.assign(new Error(message), {
      statusCode
    });
  };
  const playlists = () => read('playlists', []);
  const get = id => playlists().find(p => p.id === id) || fail('歌单不存在', 404);
  const save = value => {
    write('playlists', playlists().map(p => p.id === value.id ? value : p));
    return value;
  };
  return {
    playlists,
    savePlaylist(id, body, orderedTrackIds?: string[]) {
      const old = id ? get(id) : {
        id: randomUUID(),
        trackIds: [],
        createdAt: Date.now()
      };
      const name = String(body.name ?? old.name ?? '').trim();
      const description = String(body.description ?? old.description ?? '').trim();
      if (!name || name.length > 100) fail('歌单名称应为 1–100 字');
      if (description.length > 2000) fail('歌单介绍不能超过 2000 字');
      const value = {
        ...old,
        name,
        description,
        trackIds: orderedTrackIds ?? old.trackIds,
        updatedAt: Date.now()
      };
      if (id) return save(value);
      if (playlists().length >= 100) fail('最多创建 100 个歌单');
      write('playlists', [...playlists(), value]);
      return value;
    },
    deletePlaylist(id) {
      get(id);
      write('playlists', playlists().filter(p => p.id !== id));
      return {
        ok: true
      };
    },
    async playlistTrack(id, trackId, remove = false) {
      // Validate before mutation; re-read after asynchronous lookup to retain concurrent additions.
      if (!remove) await find(trackId);
      const old = get(id);
      const ids = new Set(old.trackIds);
      if (remove) ids.delete(trackId);
      else ids.add(trackId);
      if (ids.size > 5000) fail('每个歌单最多收藏 5000 首歌曲');
      return save({
        ...old,
        trackIds: [...ids],
        updatedAt: Date.now()
      });
    },
    artists: () => read('artists', []),
    saveArtist(body) {
      const name = String(body.name || '').trim();
      if (!name || name.length > 160) fail('艺人名称应为 1–160 字');
      const id = createHash('sha256').update(name.toLocaleLowerCase()).digest('hex').slice(0, 24);
      const avatar = coverValue(body.avatar);
      const artists = read('artists', []).filter(a => a.id !== id);
      const value = {
        id,
        name,
        avatar
      };
      if (avatar) artists.push(value);
      if (artists.length > 1000) fail('最多配置 1000 位艺人');
      write('artists', artists);
      return value;
    },
  };
}
