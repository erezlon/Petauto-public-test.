import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { eraseNow } from '../helpers/erasure.js';
import { registerAdmin, registerUser, useHarness } from '../helpers/harness.js';
import { verified } from '../helpers/rewards.js';

const h = useHarness();

describe('feed, posts and comments', () => {
  it('posts and comments with detected text direction, newest-first feed, oldest-first comments', async () => {
    const dana = await verified(h, { firstName: 'דנה', lastName: 'לוי' });
    const sam = await verified(h, { firstName: 'Sam', lastName: 'Green' });
    const pet = await request(h.app).post('/v1/pets').set(dana.auth).send({ name: 'בונבון', species: 'DOG' });

    const p1 = await request(h.app)
      .post('/v1/posts')
      .set(dana.auth)
      .send({ body: 'בונבון חזר מהווטרינר 🐶', petId: pet.body.id })
      .expect(201);
    expect(p1.body).toMatchObject({
      dir: 'rtl',
      author: { displayName: 'דנה ל.' },
      pet: { name: 'בונבון' },
      mine: true,
    });
    const p2 = await request(h.app)
      .post('/v1/posts')
      .set(sam.auth)
      .send({ body: 'Any good dog parks in Haifa?', lang: 'en' })
      .expect(201);
    expect(p2.body.dir).toBe('ltr');

    const feed = await request(h.app).get('/v1/feed').set(dana.auth).expect(200);
    expect(feed.body.items.map((p: { id: string }) => p.id)).toEqual([p2.body.id, p1.body.id]);
    expect(feed.body.items[0].mine).toBe(false);

    await request(h.app)
      .post(`/v1/posts/${p1.body.id}/comments`)
      .set(sam.auth)
      .send({ body: 'Glad he is OK!' })
      .expect(201);
    await request(h.app).post(`/v1/posts/${p1.body.id}/comments`).set(dana.auth).send({ body: 'תודה!' }).expect(201);
    const comments = await request(h.app).get(`/v1/posts/${p1.body.id}/comments`).set(sam.auth).expect(200);
    expect(comments.body.items.map((c: { body: string; dir: string }) => [c.body, c.dir])).toEqual([
      ['Glad he is OK!', 'ltr'],
      ['תודה!', 'rtl'],
    ]);
    expect((await request(h.app).get(`/v1/posts/${p1.body.id}`).set(sam.auth)).body.commentCount).toBe(2);
  });

  it('paginates the feed', async () => {
    const u = await verified(h);
    for (let i = 0; i < 5; i++)
      await request(h.app)
        .post('/v1/posts')
        .set(u.auth)
        .send({ body: `post ${i}` })
        .expect(201);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const res = await request(h.app)
        .get('/v1/feed')
        .query({ limit: 2, ...(cursor ? { cursor } : {}) })
        .set(u.auth)
        .expect(200);
      seen.push(...res.body.items.map((p: { body: string }) => p.body));
      cursor = res.body.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(['post 4', 'post 3', 'post 2', 'post 1', 'post 0']);
  });

  it('requires a verified e-mail, own pets only, and lets authors and admins delete', async () => {
    const unverified = await registerUser(h);
    expect((await request(h.app).post('/v1/posts').set(unverified.auth).send({ body: 'hi' })).status).toBe(403);
    const a = await verified(h);
    const b = await verified(h);
    const bPet = await request(h.app).post('/v1/pets').set(b.auth).send({ name: 'x', species: 'CAT' });
    expect((await request(h.app).post('/v1/posts').set(a.auth).send({ body: 'hi', petId: bPet.body.id })).status).toBe(
      400,
    );
    expect((await request(h.app).post('/v1/posts').set(a.auth).send({ body: '' })).status).toBe(400);

    const post = await request(h.app).post('/v1/posts').set(a.auth).send({ body: 'mine' }).expect(201);
    expect((await request(h.app).delete(`/v1/posts/${post.body.id}`).set(b.auth)).status).toBe(404);
    await request(h.app).delete(`/v1/posts/${post.body.id}`).set(a.auth).expect(204);
    expect((await request(h.app).get(`/v1/posts/${post.body.id}`).set(a.auth)).status).toBe(404);
    expect((await h.deps.db.post.findUniqueOrThrow({ where: { id: post.body.id } })).body).toBe(''); // text scrubbed

    const admin = await registerAdmin(h);
    const other = await request(h.app).post('/v1/posts').set(b.auth).send({ body: 'spam spam' }).expect(201);
    await request(h.app).delete(`/v1/posts/${other.body.id}`).set(admin.auth).expect(204);
  });
});

