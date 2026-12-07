import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/refill-pum-buffer.mjs');
const dates = ['2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-15'];
const before = new Date('2026-12-07T06:00:00Z');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const api = () => import('../scripts/refill-pum-buffer.mjs');

function campaign() {
  return {
    campaignId: 'pum-instagram-2026', target: { handle: 'pum_indonesia', channelId: '6a977f85065799be466f19c3', service: 'instagram', timezone: 'Asia/Makassar' },
    queueLimit: 10, brandStatus: 'pending',
    posts: dates.map((date, index) => {
      const id = String(index + 1).padStart(2, '0');
      return { id, slug: `${id}-topic`, dueAt: `${date}T02:00:00.000Z`, text: `Caption ${id} untuk usaha.`, imagePath: `batches/2026-12-07-pum-instagram/images/${id}-topic.png`, captionPath: `batches/2026-12-07-pum-instagram/captions/${id}-topic.md`, imageSha256: String(index).padStart(64, 'a'), captionSha256: 'b'.repeat(64), altText: `Ilustrasi ${id}` };
    }),
  };
}

function existing(post, overrides = {}) {
  return { id: `buffer-${post.id}`, channelId: 'channel-pum', text: post.text, dueAt: post.dueAt, status: 'scheduled', schedulingType: 'automatic', metadata: { type: 'post', shouldShareToFeed: true }, assets: [{ id: `asset-${post.id}`, mimeType: 'image/png', source: `https://buffer-media-uploads.s3.amazonaws.com/org-pum/asset-${post.id}`, status: 'ready' }], ...overrides };
}

function channel(overrides = {}) {
  return { id: '6a977f85065799be466f19c3', organizationId: 'org-pum', name: 'pum_indonesia', displayName: 'PUM Indonesia', service: 'instagram', type: 'business', timezone: 'Asia/Makassar', isDisconnected: false, isLocked: false, isQueuePaused: false, allowedActions: ['manageUpdates'], metadata: { defaultToReminders: false }, ...overrides };
}

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function fakeFetch({ channels = [channel()], pages = [[]], create, upload, mediaBytes } = {}) {
  const calls = [];
  let page = 0;
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.startsWith('https://buffer-media-uploads.s3.amazonaws.com/')) return new Response(typeof mediaBytes === 'function' ? mediaBytes(url) : mediaBytes, { headers: { 'Content-Type': 'image/png' } });
    if (url === 'https://uploads.buffer.com/uploads') return upload ? upload(options) : json({ id: 'new-asset', status: 'ready', type: 'image', mimeType: 'image/png', size: options.body.length, image: { width: 1080, height: 1350 } }, 201);
    assert.equal(url, 'https://api.buffer.com');
    const body = JSON.parse(options.body);
    if (body.query.includes('account {')) return json({ data: { account: { organizations: [{ id: 'org-pum' }] } } });
    if (body.query.includes('channels(')) return json({ data: { channels } });
    if (body.query.includes('posts(')) {
      const current = page++;
      assert.equal(body.variables.after, current ? `cursor-${current}` : null);
      return json({ data: { posts: { edges: pages[current].map(node => ({ node })), pageInfo: { hasNextPage: current < pages.length - 1, endCursor: `cursor-${current + 1}` } } } });
    }
    if (body.query.includes('createPost(')) {
      if (create) return create(body.variables.input);
      const input = body.variables.input;
      return json({ data: { createPost: { __typename: 'PostActionSuccess', post: { id: 'new-post', channelId: input.channelId, dueAt: input.dueAt, text: input.text, status: 'scheduled', schedulingType: 'automatic', metadata: input.metadata.instagram, assets: [{ id: input.assets[0].image.id, mimeType: 'image/png' }] } } } });
    }
    throw new Error('Unexpected operation');
  };
  return { calls, fetchImpl };
}

test('offline CLI validates all ten actual source images and captions without a token', () => {
  const result = spawnSync(process.execPath, [script, '--validate-only'], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Validated 10/);
});

