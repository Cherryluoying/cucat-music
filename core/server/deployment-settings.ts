import path from 'node:path';
import {
  createSecretCodec
} from './secrets.ts';
import {
  stageDataDirectory
} from '../../data/data-location.ts';

const secretKeys = ['libraryEntryKey', 'openlistToken', 'openlistPassword', 'webdavPassword', 'ftpPassword'];
export function createDeploymentSettings(config, {
  getSetting,
  setSettings
}, {
  stageDirectory = stageDataDirectory
} = {}) {
  const defaults = {
    storageType: config.storageType || 'openlist',
    localRoot: config.localRoot || '',
    webdavUrl: config.webdavUrl || '',
    webdavUser: config.webdavUser || '',
    webdavPassword: config.webdavPassword || '',
    ftpHost: config.ftpHost || '',
    ftpPort: config.ftpPort || 21,
    ftpUser: config.ftpUser || 'anonymous',
    ftpPassword: config.ftpPassword || '',
    ftpRoot: config.ftpRoot || '/',
    ftpSecure: config.ftpSecure || false,
    ffmpegPath: config.ffmpegPath || 'ffmpeg',
    trustProxy: Boolean(config.trustProxy),
    libraryEntryKey: config.libraryEntryKey || config.adminEntryKey || '',
    openlistUrl: config.openlistUrl || '',
    openlistApiUrl: config.openlistApiUrl || '',
    openlistRoot: config.openlistRoot || '/',
    openlistToken: config.openlistToken || '',
    openlistPassword: config.openlistPassword || '',
  };
  const codec = createSecretCodec(config.configEncryptionKey);
  let saved;
  try {
    saved = JSON.parse(getSetting('deployment:v1', 'null'));
  } catch {
    saved = null;
  }
  let value = {
    ...defaults,
    ...saved
  };
  for (const key of secretKeys) value[key] = codec.decrypt(value[key]);
  let pendingDataDir = config.pendingDataDir || '';
  const activeTrustProxy = value.trustProxy;
  const apply = () => Object.assign(config, value, {
    trustProxy: activeTrustProxy
  });
  const persist = next => {
    const stored = {
      ...next
    };
    for (const key of secretKeys) stored[key] = codec.encrypt(stored[key]);
    setSettings({
      'deployment:v1': JSON.stringify(stored)
    });
  };
  if (!saved && config.configEncryptionKey) persist(value);
  apply();
  const publicValue = () => {
    const result = {
      ...value,
      dataDir: config.dataDir || '',
      pendingDataDir,
      dataMigrationError: config.dataMigrationError || '',
      activeTrustProxy
    };
    for (const key of secretKeys) {
      result[`${key}Configured`] = Boolean(result[key]);
      result[key] = '';
    }
    return result;
  };
  return {
    publicValue,
    async update(input) {
      const next = {
        ...value
      };
      for (const key of Object.keys(defaults)) {
        if (!(key in input) || secretKeys.includes(key)) continue;
        if (key === 'trustProxy') {
          if (typeof input[key] !== 'boolean') throw new Error('代理信任设置必须为开关');
          next[key] = input[key];
        } else if (key === 'ftpSecure') {
          if (![false, true, 'implicit'].includes(input[key])) throw new Error('FTP 加密方式无效');
          next[key] = input[key];
        } else if (key === 'ftpPort') {
          const n = Number(input[key]);
          if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('FTP 端口应为 1–65535');
          next[key] = n;
        } else {
          if (typeof input[key] !== 'string' || input[key].length > 2000 || /[\x00-\x1f]/.test(input[key])) throw new Error('配置字段格式无效');
          next[key] = input[key].trim();
        }
      }
      for (const key of secretKeys) {
        if (input[`clear_${key}`] === true) next[key] = '';
        else if (typeof input[key] === 'string' && input[key]) {
          if (input[key].length > 4000 || /[\x00-\x1f]/.test(input[key])) throw new Error('密钥长度或格式无效');
          next[key] = input[key];
        }
      }
      if (!['openlist', 'local', 'smb', 'nfs', 'webdav', 'ftp'].includes(next.storageType)) throw new Error('不支持的存储类型');
      for (const key of ['openlistUrl', 'openlistApiUrl', 'webdavUrl']) {
        if (!next[key]) continue;
        const url = new URL(next[key]);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('存储地址应为无凭据、无查询参数的 HTTP(S) 地址');
        next[key] = url.href.replace(/\/$/, '');
      }
      for (const key of ['openlistRoot', 'ftpRoot']) {
        if (!next[key].startsWith('/') || next[key].split('/').includes('..') || /[\\\x00-\x1f]/.test(next[key])) throw new Error('存储根目录必须是绝对路径且不能包含 ..');
        next[key] = path.posix.normalize(next[key]);
      }
      if (!next.ffmpegPath) throw new Error('请填写 FFmpeg 程序路径或命令名');
      if (['local', 'smb', 'nfs'].includes(next.storageType) && !path.isAbsolute(next.localRoot)) throw new Error('请填写服务器可访问的绝对目录路径');
      if (next.storageType === 'openlist' && !next.openlistUrl) throw new Error('请填写 OpenList 公开地址');
      if (next.storageType === 'webdav' && !next.webdavUrl) throw new Error('请填写 WebDAV 地址');
      if (next.storageType === 'ftp' && (!next.ftpHost || /[\s/@\\]/.test(next.ftpHost))) throw new Error('请填写 FTP 主机名或 IP，不包含协议和路径');
      if (input.libraryEntryKey && next.libraryEntryKey.length < 16) throw new Error('隐藏曲库入口密钥至少 16 个字符');
      for (const key of secretKeys) codec.encrypt(next[key]);
      if (input.dataDir && input.dataDir !== config.dataDir && input.dataDir !== pendingDataDir) {
        if (!config.rootDir) throw new Error('当前环境不支持迁移数据目录');
        stageDirectory(config.rootDir, config.dataDir, input.dataDir);
        pendingDataDir = path.resolve(input.dataDir);
      } else if (input.dataDir === config.dataDir && pendingDataDir) {
        stageDirectory(config.rootDir, config.dataDir, config.dataDir);
        pendingDataDir = '';
      }
      persist(next);
      value = next;
      apply();
      return publicValue();
    },
  };
}