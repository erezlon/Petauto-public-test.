import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface PresignedUpload {
  url: string;
  method: 'PUT';
  /** Headers the client must send unchanged; they are part of the signature. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface ObjectStorage {
  presignUpload(key: string, contentType: string, sizeBytes: number, expiresInSec: number): Promise<PresignedUpload>;
  /** fileName sets Content-Disposition: attachment, so browsers download rather than render. */
  presignDownload(key: string, expiresInSec: number, fileName?: string): Promise<string>;
  head(key: string): Promise<{ sizeBytes: number; contentType: string | undefined } | null>;
  put(key: string, body: string | Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  /** Keys under a prefix, sorted ascending (S3 order). */
  list(prefix: string): Promise<string[]>;
}

export interface S3StorageOptions {
  bucket: string;
  region: string;
  /** Endpoint the server uses (LocalStack inside docker-compose). */
  endpoint?: string | undefined;
  /** Endpoint baked into presigned URLs; must be reachable by clients. Defaults to `endpoint`. */
  publicEndpoint?: string | undefined;
  forcePathStyle?: boolean;
}

/**
 * The bucket is private (Block Public Access) with default SSE-KMS encryption and
 * a TLS-only policy, configured in infrastructure. Access is only ever via
 * short-lived presigned URLs.
 */
export function createS3Storage(opts: S3StorageOptions): ObjectStorage {
  const makeClient = (endpoint: string | undefined) =>
    new S3Client({
      region: opts.region,
      ...(endpoint ? { endpoint } : {}),
      forcePathStyle: opts.forcePathStyle ?? false,
      // The SDK otherwise adds a CRC32 of the (empty) request body to presigned
      // PUT URLs, which makes every real client upload fail. Checksums only
      // where an operation requires them.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  const client = makeClient(opts.endpoint);
  const presigner =
    opts.publicEndpoint && opts.publicEndpoint !== opts.endpoint ? makeClient(opts.publicEndpoint) : client;
  const Bucket = opts.bucket;
  return {
    async presignUpload(key, contentType, sizeBytes, expiresInSec) {
      // ContentType and ContentLength are signed: S3 rejects a PUT whose
      // type or exact size differ from what we validated.
      const command = new PutObjectCommand({
        Bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: sizeBytes,
      });
      const url = await getSignedUrl(presigner, command, {
        expiresIn: expiresInSec,
        signableHeaders: new Set(['content-type', 'content-length']),
      });
      return {
        url,
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(sizeBytes),
        },
        expiresAt: new Date(Date.now() + expiresInSec * 1000),
      };
    },
    presignDownload: (key, expiresInSec, fileName) =>
      getSignedUrl(
        presigner,
        new GetObjectCommand({
          Bucket,
          Key: key,
          ...(fileName
            ? { ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}` }
            : {}),
        }),
        { expiresIn: expiresInSec },
      ),
    async head(key) {
      try {
        const out = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return {
          sizeBytes: out.ContentLength ?? 0,
          contentType: out.ContentType,
        };
      } catch (err) {
        if (err instanceof NotFound || (err as { name?: string }).name === 'NotFound') return null;
        throw err;
      }
    },
    async put(key, body, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    async get(key) {
      try {
        const out = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        return out.Body ? await out.Body.transformToByteArray() : null;
      } catch (err) {
        if (err instanceof NoSuchKey || (err as { name?: string }).name === 'NoSuchKey') return null;
        throw err;
      }
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const out = await client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken: token }));
        keys.push(...(out.Contents ?? []).map((o) => o.Key!).filter(Boolean));
        token = out.IsTruncated ? out.NextContinuationToken : undefined;
      } while (token);
      return keys.sort();
    },
  };
}

/** In-memory implementation for tests and offline development. */
export function createMemoryStorage(): ObjectStorage & {
  objects: Map<string, { body: Uint8Array; contentType: string }>;
} {
  const objects = new Map<string, { body: Uint8Array; contentType: string }>();
  return {
    objects,
    async presignUpload(key, contentType, sizeBytes, expiresInSec) {
      return {
        url: `memory://upload/${encodeURIComponent(key)}`,
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(sizeBytes),
        },
        expiresAt: new Date(Date.now() + expiresInSec * 1000),
      };
    },
    presignDownload: async (key, expiresInSec, fileName) =>
      `memory://download/${encodeURIComponent(key)}?ttl=${expiresInSec}${fileName ? `&filename=${encodeURIComponent(fileName)}` : ''}`,
    async head(key) {
      const o = objects.get(key);
      return o ? { sizeBytes: o.body.byteLength, contentType: o.contentType } : null;
    },
    async put(key, body, contentType) {
      objects.set(key, {
        body: typeof body === 'string' ? new TextEncoder().encode(body) : body,
        contentType,
      });
    },
    async delete(key) {
      objects.delete(key);
    },
    get: async (key) => objects.get(key)?.body ?? null,
    list: async (prefix) => [...objects.keys()].filter((k) => k.startsWith(prefix)).sort(),
  };
}
