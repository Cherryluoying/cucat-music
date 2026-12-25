export const homepageDefaults = {
  showAlbums: true,
  showSingles: true,
  showRecommendations: true,
  showArtists: true,
  artistSelection: 'auto',
  artistNames: [],
  featuredArtist: {
    name: '',
    avatar: ''
  },
  carouselInterval: 6,
  banners: [],
  recommendedTrackIds: [],
  singleTrackIds: [],
  singleSelection: 'auto',
};

export function coverValue(value) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || value.length > 7_000_000) throw new Error('图片大小超过限制');
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    /* Invalid URL. */
  }
  throw new Error('图片请上传 JPG/PNG/WebP，或填写 HTTPS 图片地址');
}

export function validateHomepage(body, catalog) {
  const invalid = message => {
    throw new Error(message);
  };
  const tracks = new Set(catalog.tracks.map(t => t.id)),
    albums = new Set(catalog.albums.map(a => a.id));
  const ids = (values, max) => {
    if (!Array.isArray(values) || values.length > max || values.some(id => !tracks.has(id))) invalid('选中的歌曲已不存在，请刷新曲库后重新选择');
    return [...new Set(values)];
  };
  const result = {
    ...homepageDefaults
  };
  for (const key of ['showAlbums', 'showSingles', 'showRecommendations', 'showArtists']) result[key] = body[key] !== false;
  result.artistSelection = body.artistSelection === 'custom' ? 'custom' : 'auto';
  const rawArtistNames = body.artistNames == null ? [] : body.artistNames;
  if (!Array.isArray(rawArtistNames) || rawArtistNames.length > 500) invalid('主页艺人选择无效');
  result.artistNames = [...new Set(rawArtistNames.map(name => String(name || '').trim()).filter(Boolean))];
  if (result.artistNames.some(name => name.length > 160)) invalid('主页艺人名称不能超过 160 个字符');
  const featured = body.featuredArtist && typeof body.featuredArtist === 'object' ? body.featuredArtist : {};
  const featuredName = String(featured.name || '').trim();
  if (featuredName.length > 160) invalid('主页艺人名称不能超过 160 个字符');
  result.featuredArtist = {
    name: featuredName,
    avatar: coverValue(featured.avatar || '')
  };
  const interval = Number(body.carouselInterval ?? 6);
  if (!Number.isInteger(interval) || interval < 3 || interval > 30) invalid('轮播间隔应为 3–30 秒');
  result.carouselInterval = interval;
  result.singleSelection = body.singleSelection === 'custom' ? 'custom' : 'auto';
  result.recommendedTrackIds = ids(body.recommendedTrackIds || [], 100);
  result.singleTrackIds = ids(body.singleTrackIds || [], 500);
  if (!Array.isArray(body.banners || []) || (body.banners || []).length > 12) invalid('最多添加 12 张轮播图');
  result.banners = (body.banners || []).map((banner, i) => {
    const targetType = banner.targetType === 'album' ? 'album' : 'track';
    if (!(targetType === 'album' ? albums : tracks).has(banner.targetId)) invalid(`第 ${i + 1} 张轮播图未选择有效的歌曲或专辑`);
    return {
      id: String(i + 1),
      title: String(banner.title || '').slice(0, 100),
      subtitle: String(banner.subtitle || '').slice(0, 240),
      image: coverValue(banner.image),
      targetType,
      targetId: banner.targetId
    };
  });
  if (JSON.stringify(result).length > 16_000_000) invalid('主页图片总大小过大，请压缩图片');
  return result;
}

// The production caller supplies the existing admin session gate. Library cookies
// do not grant access to homepage administration.
export async function registerLibraryAdminRoutes(app, library, requireAdmin) {
  await app.register(async admin => {
    admin.addHook('preHandler', requireAdmin);
    admin.addHook('onRequest', (_request, reply, done) => {
      reply.header('Cache-Control', 'no-store, private');
      done();
    });
    admin.setErrorHandler((error, _request, reply) => reply.code(error.statusCode || 400).send({
      error: error.message
    }));
    admin.get('/catalog', request => library.publicCatalog(request.query.refresh === '1'));
    admin.get('/tracks', () => library.adminTracks());
    admin.get('/tracks/:id', request => library.adminTrack(request.params.id));
    admin.delete('/tracks/:id', request => library.setTrackHidden(request.params.id, true));
    admin.post('/tracks/:id/restore', request => library.setTrackHidden(request.params.id, false));
    admin.get('/playlists', () => library.playlists());
    admin.post('/playlists', request => library.saveOrderedPlaylist(null, request.body || {}));
    admin.put('/playlists/:id', request => library.saveOrderedPlaylist(request.params.id, request.body || {}));
    admin.delete('/playlists/:id', request => library.deletePlaylist(request.params.id));
    admin.get('/curation/:kind', request => library.listCuration(request.params.kind));
    admin.post('/curation/:kind', request => library.saveCuration(request.params.kind, null, request.body || {}));
    admin.put('/curation/:kind/:id', request => library.saveCuration(request.params.kind, request.params.id, request.body || {}));
    admin.delete('/curation/:kind/:id', request => library.deleteCuration(request.params.kind, request.params.id));
    admin.get('/appearance', () => library.appearanceDefaults());
    admin.put('/appearance', request => library.saveAppearanceDefaults(request.body || {}));
    admin.get('/deployment', () => library.deployment());
    admin.put('/deployment', request => library.saveDeployment(request.body || {}));
    admin.post('/test-storage', () => library.testStorage());
    admin.get('/meting', () => library.settings());
    admin.put('/meting', request => library.saveSettings(request.body || {}));
    admin.put('/homepage', {
      bodyLimit: 20_000_000
    }, request => library.saveHomepage(request.body || {}));
    admin.put('/banners', { bodyLimit: 20_000_000 }, request => library.saveBanners(request.body || {}));
    admin.put('/directories', request => library.saveDirectories(request.body || {}));
    admin.put('/artists', {
      bodyLimit: 8_000_000
    }, request => library.saveArtist(request.body || {}));
    admin.put('/albums/:id', {
      bodyLimit: 8_000_000
    }, request => library.customizeAlbum(request.params.id, request.body || {}));
    admin.put('/tracks/:id', {
      bodyLimit: 8_000_000
    }, request => library.customize(request.params.id, request.body || {}));
    // The admin action is an explicit rematch, so it may retry a previous miss.
    admin.post('/metadata/:id', request => library.metadata(request.params.id, {
      coverOnly: true,
      force: true
    }));
  }, {
    prefix: '/internal/admin/library'
  });
}
