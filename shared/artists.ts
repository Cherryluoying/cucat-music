// Filenames and manual metadata share one artist identity across mounts and views.
export function artistKey(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[\s.·・_\-]/g, '');
}

export function splitArtistNames(value, { inferSpaces = true } = {}) {
  const values = Array.isArray(value) ? value : [value];
  const names = new Map();
  for (const item of values) {
    if (typeof item !== 'string') continue;
    for (const part of item.split(/\s*(?:\/|&|,|，|、|\||;|；|\n)\s*/)) {
      const clean = part.trim().replace(/\s+/g, ' ');
      if (!clean) continue;
      // A whitespace-only collaboration such as “潘玮柏 G.E.M.邓紫棋 艾热 AIR”.
      // Split only at another Han-containing name, retaining Latin aliases on
      // the previous name. Never split English names simply on word count.
      const tokens = clean.replace(/([A-Za-z][A-Za-z.]*\.) (?=\p{Script=Han})/gu, '$1').split(' ');
      const hasHan = name => /\p{Script=Han}/u.test(name);
      const parts = [];
      if (inferSpaces && tokens.filter(hasHan).length > 1) {
        for (const token of tokens) {
          if (hasHan(token) || !parts.length) parts.push(token);
          else parts[parts.length - 1] += ` ${token}`;
        }
      } else parts.push(clean);
      for (const name of parts) {
        const key = artistKey(name);
        if (key && !names.has(key)) names.set(key, name);
      }
    }
  }
  return [...names.values()];
}

export function trackArtistNames(track) {
  // Explicit administrator input uses delimiters, not ambiguous space inference.
  return splitArtistNames(track?.artist, { inferSpaces: !track?.customArtist });
}

export function collectArtists(tracks = [], configured = []) {
  const avatars = new Map(configured.map(artist => [artistKey(artist.name), artist]));
  const artists = new Map();
  for (const track of tracks) {
    for (const name of trackArtistNames(track)) {
      const key = artistKey(name);
      if (['未知歌手', 'unknown', 'unknownartist'].includes(key)) continue;
      if (!artists.has(key)) artists.set(key, {
        name,
        avatar: avatars.get(key)?.avatar || '',
        count: 0,
      });
      artists.get(key).count++;
    }
  }
  // Do not truncate: artists on later mounts must remain discoverable.
  return [...artists.values()];
}
