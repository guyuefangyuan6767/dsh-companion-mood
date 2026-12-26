import assert from 'node:assert/strict';
import {
  MOODS, createState, normalizeState, advance,
  baselineAnchor, stateAnchor, transformAssembly
} from '../lib/mood.js';

const ctx = (user, assistant = '') => ({ messages: [
  { role: 'user', content: user },
  { role: 'assistant', content: assistant }
] });

const s0 = createState('YG');
assert.equal(s0.mood, '平静');
assert.equal(Object.keys(MOODS).length, 11);

// 1. 归一化容错
const n = normalizeState({ mood: '不存在的情绪', valence: 99, arousal: -1 });
assert.equal(n.mood, '平静');
assert.equal(n.valence, 1);
assert.equal(n.arousal, 0);

// 2. 夸奖 → 正向唤醒抬升，不直接跳成标签播报
const r1 = advance(s0, ctx('好厉害！太棒了，谢谢你', '被夸得有点开心'), { hour: 14, now: 1000 });
assert.equal(r1.changed, true);
assert.ok(r1.state.valence > 0.1);
assert.ok(['雀跃', '温柔', '满足', '平静'].includes(r1.state.mood));
assert.equal(r1.state.turns, 1);

// 3. 同轮去重
assert.equal(advance(r1.state, ctx('好厉害！太棒了，谢谢你', '被夸得有点开心'), { hour: 14 }).changed, false);

// 4. 倾诉 + 冲突 → 负效价、有点烦 / 低落
const r2 = advance(r1.state, ctx('好累，压力好大，烦死了，你搞错了', '我先听你说'), { hour: 16, now: 2000 });
assert.ok(r2.state.valence < r1.state.valence);
assert.ok(['有点烦', '低落'].includes(r2.state.mood), `got ${r2.state.mood}`);

// 5. 激素联动：高褪黑素 + 低唤醒 → 慵懒
let s = createState('YG');
for (let i = 0; i < 6; i++) {
  s = advance(s, ctx('嗯', '嗯'), {
    hour: 1, now: 3000 + i * 1000,
    hormoneState: { lastEvent: 'night', levels: { dopamine: 20, oxytocin: 25, serotonin: 40, endorphin: 25, cortisol: 10, adrenaline: 8, melatonin: 82 } }
  }).state;
}
assert.equal(s.mood, '慵懒');

// 6. 激素联动：高多巴胺 + 高催产素 → 正向心情
let s2 = createState('YG');
for (let i = 0; i < 6; i++) {
  s2 = advance(s2, ctx('我在呢', '我也在'), {
    hour: 15, now: 9000 + i * 1000,
    hormoneState: { lastEvent: 'intimate', levels: { dopamine: 78, oxytocin: 82, serotonin: 65, endorphin: 60, cortisol: 8, adrenaline: 45, melatonin: 10 } }
  }).state;
}
assert.ok(s2.valence > 0.4);
assert.ok(['温柔', '惦记', '雀跃', '满足'].includes(s2.mood), `got ${s2.mood}`);

// 7. Cordis session.events 兼容
const cordis = { session: { snapshotEvents: () => [
  { type: 'user/message', data: { content: '为什么呀？好奇' } },
  { type: 'assistant/message', data: { content: '我也被这个勾住了' } }
] } };
const r3 = advance(s0, cordis, { hour: 11, now: 20000 });
assert.equal(r3.changed, true);
assert.ok(r3.state.arousal > 0.25);

// 8. 认知段：禁播报情绪标签、段名隔离
const b = baselineAnchor('YG');
assert.equal(b.includes('我现在心情是'), false);
const out = transformAssembly({ sections: [
  { name: 'dsh-hormone:state', order: 10130, text: 'H' },
  { name: 'dsh-mood:state', order: 10150, text: 'OLD' },
  { name: 'dsh-heart:state', order: 10160, text: 'HEART' }
] }, r3.state, { hormoneLinked: true });
assert.deepEqual(out.sections.map((x) => x.name), [
  'dsh-hormone:state', 'dsh-heart:state', 'dsh-mood:baseline', 'dsh-mood:state'
]);
assert.ok(stateAnchor(r3.state, { hormoneLinked: true }).includes('身体此刻'));
console.log('test_mood.mjs OK');
