import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCampaign } from '../scripts/refill-pum-buffer.mjs';

const api = () => import('../scripts/migrate-pum-buffer-schedule.mjs');
const start = Date.parse('2026-12-14T02:00:00.000Z');
const day = 86400000;
const oldDue = i => new Date(start + i * 7 * day).toISOString();
const newDue = i => new Date(start + (Math.floor(i / 2) * 7 + (i % 2) * 3) * day).toISOString();
const before = new Date('2026-12-09T06:00:00.000Z');
let loaded;
async function campaign() {
  loaded ??= await loadCampaign();
  return { ...loaded, target: { ...loaded.target }, posts: loaded.posts.map((p, i) => ({ ...p, dueAt: newDue(i) })) };
}

function remote(c, i, overrides = {}) {
  return { id: `buffer-${i + 1}`, channelId: c.target.channelId, text: c.posts[i].text,
    dueAt: oldDue(i), status: 'scheduled', schedulingType: 'automatic',
    metadata: { type: 'post', shouldShareToFeed: true },
    assets: [{ id: `asset-${i + 1}`, mimeType: 'image/png', source: `https://buffer.example/${i}`, status: 'ready' }], ...overrides };
}

function client(c, { posts = Array.from({ length: 10 }, (_, i) => remote(c, i)), failWrite, wrongWrite, failImage } = {}) {
  let state = structuredClone(posts);
  const calls = [];
  return {
    calls,
    state: () => state,
    async discoverInstagramChannel() { calls.push(['discover']); return { organizationId: 'org', channelId: c.target.channelId }; },
    async listPosts() { calls.push(['list']); return structuredClone(state); },
    async verifyImageAsset({ post, asset }) {
      calls.push(['verify', post.id, asset.id]);
      if (failImage === post.id) throw Error('Image hash mismatch');
    },
    async request(query, variables, options) {
      calls.push(['request', query, variables, options]);
      const { input } = variables;
      assert.deepEqual(Object.keys(input).sort(), ['dueAt', 'id', 'mode']);
      assert.equal(input.mode, 'customScheduled');
      assert.equal(options.mutation, true);
      if (failWrite === input.id) throw Error('Write outcome uncertain');
      const index = state.findIndex(p => p.id === input.id);
      state[index] = { ...state[index], dueAt: input.dueAt };
      const post = structuredClone(state[index]);
      if (wrongWrite === input.id) post.assets[0].id = 'replaced-image';
      return { editPost: { __typename: 'PostActionSuccess', post } };
    },
  };
}

test('dry migration verifies ten original images and plans only nine in-place date changes', async () => {
  const { runScheduleMigration } = await api();
  const c = await campaign(), wire = client(c);
  const result = await runScheduleMigration({ client: wire, campaign: c, now: before, clock: () => before });
  assert.equal(result.dryRun, true);
  assert.equal(result.planned.length, 9);
  assert.equal(result.updated.length, 0);
  assert.equal(wire.calls.filter(c => c[0] === 'verify').length, 10);
  assert.equal(wire.calls.filter(c => c[0] === 'request').length, 0);
  assert.deepEqual(result.planned.map(p => p.postId), ['02','03','04','05','06','07','08','09','10']);
});

test('live migration edits only id mode dueAt in ascending order and verifies all ten preserved identities', async () => {
  const { runScheduleMigration } = await api();
  const c = await campaign(), wire = client(c);
  const result = await runScheduleMigration({ client: wire, campaign: c, dryRun: false, now: before, clock: () => before });
  assert.equal(result.confirmed, true);
  assert.equal(result.updated.length, 9);
  assert.equal(result.bindings.posts.length, 10);
  assert.deepEqual(result.posts.map(p=>p.observedDueAt),Array.from({length:10},(_,i)=>newDue(i)));
  assert.deepEqual(wire.state().map(p => p.dueAt), Array.from({ length: 10 }, (_, i) => newDue(i)));
  assert.deepEqual(wire.calls.filter(c => c[0] === 'request').map(c => c[2].input.id), Array.from({length:9},(_,i)=>`buffer-${i+2}`));
  assert.ok(wire.calls.filter(c => c[0] === 'list').length >= 2);
  for (const [i, binding] of result.bindings.posts.entries()) {
    assert.equal(binding.bufferPostId, `buffer-${i+1}`); assert.equal(binding.assetId, `asset-${i+1}`);
    assert.equal(binding.imageSha256, c.posts[i].imageSha256);
  }
});

test('a mixed partial migration resumes only still-old dates without duplicating or changing assets', async () => {
  const { runScheduleMigration } = await api();
  const c = await campaign();
  const posts = Array.from({ length: 10 }, (_, i) => remote(c, i, i < 5 ? { dueAt: newDue(i) } : {}));
  const wire = client(c, { posts });
  const result = await runScheduleMigration({ client: wire, campaign: c, dryRun: false, now: before, clock: () => before });
  assert.deepEqual(result.updated.map(p => p.postId), ['06','07','08','09','10']);
  const repeat = client(c, { posts: wire.state() });
  assert.equal((await runScheduleMigration({ client: repeat, campaign: c, dryRun: false, now: before, clock: () => before })).updated.length, 0);
  assert.equal(repeat.calls.filter(c => c[0] === 'request').length, 0);
});

