import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/refill-pum-buffer.mjs');
const dates = Array.from({ length: 40 }, (_, index) => new Date(Date.parse('2026-12-14T02:00:00Z') + (7 * Math.floor(index / 2) + 3 * (index % 2)) * 86400000).toISOString().slice(0, 10));
const before = new Date('2026-12-07T06:00:00Z');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const api = () => import('../scripts/refill-pum-buffer.mjs');

function campaign() {
  return {
    campaignId: 'pum-instagram-2026', target: { handle: 'pum_indonesia', channelId: '6a977f85065799be466f19c3', service: 'instagram', timezone: 'Asia/Makassar' },
    queueLimit: 10, brandStatus: 'pending',
    posts: dates.map((date, index) => {
      const id = String(index + 1).padStart(2, '0');
      const batch = index < 10 ? '2026-12-07-pum-instagram' : '2026-12-07-pum-instagram-30';
      const imageBytes = Buffer.alloc(46);
      Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(imageBytes);
      imageBytes.writeUInt32BE(1080, 16); imageBytes.writeUInt32BE(1350, 20); imageBytes[29] = index;
      Buffer.from('0000000049454e44ae426082', 'hex').copy(imageBytes, 34);
      const text = `Caption ${id} untuk usaha.`;
      return { id, slug: `${id}-topic`, dueAt: `${date}T02:00:00.000Z`, text, imageBytes, captionBytes: Buffer.from(`${text}\n`), imagePath: `batches/${batch}/images/${id}-topic.png`, captionPath: `batches/${batch}/captions/${id}-topic.md`, imageSha256: hash(imageBytes), captionSha256: hash(`${text}\n`), altText: `Ilustrasi ${id}` };
    }),
  };
}

function existing(post, overrides = {}) {
  return { id: `buffer-${post.id}`, channelId: 'channel-pum', text: post.text, dueAt: post.dueAt, status: 'scheduled', schedulingType: 'automatic', metadata: { type: 'post', shouldShareToFeed: true }, assets: [{ id: `asset-${post.id}`, mimeType: 'image/png', source: `https://buffer-media-uploads.s3.amazonaws.com/org-pum/asset-${post.id}`, status: 'ready' }], ...overrides };
}

function bindingStore(posts = []) {
  return {
    schemaVersion: 1,
    campaignId: 'pum-instagram-2026',
    posts: posts.map(post => ({ postId: post.id, bufferPostId: `buffer-${post.id}`, assetId: `asset-${post.id}`, imageSha256: post.imageSha256 })),
  };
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
  return { calls, fetchImpl, clock: () => before };
}