describe('moderation', () => {
  it('auto-hides after 3 distinct reports; a moderator can restore or confirm', async () => {
    const author = await verified(h);
    const post = await request(h.app)
      .post('/v1/posts')
      .set(author.auth)
      .send({ body: 'questionable content' })
      .expect(201);
    expect(
      (await request(h.app).post(`/v1/posts/${post.body.id}/report`).set(author.auth).send({ reason: 'SPAM' })).status,
    ).toBe(400);

    const reporters = [await verified(h), await verified(h), await verified(h)];
    await request(h.app)
      .post(`/v1/posts/${post.body.id}/report`)
      .set(reporters[0]!.auth)
      .send({ reason: 'SPAM' })
      .expect(204);
    expect(
      (await request(h.app).post(`/v1/posts/${post.body.id}/report`).set(reporters[0]!.auth).send({ reason: 'ABUSE' }))
        .status,
    ).toBe(409);
    await request(h.app)
      .post(`/v1/posts/${post.body.id}/report`)
      .set(reporters[1]!.auth)
      .send({ reason: 'SPAM' })
      .expect(204);
    expect((await request(h.app).get('/v1/feed').set(author.auth)).body.items).toHaveLength(1); // 2 reports: still visible
    await request(h.app)
      .post(`/v1/posts/${post.body.id}/report`)
      .set(reporters[2]!.auth)
      .send({ reason: 'ANIMAL_CRUELTY', note: 'see photo' })
      .expect(204);
    expect((await request(h.app).get('/v1/feed').set(author.auth)).body.items).toHaveLength(0);

    const admin = await registerAdmin(h);
    const queue = await request(h.app).get('/v1/admin/moderation').set(admin.auth).expect(200);
    expect(queue.body.items[0]).toMatchObject({
      targetId: post.body.id,
      reportCount: 3,
      status: 'HIDDEN',
      notes: ['see photo'],
    });
    await request(h.app)
      .post('/v1/admin/moderation/resolve')
      .set(admin.auth)
      .send({ targetType: 'POST', targetId: post.body.id, action: 'DISMISS' })
      .expect(204);
    expect((await request(h.app).get('/v1/feed').set(author.auth)).body.items).toHaveLength(1);
    expect((await request(h.app).get('/v1/admin/moderation').set(admin.auth)).body.items).toHaveLength(0);
    expect((await request(h.app).get('/v1/admin/moderation').set(author.auth)).status).toBe(403);
  });

  it('comments can be reported and hidden by a moderator', async () => {
    const a = await verified(h);
    const b = await verified(h);
    const post = await request(h.app).post('/v1/posts').set(a.auth).send({ body: 'hello' }).expect(201);
    const c = await request(h.app)
      .post(`/v1/posts/${post.body.id}/comments`)
      .set(b.auth)
      .send({ body: 'rude words' })
      .expect(201);
    await request(h.app).post(`/v1/comments/${c.body.id}/report`).set(a.auth).send({ reason: 'ABUSE' }).expect(204);
    const admin = await registerAdmin(h);
    await request(h.app)
      .post('/v1/admin/moderation/resolve')
      .set(admin.auth)
      .send({ targetType: 'COMMENT', targetId: c.body.id, action: 'HIDE' })
      .expect(204);
    expect((await request(h.app).get(`/v1/posts/${post.body.id}/comments`).set(a.auth)).body.items).toHaveLength(0);
  });
});

describe('privacy', () => {
  it('erasure removes the user’s posts and comments', async () => {
    const a = await verified(h);
    const b = await verified(h);
    const post = await request(h.app).post('/v1/posts').set(a.auth).send({ body: 'my story' }).expect(201);
    await request(h.app)
      .post(`/v1/posts/${post.body.id}/comments`)
      .set(a.auth)
      .send({ body: 'my comment' })
      .expect(201);
    await eraseNow(h, a);
    expect((await request(h.app).get('/v1/feed').set(b.auth)).body.items).toHaveLength(0);
    const rows = await h.deps.db.comment.findMany({ where: { authorId: a.id } });
    expect(rows.every((r) => r.body === '' && r.deletedAt)).toBe(true);
  });
});