test('wrong dates captions duplicate matches statuses or unrelated occupied targets stop before edits', async () => {
  const { runScheduleMigration } = await api();
  const c = await campaign();
  const variants = [
    posts => posts[1].dueAt = '2026-12-18T02:00:00.000Z',
    posts => posts[1].text += ' edited',
    posts => posts.push({ ...posts[1], id: 'duplicate' }),
    posts => posts[1].status = 'sent',
    posts => posts[1].schedulingType = 'notification',
    posts => posts[1].metadata.shouldShareToFeed = false,
    posts => posts[1].assets.push({ ...posts[1].assets[0], id:'extra' }),
    posts => posts.push(remote(c, 1, { id:'foreign', text:'Unrelated', dueAt:newDue(3) })),
    posts => posts[1].channelId = 'foreign-channel',
  ];
  for (const alter of variants) {
    const posts = Array.from({length:10},(_,i)=>remote(c,i)); alter(posts);
    const wire = client(c,{posts});
    await assert.rejects(runScheduleMigration({ client:wire,campaign:c,dryRun:false,now:before,clock:()=>before }));
    assert.equal(wire.calls.filter(c=>c[0]==='request').length,0);
  }
});

test('all sources and ten remote image hashes are checked before the first edit', async () => {
  const { runScheduleMigration } = await api();
  const c = await campaign(), wire = client(c,{failImage:'10'});
  await assert.rejects(runScheduleMigration({client:wire,campaign:c,dryRun:false,now:before,clock:()=>before}));
  assert.equal(wire.calls.filter(c=>c[0]==='request').length,0);
  const altered = await campaign(); altered.posts[39].captionBytes=Buffer.from('tampered');
  const noRead=client(altered);
  await assert.rejects(runScheduleMigration({client:noRead,campaign:altered,dryRun:false,now:before,clock:()=>before}));
  assert.equal(noRead.calls.length,0);
});

test('uncertain edits and non-preserving readbacks stop without retry or later edits', async () => {
  const { runScheduleMigration } = await api();
  const c=await campaign();
  for (const setting of [{failWrite:'buffer-3'},{wrongWrite:'buffer-3'}]) {
    const wire=client(c,setting);
    await assert.rejects(runScheduleMigration({client:wire,campaign:c,dryRun:false,now:before,clock:()=>before}));
    assert.deepEqual(wire.calls.filter(c=>c[0]==='request').map(c=>c[2].input.id),['buffer-2','buffer-3']);
  }
});

test('a target passing during image preflight is never edited or caught up', async () => {
  const { runScheduleMigration } = await api();
  const c=await campaign(), wire=client(c);
  await assert.rejects(runScheduleMigration({client:wire,campaign:c,dryRun:false,now:before,clock:()=>new Date(newDue(1))}));
  assert.equal(wire.calls.filter(c=>c[0]==='request').length,0);
});

test('bounded progress is preserved before any edit and identifies an uncertain write for recovery', async () => {
  const { runScheduleMigration } = await api();
  const c=await campaign(), wire=client(c,{failWrite:'buffer-3'}), progress=[];
  const request=wire.request.bind(wire);
  wire.request=async (...args)=>{
    assert.equal(progress.at(-1)?.phase,'editing');
    assert.equal(progress.at(-1)?.attemptingPostId,args[1].input.id==='buffer-2'?'02':'03');
    return request(...args);
  };
  await assert.rejects(runScheduleMigration({client:wire,campaign:c,dryRun:false,now:before,clock:()=>before,
    onProgress: async entry=>progress.push(structuredClone(entry))}));
  assert.equal(progress[0].phase,'preflight_verified');
  assert.equal(progress.at(-1).phase,'review_required');
  assert.equal(progress.at(-1).attemptingPostId,'03');
  assert.deepEqual(progress.at(-1).updated.map(p=>p.postId),['02']);
  assert.equal(progress.at(-1).posts.length,10);
  assert.ok(!JSON.stringify(progress).includes(c.posts[0].text));
});

test('a failed progress receipt cannot permit the first edit', async () => {
  const { runScheduleMigration } = await api();
  const c=await campaign(),wire=client(c);
  await assert.rejects(runScheduleMigration({client:wire,campaign:c,dryRun:false,now:before,clock:()=>before,
    onProgress: async()=>{throw Error('receipt unavailable');}}));
  assert.equal(wire.calls.filter(c=>c[0]==='request').length,0);
});

test('the future-target guard runs after a slow progress receipt immediately before mutation', async () => {
  const { runScheduleMigration } = await api();
  const c=await campaign(),wire=client(c);
  let moment=before;
  await assert.rejects(runScheduleMigration({client:wire,campaign:c,dryRun:false,now:before,clock:()=>moment,
    onProgress: async entry=>{if(entry.phase==='editing') moment=new Date(newDue(1));}}));
  assert.equal(wire.calls.filter(c=>c[0]==='request').length,0);
});