async function sourceFixture(t, change = () => {}) {
  const temp = await mkdtemp(path.join(tmpdir(), 'pum-source-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const spec = campaign();
  for (const post of spec.posts) {
    for (const key of ['imagePath', 'captionPath']) {
      const destination = path.join(temp, post[key]);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, key === 'imagePath' ? post.imageBytes : `${post.text}\n`);
    }
    delete post.text; delete post.imageBytes; delete post.captionBytes;
  }
  await change(spec, temp);
  await mkdir(path.join(temp, 'campaigns/pum-instagram-2026'), { recursive: true });
  await writeFile(path.join(temp, 'campaigns/pum-instagram-2026/campaign.json'), JSON.stringify(spec));
  return realpath(temp);
}

test('offline CLI validates all forty fixture source pairs without a token', async t => {
  const temp = await sourceFixture(t);
  await mkdir(path.join(temp, 'scripts'), { recursive: true });
  const fixtureScript = path.join(temp, 'scripts/refill-pum-buffer.mjs');
  await writeFile(fixtureScript, await readFile(script));
  const result = spawnSync(process.execPath, [fixtureScript, '--validate-only'], { cwd: temp, encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Validated 40/);
});

test('campaign fixes forty Monday and Thursday slots and pairs both batches without changing source bytes', async t => {
  const { loadCampaign } = await api();
  const temp = await sourceFixture(t);
  const loaded = await loadCampaign({ root: temp });
  assert.equal(loaded.posts.length, 40);
  assert.deepEqual(loaded.posts.map(p => p.dueAt), dates.map(date => date + 'T02:00:00.000Z'));
  assert.deepEqual([loaded.posts[0].dueAt, loaded.posts[9].dueAt, loaded.posts[10].dueAt, loaded.posts[19].dueAt, loaded.posts[20].dueAt, loaded.posts[29].dueAt, loaded.posts[30].dueAt, loaded.posts[39].dueAt], ['2026-12-14T02:00:00.000Z', '2027-01-14T02:00:00.000Z', '2027-01-18T02:00:00.000Z', '2027-02-18T02:00:00.000Z', '2027-02-22T02:00:00.000Z', '2027-03-25T02:00:00.000Z', '2027-03-29T02:00:00.000Z', '2027-04-29T02:00:00.000Z']);
  for (const post of loaded.posts) {
    assert.equal(post.text, (await readFile(path.join(temp, post.captionPath), 'utf8')).trim());
    assert.equal(hash(post.imageBytes), post.imageSha256);
    assert.equal(post.imageBytes.readUInt32BE(16), 1080);
    assert.equal(post.imageBytes.readUInt32BE(20), 1350);
  }
});

test('calendar helper pins the first Monday, first Thursday, next Monday and campaign close', async () => {
  const { campaignDueAt, CAMPAIGN_WINDOW } = await api();
  assert.equal(campaignDueAt(0), '2026-12-14T02:00:00.000Z');
  assert.equal(campaignDueAt(1), '2026-12-17T02:00:00.000Z');
  assert.equal(campaignDueAt(2), '2026-12-21T02:00:00.000Z');
  assert.equal(campaignDueAt(39), '2027-04-29T02:00:00.000Z');
  assert.equal(CAMPAIGN_WINDOW.closesAt, '2027-04-30T02:00:00.000Z');
  for (const value of [-1, 40, 1.5, '1', NaN]) assert.throws(() => campaignDueAt(value), RangeError);
});

test('changed image bytes, missing caption, mismatched pairing and wrong dimensions stop all forty source validation', async t => {
  const { loadCampaign } = await api();
  for (const defect of ['hash', 'missing', 'pairing', 'dimensions']) await t.test(defect, async t => {
    const temp = await sourceFixture(t, async (spec, temp) => {
      const last = spec.posts[39];
      if (defect === 'hash') await writeFile(path.join(temp, last.imagePath), 'changed');
      if (defect === 'missing') await rm(path.join(temp, last.captionPath));
      if (defect === 'pairing') last.captionPath = spec.posts[38].captionPath;
      if (defect === 'dimensions') {
        const bytes = await readFile(path.join(temp, last.imagePath)); bytes.writeUInt32BE(900, 16);
        last.imageSha256 = hash(bytes); await writeFile(path.join(temp, last.imagePath), bytes);
      }
    });
    await assert.rejects(loadCampaign({ root: temp }), /hash|missing|ENOENT|pair|dimensions|PNG/i);
  });
});

test('campaign rejects altered dates, duplicates, target changes and extra entries', async () => {
  const { validateCampaign } = await api();
  for (const change of [c => c.posts[0].dueAt = '2026-12-14T03:00:00.000Z', c => c.posts[1].id = '01', c => c.posts[1].text = c.posts[0].text, c => c.target.handle = 'alanawinatrudi', c => c.posts.push(c.posts[0])]) {
    const c = campaign(); change(c);
    assert.throws(() => validateCampaign(c));
  }
});

test('reconciliation is idempotent across forty sent posts and a complete first scheduled round', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign();
  assert.equal(selectPostsToCreate({ campaign: c, existingPosts: c.posts.slice(0, 10).map(p => existing(p)), now: before }).planned.length, 0);
  assert.equal(selectPostsToCreate({ campaign: c, existingPosts: c.posts.map(p => existing(p, { status: 'sent' })), now: new Date('2027-04-30') }).planned.length, 0);
});

test('capacity includes unrelated queued and sending posts', async () => {
  const { selectPostsToCreate } = await api();
  const other = Array.from({ length: 9 }, (_, n) => ({ id: `other-${n}`, dueAt: '2027-03-01T00:00:00Z', text: `Unrelated ${n}`, status: n ? 'scheduled' : 'sending' }));
  assert.deepEqual(selectPostsToCreate({ campaign: campaign(), existingPosts: other, now: before }).planned.map(p => p.id), []);
  other.push({ id: 'other-10', status: 'scheduled', text: 'Different', dueAt: null });
  assert.equal(selectPostsToCreate({ campaign: campaign(), existingPosts: other, now: before }).planned.length, 0);
});

test('missing overdue entries are reported and never caught up or replaced', async () => {
  const { selectPostsToCreate } = await api();
  const result = selectPostsToCreate({ campaign: campaign(), existingPosts: [], now: new Date('2026-12-14T02:15:00Z') });
  assert.deepEqual(result.expired.map(p => p.id), ['01']);
  assert.equal(result.planned.length, 0);
  assert.equal(selectPostsToCreate({ campaign: campaign(), existingPosts: [], now: new Date('2027-04-30') }).planned.length, 0);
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
  const { BufferClient, runRefill } = await api();
  const c = campaign();
  const wire = fakeFetch({ pages: [[existing(c.posts[0], { channelId: c.target.channelId })]], mediaBytes: c.posts[1].imageBytes });
  const client = new BufferClient({ token: 'secret', ...wire });
  await assert.rejects(runRefill({ client, campaign: c, bindings: bindingStore(), dryRun: false, now: before, clock: () => before }), /hash|image|review/i);
  assert.ok(wire.calls.every(call => !call.url.includes('uploads.buffer') && (call.options.method === 'GET' || !JSON.parse(call.options.body).query.includes('mutation'))));
});

test('a missing or substituted bound post blocks refill before any Buffer write', async t => {
  const { BufferClient, runRefill } = await api();
  const c = campaign();
  const scheduled = c.posts.slice(0, 9).map(post => existing(post, { channelId: c.target.channelId }));
  const [original] = scheduled;
  const sent = c.posts.slice(0, 10).map(post => existing(post, { channelId: c.target.channelId, status: 'sent' }));
  for (const [name, posts, bound, now, error] of [
    ['deleted future post', scheduled, c.posts[9], before, /bound.*missing/i],
    ['replacement post with the same date and caption', [{ ...original, id: 'replacement' }, ...scheduled.slice(1)], c.posts[0], before, /bound.*post.*identity/i],
    ['replacement asset with the same bytes', [{ ...original, assets: [{ ...original.assets[0], id: 'replacement' }] }, ...scheduled.slice(1)], c.posts[0], before, /bound.*asset.*identity/i],
    ['bound post with an edited caption and date', [{ ...original, dueAt: '2027-03-01T03:00:00Z', text: 'Unrelated caption' }, ...scheduled.slice(1)], c.posts[0], before, /caption\/date conflict/i],
    ['replacement sent predecessor', [{ ...sent[0], id: 'replacement' }, ...sent.slice(1)], c.posts[0], new Date('2027-01-14T02:15:00Z'), /bound.*post.*identity/i],
  ]) await t.test(name, async () => {
    const wire = fakeFetch({
      pages: [posts],
      mediaBytes: url => c.posts[Number(url.split('-').at(-1)) - 1].imageBytes,
    });
    const client = new BufferClient({ token: 'test-token', ...wire });
    await assert.rejects(runRefill({ client, campaign: c, bindings: bindingStore([bound]), dryRun: false, now, clock: () => now }), error);
    assert.ok(wire.calls.every(call => !call.url.includes('uploads.buffer') && (call.options.method === 'GET' || !JSON.parse(call.options.body).query.includes('mutation'))));
  });
});

test('a live upload crossing its deadline never creates a late post', async () => {
  const { BufferClient, runRefill } = await api();
  const c = campaign();
  const wire = fakeFetch();
  let reads = 0;
  const result = await runRefill({ client: new BufferClient({ token: 'secret', ...wire }), campaign: c, bindings: bindingStore(), dryRun: false, now: before, clock: () => new Date(reads++ ? '2026-12-14T02:00:01Z' : '2026-12-14T01:59:59Z') });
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
  const { BufferClient, runRefill } = await api();
  const wire = fakeFetch(), client = new BufferClient({ token: 'secret', ...wire });
  const result = await runRefill({ client, campaign: campaign(), bindings: bindingStore(), dryRun: true, now: before });
  assert.equal(result.planned.length, 10);
  assert.equal(result.created.length, 0);
  assert.ok(wire.calls.every(c => c.url === 'https://api.buffer.com' && !JSON.parse(c.options.body).query.includes('mutation')));
});

test('file upload transmits original bytes using tus and create attaches the returned asset ID', async () => {
  const { BufferClient } = await api();
  const c = campaign(), p = c.posts[0], wire = fakeFetch();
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
  const { BufferClient, runRefill } = await api();
  const c = campaign(), assets = new Map(), queued = [];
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
  const result = await runRefill({ client: new BufferClient({ token: 'secret', ...wire }), campaign: c, bindings: bindingStore(), dryRun: false, now: before, clock: () => before });
  assert.equal(result.created.length, 10);
  assert.deepEqual(result.bindings, {
    schemaVersion: 1, campaignId: 'pum-instagram-2026',
    posts: c.posts.slice(0, 10).map((p, i) => ({
      postId: p.id, bufferPostId: `queued-${i + 1}`, assetId: `uploaded-${i + 1}`, imageSha256: p.imageSha256,
    })),
  });
  assert.deepEqual(queued.map(p => p.dueAt), dates.slice(0, 10).map(d => `${d}T02:00:00.000Z`));
  assert.deepEqual(queued.map(p => p.text), c.posts.slice(0, 10).map(p => p.text));
  assert.equal(assets.size, 10);
  const repeatWire = fakeFetch({ pages: [queued], mediaBytes: url => assets.get(url.split('/').at(-1)) });
  const repeat = await runRefill({ client: new BufferClient({ token: 'secret', ...repeatWire }), campaign: c, bindings: result.bindings, dryRun: true, now: before });
  assert.equal(repeat.planned.length, 0);
  assert.equal(repeat.skipped.length, 10);
  assert.equal(repeat.created.length, 0);
  assert.deepEqual(repeat.bindings, result.bindings);
  const mediaRequests = repeatWire.calls.filter(call => call.options.method === 'GET');
  assert.equal(mediaRequests.length, 10);
  assert.ok(mediaRequests.every(call => !Object.keys(call.options.headers).some(k => k.toLowerCase() === 'authorization')));
});

test('partial failure records the first confirmed post and never continues to the third', async () => {
  const { BufferClient, runRefill } = await api();
  const c = campaign();
  let creates = 0;
  const wire = fakeFetch({ create: input => {
    if (++creates === 2) return json({ data: { createPost: { message: 'Remote private message is not logged' } } });
    return json({ data: { createPost: { post: existing({ id: '01', dueAt: input.dueAt, text: input.text }, { channelId: c.target.channelId, assets: [{ id: 'new-asset', mimeType: 'image/png' }] }) } } });
  } });
  await assert.rejects(runRefill({ client: new BufferClient({ token: 'secret', ...wire }), campaign: c, bindings: bindingStore(), dryRun: false, now: before, clock: () => before }), error => {
    assert.equal(error.failedCampaignId, '02');
    assert.deepEqual(error.createdPosts.map(p => p.campaignId), ['01']);
    assert.ok(!error.message.includes('private'));
    return true;
  });
  assert.equal(creates, 2);
  assert.equal(wire.calls.filter(call => call.url.includes('uploads.buffer')).length, 2);
});

test('a timeout after upload or create is not retried and later entries are untouched', async () => {
  const { BufferClient, runRefill } = await api();
  for (const phase of ['upload', 'create']) {
    const wire = fakeFetch({ [phase]: async () => { throw new Error('timeout with secret should never escape'); } });
    const client = new BufferClient({ token: 'secret', ...wire });
    await assert.rejects(runRefill({ client, campaign: campaign(), bindings: bindingStore(), dryRun: false, now: before, clock: () => before }), error => {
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
  const { BufferClient } = await api();
  const post = (campaign()).posts[0];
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
  const client = new BufferClient({ token: 'top-secret', clock: () => before, fetchImpl: async () => { calls++; return json({ error: 'top-secret' }, 429, { 'Retry-After': '753' }); } });
  await assert.rejects(client.discoverInstagramChannel(), error => /429.*753/.test(error.message) && !error.message.includes('top-secret'));
  assert.equal(calls, 1);
  const broken = new BufferClient({ token: 'secret', clock: () => before, fetchImpl: async () => json({ data: { posts: { edges: [], pageInfo: { hasNextPage: true, endCursor: null } } } }) });
  await assert.rejects(broken.listPosts({ organizationId: 'org', channelId: 'channel-pum' }), /pagination|cursor/i);
});

test('Buffer requests stop at the campaign cutoff and cap earlier requests to the time remaining', async t => {
  const { BufferClient } = await api();
  const close = new Date('2027-04-30T02:00:00.000Z');
  let now = new Date(close.getTime() - 125);
  let calls = 0;
  const timeout = t.mock.method(AbortSignal, 'timeout', () => new AbortController().signal);
  const client = new BufferClient({
    token: 'test-token',
    clock: () => now,
    maxRequests: 1,
    fetchImpl: async () => {
      calls++;
      now = close;
      return json({ data: { account: { organizations: [{ id: 'org-pum' }] } } });
    },
  });
  await assert.rejects(client.discoverInstagramChannel(), /campaign window closed/i);
  assert.equal(calls, 1);
  assert.equal(client.requests, 1);
  assert.deepEqual(timeout.mock.calls.map(call => call.arguments), [[125]]);
});

// These tests catch a vacancy-based refiller advancing rounds without ten proven sends.
test('the next round starts only after ten successful sends and ten free queue slots', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign();
  const sent = c.posts.slice(0, 10).map(p => existing(p, { status: 'sent' }));
  const now = new Date('2027-01-14T02:15:00Z');
  for (let free = 0; free < 10; free++) {
    const unrelated = Array.from({ length: 10 - free }, (_, i) => ({ id: `other-${i}`, text: `Other ${i}`, dueAt: null, status: i ? 'scheduled' : 'sending' }));
    assert.deepEqual(selectPostsToCreate({ campaign: c, existingPosts: [...sent, ...unrelated], now }).planned, [], `${free} slots must wait`);
  }
  assert.deepEqual(selectPostsToCreate({ campaign: c, existingPosts: sent, now }).planned.map(p => p.id), ['11', '12', '13', '14', '15', '16', '17', '18', '19', '20']);
  const notAllSent = sent.map((p, i) => i === 9 ? { ...p, status: 'sending' } : p);
  assert.equal(selectPostsToCreate({ campaign: c, existingPosts: notAllSent, now }).planned.length, 0);
});

test('a sent predecessor cannot advance the next round before its due time', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign();
  const existingPosts = c.posts.slice(0, 10).map(post => existing(post, { status: 'sent' }));
  assert.throws(() => selectPostsToCreate({ campaign: c, existingPosts, now: new Date('2027-01-14T01:59:59.999Z') }), /sent before.*due/i);
  const atDue = selectPostsToCreate({ campaign: c, existingPosts, now: new Date('2027-01-14T02:00:00.000Z') });
  assert.deepEqual(atDue.planned.map(post => post.id), ['11', '12', '13', '14', '15', '16', '17', '18', '19', '20']);
});

test('round boundaries advance exactly one fixed group of ten and stop after forty', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign();
  for (const [count, now, ids] of [
    [0, before, ['01', '10']],
    [10, new Date('2027-01-14T02:15:00Z'), ['11', '20']],
    [20, new Date('2027-02-18T02:15:00Z'), ['21', '30']],
    [30, new Date('2027-03-25T02:15:00Z'), ['31', '40']],
  ]) {
    const result = selectPostsToCreate({ campaign: c, existingPosts: c.posts.slice(0, count).map(p => existing(p, { status: 'sent' })), now });
    assert.equal(result.planned.length, 10); assert.equal(result.planned[0].id, ids[0]); assert.equal(result.planned[9].id, ids[1]);
  }
  assert.equal(selectPostsToCreate({ campaign: c, existingPosts: c.posts.map(p => existing(p, { status: 'sent' })), now: new Date('2027-04-30') }).planned.length, 0);
});

test('empty queues and deleted or missing predecessors never count as successful sends', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign(), now = new Date('2027-01-14T02:15:00Z');
  for (const existingPosts of [[], c.posts.slice(0, 9).map(p => existing(p, { status: 'sent' }))]) {
    const result = selectPostsToCreate({ campaign: c, existingPosts, now });
    assert.equal(result.planned.length, 0); assert.ok(result.expired.some(p => p.id === '10'));
  }
});

