import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { DecryptCommand, GenerateDataKeyCommand, KMSClient } from '@aws-sdk/client-kms';

export type EncryptionContext = Record<string, string>;

export interface DataKey {
  plaintext: Buffer; // 32 bytes; never persisted, never logged
  encrypted: Buffer; // safe to store
  keyId: string;
}

/**
 * The slice of a KMS we need for envelope encryption. The encryption context
 * is bound to the wrapped key: unwrapping with a different context fails, so a
 * wrapped DEK copied onto another pet's row is useless. AWS KMS also records
 * the context in CloudTrail.
 */
export interface KeyManagementService {
  generateDataKey(context: EncryptionContext): Promise<DataKey>;
  decryptDataKey(encrypted: Uint8Array, context: EncryptionContext): Promise<Buffer>;
}

export function createAwsKms(opts: {
  keyId: string;
  region: string;
  endpoint?: string | undefined;
}): KeyManagementService {
  const client = new KMSClient({ region: opts.region, ...(opts.endpoint ? { endpoint: opts.endpoint } : {}) });
  return {
    async generateDataKey(context) {
      const out = await client.send(
        new GenerateDataKeyCommand({ KeyId: opts.keyId, KeySpec: 'AES_256', EncryptionContext: context }),
      );
      if (!out.Plaintext || !out.CiphertextBlob || !out.KeyId) throw new Error('KMS returned an incomplete data key');
      return { plaintext: Buffer.from(out.Plaintext), encrypted: Buffer.from(out.CiphertextBlob), keyId: out.KeyId };
    },
    async decryptDataKey(encrypted, context) {
      const out = await client.send(
        new DecryptCommand({ CiphertextBlob: encrypted, EncryptionContext: context, KeyId: opts.keyId }),
      );
      if (!out.Plaintext) throw new Error('KMS returned no plaintext');
      return Buffer.from(out.Plaintext);
    },
  };
}

const canonical = (context: EncryptionContext) =>
  JSON.stringify(Object.fromEntries(Object.entries(context).sort(([a], [b]) => a.localeCompare(b))));

/**
 * Development/test stand-in that wraps keys with a local master key
 * (AES-256-GCM, context as AAD). Config refuses it in production.
 */
export function createLocalKms(masterKey: Buffer, keyId = 'local-master-key'): KeyManagementService {
  if (masterKey.length !== 32) throw new Error('Local KMS master key must be 32 bytes');
  return {
    async generateDataKey(context) {
      const plaintext = randomBytes(32);
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', masterKey, iv);
      cipher.setAAD(Buffer.from(canonical(context)));
      const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      return { plaintext, encrypted: Buffer.concat([iv, cipher.getAuthTag(), ct]), keyId };
    },
    async decryptDataKey(encrypted, context) {
      const buf = Buffer.from(encrypted);
      const decipher = createDecipheriv('aes-256-gcm', masterKey, buf.subarray(0, 12));
      decipher.setAAD(Buffer.from(canonical(context)));
      decipher.setAuthTag(buf.subarray(12, 28));
      return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
    },
  };
}
