import { describe, expect, it } from 'vitest';
import { createS3Storage } from './storage.js';

// Presigning is computed locally, so the real S3 implementation can be checked offline.
process.env.AWS_ACCESS_KEY_ID ??= 'test';
process.env.AWS_SECRET_ACCESS_KEY ??= 'test';

describe('S3 presigned URLs', () => {
  const storage = createS3Storage({
    bucket: 'petauto-test',
    region: 'il-central-1',
    endpoint: 'http://localstack:4566',
    publicEndpoint: 'http://localhost:4566',
    forcePathStyle: true,
  });

  it('upload URLs sign type and exact size, and carry no body checksum (regression)', async () => {
    const up = await storage.presignUpload('pets/p/photo/x.jpg', 'image/jpeg', 2048, 600);
    const url = new URL(up.url);
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
    // A checksum of the empty body here made every real upload fail with 400.
    expect([...url.searchParams.keys()].filter((k) => k.toLowerCase().includes('checksum'))).toEqual([]);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(up.headers).toEqual({ 'Content-Type': 'image/jpeg', 'Content-Length': '2048' });
  });

  it('uses the public endpoint in URLs given to clients', async () => {
    expect(
      (await storage.presignUpload('k', 'image/png', 1, 60)).url.startsWith('http://localhost:4566/petauto-test/k?'),
    ).toBe(true);
    expect((await storage.presignDownload('k', 60)).startsWith('http://localhost:4566/petauto-test/k?')).toBe(true);
  });

  it('download URLs force an attachment with the original (UTF-8) file name', async () => {
    const url = new URL(await storage.presignDownload('records/a/b/c', 300, 'צילום רנטגן.pdf'));
    expect(url.searchParams.get('response-content-disposition')).toBe(
      `attachment; filename*=UTF-8''${encodeURIComponent('צילום רנטגן.pdf')}`,
    );
  });
});