test('campaign fixes ten Mondays at 10:00 Makassar and preserves all caption bytes', async () => {
  const { loadCampaign } = await api();
  const loaded = await loadCampaign({ root });
  assert.deepEqual(loaded.posts.map(p => p.dueAt), dates.map(d => `${d}T02:00:00.000Z`));
  for (const post of loaded.posts) {
    assert.equal(post.text, (await readFile(path.join(root, post.captionPath), 'utf8')).trim());
    assert.equal(hash(post.imageBytes), post.imageSha256);
    assert.equal(post.imageBytes.readUInt32BE(16), 1080);
    assert.equal(post.imageBytes.readUInt32BE(20), 1350);
  }
  assert.equal(loaded.brandStatus, 'pending');
});

test('changed image bytes, missing caption, mismatched pairing and wrong dimensions stop source validation', async t => {
  const { loadCampaign } = await api();
  for (const defect of ['hash', 'missing', 'pairing', 'dimensions']) await t.test(defect, async () => {
    const temp = await mkdtemp(path.join(tmpdir(), 'pum-source-'));
    try {
      const spec = JSON.parse(await readFile(path.join(root, 'campaigns/pum-instagram-2026/campaign.json'), 'utf8'));
      for (const post of spec.posts) {
        for (const key of ['imagePath', 'captionPath']) {
          const dest = path.join(temp, post[key]);
          await mkdir(path.dirname(dest), { recursive: true });
          await writeFile(dest, await readFile(path.join(root, post[key])));
        }
      }
      const first = spec.posts[0];
      if (defect === 'hash') await writeFile(path.join(temp, first.imagePath), 'changed');
      if (defect === 'missing') await rm(path.join(temp, first.captionPath));
      if (defect === 'pairing') first.captionPath = spec.posts[1].captionPath;
      if (defect === 'dimensions') {
        const bytes = await readFile(path.join(temp, first.imagePath));
        bytes.writeUInt32BE(900, 16);
        first.imageSha256 = hash(bytes);
        await writeFile(path.join(temp, first.imagePath), bytes);
      }
      await mkdir(path.join(temp, 'campaigns/pum-instagram-2026'), { recursive: true });
      await writeFile(path.join(temp, 'campaigns/pum-instagram-2026/campaign.json'), JSON.stringify(spec));
      await assert.rejects(loadCampaign({ root: temp }), /hash|missing|ENOENT|pair|dimensions|PNG/i);
    } finally { await rm(temp, { recursive: true, force: true }); }
  });
});

test('campaign rejects altered dates, duplicates, target changes and extra entries', async () => {
  const { validateCampaign } = await api();
  for (const change of [c => c.posts[0].dueAt = '2026-12-14T03:00:00.000Z', c => c.posts[1].id = '01', c => c.posts[1].text = c.posts[0].text, c => c.target.handle = 'alanawinatrudi', c => c.posts.push(c.posts[0])]) {
    const c = campaign(); change(c);
    assert.throws(() => validateCampaign(c));
  }
});

test('reconciliation is idempotent across all ten existing automatic posts', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign();
  assert.equal(selectPostsToCreate({ campaign: c, existingPosts: c.posts.map(p => existing(p)), now: before }).planned.length, 0);
  assert.equal(selectPostsToCreate({ campaign: c, existingPosts: c.posts.map(p => existing(p, { status: 'sent' })), now: new Date('2027-02-16') }).planned.length, 0);
});

test('capacity includes unrelated queued and sending posts', async () => {
  const { selectPostsToCreate } = await api();
  const other = Array.from({ length: 9 }, (_, n) => ({ id: `other-${n}`, dueAt: '2027-03-01T00:00:00Z', text: `Unrelated ${n}`, status: n ? 'scheduled' : 'sending' }));
  assert.deepEqual(selectPostsToCreate({ campaign: campaign(), existingPosts: other, now: before }).planned.map(p => p.id), ['01']);
  other.push({ id: 'other-10', status: 'scheduled', text: 'Different', dueAt: null });
  assert.equal(selectPostsToCreate({ campaign: campaign(), existingPosts: other, now: before }).planned.length, 0);
});

test('missing overdue entries are reported and never caught up or replaced', async () => {
  const { selectPostsToCreate } = await api();
  const result = selectPostsToCreate({ campaign: campaign(), existingPosts: [], now: new Date('2026-12-14T02:15:00Z') });
  assert.deepEqual(result.expired.map(p => p.id), ['01']);
  assert.equal(result.planned[0].id, '02');
  assert.equal(selectPostsToCreate({ campaign: campaign(), existingPosts: [], now: new Date('2027-02-16') }).planned.length, 0);
});