test('future-round scheduled posts, drafts and errors fail closed before a predecessor finishes', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign();
  for (const status of ['scheduled', 'sending', 'sent', 'draft', 'error', 'needs_approval']) {
    assert.throws(() => selectPostsToCreate({ campaign: c, existingPosts: [existing(c.posts[10], { status })], now: before }), /future|round|status|review/i);
  }
});

test('a partial current round recovers only its missing future entries with enough capacity', async () => {
  const { selectPostsToCreate } = await api();
  const c = campaign(), now = new Date('2027-01-14T02:15:00Z');
  const prior = c.posts.slice(0, 10).map(p => existing(p, { status: 'sent' }));
  const partial = c.posts.slice(10, 13).map(p => existing(p));
  assert.deepEqual(selectPostsToCreate({ campaign: c, existingPosts: [...prior, ...partial], now }).planned.map(p => p.id), ['14', '15', '16', '17', '18', '19', '20']);
  const other = { id: 'unrelated', status: 'scheduled', text: 'Other', dueAt: null };
  assert.equal(selectPostsToCreate({ campaign: c, existingPosts: [...prior, ...partial, other], now }).planned.length, 0);
  assert.equal(selectPostsToCreate({ campaign: c, existingPosts: [...prior, ...partial], now: new Date('2027-01-28T02:15:00Z') }).planned.length, 0);
});

