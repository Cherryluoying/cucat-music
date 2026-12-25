import crypto from 'node:crypto';
export function createSecretCodec(secret) {
  const key = secret ? crypto.createHash('sha256').update(secret).digest() : null;
  return {
    encrypt(value) {
      if (!value) return '';
      if (!key) throw new Error('后台配置密钥不可用');
      const iv = crypto.randomBytes(12),
        cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return `enc:v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${data.toString('base64url')}`;
    },
    decrypt(value) {
      if (!value?.startsWith('enc:v1:')) return value || '';
      if (!key) return '';
      try {
        const [, , iv, tag, data] = value.split(':');
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
        decipher.setAuthTag(Buffer.from(tag, 'base64url'));
        return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
      } catch {
        // Keep booting so credentials can be replaced from the admin console
        // after a key-file restore or legacy configuration migration.
        console.warn('Saved deployment credentials could not be decrypted. Re-enter them in the admin console.');
        return '';
      }
    },
  };
}