test('same caption at another date, occupied slot, duplicates, failures and reminders block before writes', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign(), p = c.posts[0];
  const cases = [[existing(p, { dueAt: '2027-03-01T02:00:00Z' })], [existing(p, { text: 'Unrelated content' })], [existing(p), existing(p, { id: 'duplicate' })], ...['error', 'needs_approval', 'draft'].map(status => [existing(p, { status })]), [existing(p, { schedulingType: 'notification', status: 'sent' })], [existing(p, { assets: [] })]];
  for (const existingPosts of cases) assert.throws(() => selectPostsToCreate({ campaign: c, existingPosts, now: before }), /conflict|duplicate|review|automatic|image/i);
});

test('edited captions and Stories cannot be accepted as the authorised feed post', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign(), p = c.posts[0];
  for (const change of [{ text: p.text.toUpperCase() }, { text: p.text.replaceAll(' ', '\n') }, { metadata: { type: 'story', shouldShareToFeed: false } }, { metadata: { type: 'post', shouldShareToFeed: false } }]) {
    assert.throws(() => selectPostsToCreate({ campaign: c, existingPosts: [existing(p, change)], now: before }), /caption|feed|review/i);
  }
});

test('a matching caption and date with different image bytes fails before any writes', async () => {
  const { BufferClient, runRefill, loadCampaign } = await api();
  const c = await loadCampaign({ root });
  const wire = fakeFetch({ pages: [[existing(c.posts[0], { channelId: c.target.channelId })]], mediaBytes: c.posts[1].imageBytes });
  const client = new BufferClient({ token: 'secret', ...wire });
  await assert.rejects(runRefill({ client, campaign: c, dryRun: false, now: before, clock: () => before }), /hash|image|review/i);
  assert.ok(wire.calls.every(call => !call.url.includes('uploads.buffer') && (call.options.method === 'GET' || !JSON.parse(call.options.body).query.includes('mutation'))));
});

test('a live upload crossing its deadline never creates a late post', async () => {
  const { BufferClient, runRefill, loadCampaign } = await api();
  const c = await loadCampaign({ root });
  const unrelated = Array.from({ length: 9 }, (_, i) => ({ id: `unrelated-${i}`, channelId: c.target.channelId, text: `Other ${i}`, dueAt: '2027-03-01T00:00:00Z', status: 'scheduled' }));
  const wire = fakeFetch({ pages: [unrelated] });
  let reads = 0;
  const result = await runRefill({ client: new BufferClient({ token: 'secret', ...wire }), campaign: c, dryRun: false, now: before, clock: () => new Date(reads++ ? '2026-12-14T02:00:01Z' : '2026-12-14T01:59:59Z') });
  assert.equal(result.created.length, 0);
  assert.deepEqual(result.expired.map(p => p.id), ['01']);
  assert.equal(wire.calls.filter(call => call.url === 'https://api.buffer.com' && JSON.parse(call.options.body).query.includes('mutation')).length, 0);
});

test('channel discovery requires one exact Instagram handle and a healthy automatic publishing channel', async () => {
  const { BufferClient } = await api();
  for (const channels of [[channel({ name: 'other', displayName: 'pum_indonesia' })], [channel(), channel()], [channel({ service: 'facebook' })], ...[{ isDisconnected: true }, { isLocked: true }, { isQueuePaused: true }, { timezone: 'Asia/Jakarta' }, { allowedActions: [] }, { type: 'profile' }, { type: null }].map(change => [channel(change)])]) {
    const client = new BufferClient({ token: 'test-secret', ...fakeFetch({ channels }) });
    await assert.rejects(client.discoverInstagramChannel(), /channel|timezone|automatic|Instagram|access|queue/i);
  }
  const client = new BufferClient({ token: 'test-secret', ...fakeFetch() });
  assert.equal((await client.discoverInstagramChannel()).channelId, '6a977f85065799be466f19c3');
});

test('the verified Buffer channel ID is pinned even if another channel has the same handle', async () => {
  const { BufferClient, validateCampaign } = await api();
  const c = campaign(); c.target.channelId = 'different-id';
  assert.throws(() => validateCampaign(c), /channel/i);
  const client = new BufferClient({ token: 'secret', ...fakeFetch({ channels: [channel({ id: 'different-id' })] }) });
  await assert.rejects(client.discoverInstagramChannel(), /channel/i);
});