test('the fortieth image is checked before even the first Buffer API read', async () => {
  const { runRefill } = await api();
  const c = campaign(); c.posts[39].imageBytes = Buffer.from('changed');
  let calls = 0;
  const client = { discoverInstagramChannel() { calls++; throw new Error('must not read'); } };
  await assert.rejects(runRefill({ client, campaign: c, bindings: bindingStore(), now: before }), /hash|PNG|image/i);
  assert.equal(calls, 0);
});

test('the fortieth loaded caption cannot be edited before the first Buffer API read', async () => {
  const { runRefill } = await api();
  const c = campaign(); c.posts[39].text = 'A changed caption.';
  let calls = 0;
  const client = { discoverInstagramChannel() { calls++; throw new Error('must not read'); } };
  await assert.rejects(runRefill({ client, campaign: c, bindings: bindingStore(), now: before }), /caption|hash/i);
  assert.equal(calls, 0);
});

test('only a successful live publisher execution writes a same-attempt verified binding receipt', async t => {
  const temp = await sourceFixture(t);
  await mkdir(path.join(temp, 'scripts'), { recursive: true });
  for (const name of ['refill-pum-buffer.mjs', 'pum-buffer-bindings.mjs']) {
    await writeFile(path.join(temp, 'scripts', name), await readFile(path.join(root, 'scripts', name)));
  }
  const posts = campaign().posts.slice(0, 10);
  await writeFile(path.join(temp, 'campaigns/pum-instagram-2026/buffer-bindings.json'), JSON.stringify(bindingStore(posts.slice(0, 1))));
  const candidates = posts.map(post => existing(post, { channelId: channel().id }));
  const wire = `
    import { readFile } from 'node:fs/promises';
    const { main } = await import('./scripts/refill-pum-buffer.mjs');
    const candidates = ${JSON.stringify(candidates)};
    const images = ${JSON.stringify(posts.map(post => post.imagePath))};
    globalThis.fetch = async (url, options) => {
      if (process.env.TEST_DEFECT === 'missing-file') throw new Error('Unexpected Buffer request with missing bindings');
      if (options.method === 'GET' && new URL(url).hostname.endsWith('.s3.amazonaws.com')) {
        if (process.env.TEST_DEFECT === 'image') return new Response('invalid image');
        const index = Number(url.split('-').at(-1)) - 1;
        return new Response(await readFile(images[index]));
      }
      if (url !== 'https://api.buffer.com') throw new Error('Unexpected request');
      const { query } = JSON.parse(options.body);
      if (query.includes('account {')) return Response.json({ data: { account: { organizations: [{ id: 'org-pum' }] } } });
      if (query.includes('channels(')) return Response.json({ data: { channels: [${JSON.stringify(channel())}] } });
      if (query.includes('posts(')) {
        if (process.env.TEST_DEFECT === 'replacement') candidates[0].id = 'replacement';
        return Response.json({ data: { posts: { edges: candidates.map(node => ({ node })), pageInfo: { hasNextPage: false } } } });
      }
      throw new Error('Unexpected Buffer operation');
    };
    await main({ clock: () => new Date('2026-12-14T00:00:00Z') });
  `;
  for (const [mode, dry, defect, shouldWrite] of [
    ['preview', 'true', '', false], ['failed', 'false', 'image', false], ['live', 'false', '', true],
    ['replacement', 'false', 'replacement', false], ['missing-file', 'false', 'missing-file', false],
  ]) {
    if (defect === 'missing-file') await rm(path.join(temp, 'campaigns/pum-instagram-2026/buffer-bindings.json'));
    const reportPath = path.join(temp, `${mode}.json`);
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', wire], {
      cwd: temp, encoding: 'utf8', env: { PATH: process.env.PATH, BUFFER_API_KEY: 'test-token', DRY_RUN: dry, TEST_DEFECT: defect, GITHUB_RUN_ID: '47952645062', GITHUB_RUN_ATTEMPT: '2', PUM_BINDINGS_REPORT: reportPath },
    });
    assert.equal(result.status, defect ? 1 : 0, result.stderr || mode);
    if (defect === 'replacement') assert.match(result.stderr, /bound.*post.*identity/i);
    if (defect === 'missing-file') assert.match(result.stderr, /(?:ENOENT.*buffer-bindings\.json|PUM bindings.*could not be read)/i);
    assert.doesNotMatch(result.stdout + result.stderr, /test-token|buffer-01|asset-01/);
    if (!shouldWrite) await assert.rejects(readFile(reportPath), { code: 'ENOENT' });
    else {
      const report = JSON.parse(await readFile(reportPath, 'utf8'));
      assert.equal(report.runId, '47952645062');
      assert.equal(report.runAttempt, 2);
      assert.ok(Date.now() - Date.parse(report.checkedAt) < 10_000);
      assert.deepEqual(report.bindings.posts, posts.map(post => ({ postId: post.id, bufferPostId: `buffer-${post.id}`, assetId: `asset-${post.id}`, imageSha256: post.imageSha256 })));
    }
  }
});
