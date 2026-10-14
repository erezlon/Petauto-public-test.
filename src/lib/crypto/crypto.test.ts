import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../db.js';
import { createLocalKms } from './kms.js';
import { createRecordCipher, type CipherSlot } from './record-cipher.js';

/** In-memory stand-in for the PetDataKey table. */
function fakeDb() {
  const rows = new Map<string, { petId: string; encryptedDek: Uint8Array; kmsKeyId: string }>();
  const petDataKey = {
    findUnique: vi.fn(async ({ where }: { where: { petId: string } }) => rows.get(where.petId) ?? null),
    findUniqueOrThrow: vi.fn(async ({ where }: { where: { petId: string } }) => rows.get(where.petId)!),
    create: vi.fn(async ({ data }: { data: { petId: string; encryptedDek: Uint8Array; kmsKeyId: string } }) => {
      if (rows.has(data.petId)) throw Object.assign(new Error('dup'), { code: 'P2002' });
      rows.set(data.petId, data);
      return data;
    }),
  };
  return { db: { petDataKey } as unknown as Db, rows, petDataKey };
}

const slot = (over: Partial<CipherSlot> = {}): CipherSlot => ({
  petId: 'pet-1',
  field: 'Visit.diagnosis',
  recordId: 'visit-1',
  ...over,
});

describe('local KMS', () => {
  it('binds wrapped keys to their encryption context', async () => {
    const kms = createLocalKms(randomBytes(32));
    const key = await kms.generateDataKey({ petId: 'a' });
    expect(await kms.decryptDataKey(key.encrypted, { petId: 'a' })).toEqual(key.plaintext);
    await expect(kms.decryptDataKey(key.encrypted, { petId: 'b' })).rejects.toThrow();
  });
});

describe('record cipher', () => {
  const setup = () => {
    const kms = createLocalKms(randomBytes(32));
    const spy = { generate: vi.spyOn(kms, 'generateDataKey'), decrypt: vi.spyOn(kms, 'decryptDataKey') };
    const store = fakeDb();
    return { cipher: createRecordCipher({ db: store.db, kms }), store, spy };
  };

  it('round-trips Hebrew, Arabic and English text', async () => {
    const { cipher } = setup();
    for (const text of ['דלקת אוזניים חיצונית', 'التهاب الأذن الخارجية', 'Otitis externa', '']) {
      const ct = await cipher.encrypt(slot(), text);
      if (text) expect(Buffer.from(ct).includes(Buffer.from(text))).toBe(false);
      expect(await cipher.decrypt(slot(), ct)).toBe(text);
    }
  });

  it('uses a fresh IV, so equal plaintexts give different ciphertexts', async () => {
    const { cipher } = setup();
    const a = await cipher.encrypt(slot(), 'same');
    const b = await cipher.encrypt(slot(), 'same');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it('rejects ciphertext moved to another field, record or pet', async () => {
    const { cipher } = setup();
    const ct = await cipher.encrypt(slot(), 'secret');
    await expect(cipher.decrypt(slot({ field: 'Visit.notes' }), ct)).rejects.toThrow();
    await expect(cipher.decrypt(slot({ recordId: 'visit-2' }), ct)).rejects.toThrow();
    await expect(cipher.decrypt(slot({ petId: 'pet-2' }), ct)).rejects.toThrow();
  });

  it('detects tampering', async () => {
    const { cipher } = setup();
    const ct = Buffer.from(await cipher.encrypt(slot(), 'secret'));
    ct[ct.length - 1]! ^= 0x01;
    await expect(cipher.decrypt(slot(), ct)).rejects.toThrow();
  });

  it('creates one key per pet and caches it', async () => {
    const { cipher, store, spy } = setup();
    await Promise.all([1, 2, 3, 4, 5].map((i) => cipher.encrypt(slot({ recordId: `v${i}` }), 'x')));
    await cipher.encrypt(slot({ petId: 'pet-2' }), 'x');
    expect(store.rows.size).toBe(2);
    expect(spy.generate).toHaveBeenCalledTimes(2);
    expect(spy.decrypt).not.toHaveBeenCalled(); // served from cache
  });

  it('reuses the stored key after a restart (fresh cache)', async () => {
    const kms = createLocalKms(randomBytes(32));
    const store = fakeDb();
    const ct = await createRecordCipher({ db: store.db, kms }).encrypt(slot(), 'persisted');
    expect(await createRecordCipher({ db: store.db, kms }).decrypt(slot(), ct)).toBe('persisted');
  });

  it('crypto-shreds: without the stored key, data is unrecoverable', async () => {
    const { cipher, store } = setup();
    const ct = await cipher.encrypt(slot(), 'secret');
    store.rows.delete('pet-1');
    cipher.forget('pet-1');
    await expect(cipher.decrypt(slot(), ct)).rejects.toThrow(/No data key/);
    expect(store.rows.has('pet-1')).toBe(false); // reading does not resurrect a key
  });

  it('passes null through the optional helpers', async () => {
    const { cipher } = setup();
    expect(await cipher.encryptOptional(slot(), null)).toBeNull();
    expect(await cipher.decryptOptional(slot(), null)).toBeNull();
  });
});