test('all history pages are inspected including wrong-date captions beyond the first page', async () => {
  const { BufferClient, selectPostsToCreate } = await api();
  const c = campaign();
  const wire = fakeFetch({ pages: [[{ id: 'other', channelId: 'channel-pum', text: 'Other', status: 'sent' }], [existing(c.posts[0], { dueAt: '2027-03-01T02:00:00Z' })]] });
  const client = new BufferClient({ token: 'secret', ...wire });
  const posts = await client.listPosts({ organizationId: 'org-pum', channelId: 'channel-pum' });
  assert.equal(posts.length, 2);
  assert.throws(() => selectPostsToCreate({ campaign: c, existingPosts: posts, now: before }), /conflict/i);
});

test('read-only dry run makes no upload or create mutation', async () => {
  const { BufferClient, runRefill, loadCampaign } = await api();
  const wire = fakeFetch(), client = new BufferClient({ token: 'secret', ...wire });
  const result = await runRefill({ client, campaign: await loadCampaign({ root }), dryRun: true, now: before });
  assert.equal(result.planned.length, 10);
  assert.equal(result.created.length, 0);
  assert.ok(wire.calls.every(c => c.url === 'https://api.buffer.com' && !JSON.parse(c.options.body).query.includes('mutation')));
});

test('file upload transmits original bytes using tus and create attaches the returned asset ID', async () => {
  const { BufferClient, loadCampaign } = await api();
  const c = await loadCampaign({ root }), p = c.posts[0], wire = fakeFetch();
  const client = new BufferClient({ token: 'secret', ...wire });
  const asset = await client.uploadImage({ organizationId: 'org-pum', post: p });
  const result = await client.createScheduledImagePost({ channelId: 'channel-pum', post: p, assetId: asset.id });
  assert.equal(result.id, 'new-post');
  assert.equal(wire.calls[0].options.headers['Tus-Resumable'], '1.0.0');
  assert.equal(wire.calls[0].options.headers['Upload-Length'], String(p.imageBytes.length));
  assert.match(wire.calls[0].options.headers['Upload-Metadata'], /organizationId b3JnLXB1bQ==/);
  assert.deepEqual(wire.calls[0].options.body, p.imageBytes);
  assert.deepEqual(JSON.parse(wire.calls[1].options.body).variables.input, { channelId: 'channel-pum', text: p.text, dueAt: '2026-12-14T02:00:00.000Z', schedulingType: 'automatic', mode: 'customScheduled', assets: [{ image: { id: 'new-asset', metadata: { altText: p.altText } } }], metadata: { instagram: { type: 'post', shouldShareToFeed: true } } });
});

test('a full live refill creates ten exact posts and a repeat verifies ten originals without writes', async () => {
  const { BufferClient, runRefill, loadCampaign } = await api();
  const c = await loadCampaign({ root }), assets = new Map(), queued = [];
  const wire = fakeFetch({
    upload: options => {
      const id = `uploaded-${assets.size + 1}`;
      assets.set(id, options.body);
      return json({ id, status: 'ready', type: 'image', mimeType: 'image/png', size: options.body.length, image: { width: 1080, height: 1350 } }, 201);
    },
    create: input => {
      const post = { id: `queued-${queued.length + 1}`, channelId: input.channelId, text: input.text, dueAt: input.dueAt, status: 'scheduled', schedulingType: input.schedulingType, metadata: input.metadata.instagram, assets: [{ id: input.assets[0].image.id, mimeType: 'image/png', status: 'ready', source: `https://buffer-media-uploads.s3.amazonaws.com/org/${input.assets[0].image.id}` }] };
      queued.push(post);
      return json({ data: { createPost: { post } } });
    },
  });
  const result = await runRefill({ client: new BufferClient({ token: 'secret', ...wire }), campaign: c, dryRun: false, now: before, clock: () => before });
  assert.equal(result.created.length, 10);
  assert.deepEqual(queued.map(p => p.dueAt), dates.map(d => `${d}T02:00:00.000Z`));
  assert.deepEqual(queued.map(p => p.text), c.posts.map(p => p.text));
  assert.equal(assets.size, 10);
  const repeatWire = fakeFetch({ pages: [queued], mediaBytes: url => assets.get(url.split('/').at(-1)) });
  const repeat = await runRefill({ client: new BufferClient({ token: 'secret', ...repeatWire }), campaign: c, dryRun: true, now: before });
  assert.equal(repeat.planned.length, 0);
  assert.equal(repeat.skipped.length, 10);
  assert.equal(repeat.created.length, 0);
  const mediaRequests = repeatWire.calls.filter(call => call.options.method === 'GET');
  assert.equal(mediaRequests.length, 10);
  assert.ok(mediaRequests.every(call => !Object.keys(call.options.headers).some(k => k.toLowerCase() === 'authorization')));
});

test('partial failure records the first confirmed post and never continues to the third', async () => {
  const { BufferClient, runRefill, loadCampaign } = await api();
  const c = await loadCampaign({ root });
  let creates = 0;
  const wire = fakeFetch({ create: input => {
    if (++creates === 2) return json({ data: { createPost: { message: 'Remote private message is not logged' } } });
    return json({ data: { createPost: { post: existing({ id: '01', dueAt: input.dueAt, text: input.text }, { channelId: c.target.channelId, assets: [{ id: 'new-asset', mimeType: 'image/png' }] }) } } });
  } });
  await assert.rejects(runRefill({ client: new BufferClient({ token: 'secret', ...wire }), campaign: c, dryRun: false, now: before, clock: () => before }), error => {
    assert.equal(error.failedCampaignId, '02');
    assert.deepEqual(error.createdPosts.map(p => p.campaignId), ['01']);
    assert.ok(!error.message.includes('private'));
    return true;
  });
  assert.equal(creates, 2);
  assert.equal(wire.calls.filter(call => call.url.includes('uploads.buffer')).length, 2);
});

test('a timeout after upload or create is not retried and later entries are untouched', async () => {
  const { BufferClient, runRefill, loadCampaign } = await api();
  for (const phase of ['upload', 'create']) {
    const wire = fakeFetch({ [phase]: async () => { throw new Error('timeout with secret should never escape'); } });
    const client = new BufferClient({ token: 'secret', ...wire });
    await assert.rejects(runRefill({ client, campaign: await loadCampaign({ root }), dryRun: false, now: before, clock: () => before }), error => {
      assert.equal(error.failedCampaignId, '01');
      assert.match(error.message, /uncertain|review/i);
      assert.ok(!error.message.includes('secret'));
      return true;
    });
    assert.equal(wire.calls.filter(c => c.url.includes('uploads.buffer')).length, 1);
    assert.equal(wire.calls.filter(c => c.url === 'https://api.buffer.com' && JSON.parse(c.options.body).query.includes('createPost(')).length, phase === 'create' ? 1 : 0);
  }
});

test('failed or processing upload and non-scheduled create results fail clearly', async () => {
  const { BufferClient, loadCampaign } = await api();
  const post = (await loadCampaign({ root })).posts[0];
  for (const status of ['failed', 'processing']) {
    const client = new BufferClient({ token: 'secret', ...fakeFetch({ upload: () => json({ id: 'asset', status, type: 'image', mimeType: 'image/png' }, 201) }) });
    await assert.rejects(client.uploadImage({ organizationId: 'org-pum', post }), /ready|review/i);
  }
  const client = new BufferClient({ token: 'secret', ...fakeFetch({ create: input => json({ data: { createPost: { post: existing({ ...post }, { id: 'returned', status: 'needs_approval' }) } } }) }) });
  await assert.rejects(client.createScheduledImagePost({ channelId: 'channel-pum', post, assetId: 'asset-01' }), /scheduled|review/i);
});

test('rate limits and malformed pagination stop without replaying requests or leaking response bodies', async () => {
  const { BufferClient } = await api();
  let calls = 0;
  const client = new BufferClient({ token: 'top-secret', fetchImpl: async () => { calls++; return json({ error: 'top-secret' }, 429, { 'Retry-After': '753' }); } });
  await assert.rejects(client.discoverInstagramChannel(), error => /429.*753/.test(error.message) && !error.message.includes('top-secret'));
  assert.equal(calls, 1);
  const broken = new BufferClient({ token: 'secret', fetchImpl: async () => json({ data: { posts: { edges: [], pageInfo: { hasNextPage: true, endCursor: null } } } }) });
  await assert.rejects(broken.listPosts({ organizationId: 'org', channelId: 'channel-pum' }), /pagination|cursor/i);
});
