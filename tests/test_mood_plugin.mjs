import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import plugin, { apply, getState, name, inject } from '../lib/index.js';

assert.equal(name, 'dsh-companion-mood');
assert.deepEqual(inject, ['systemPrompt']);
assert.equal(plugin.name, name);
assert.equal(typeof plugin.apply, 'function');

// 准备一个临时 profile，放入 hormone 状态以验证联动
const tmpProfile = 'dsh-mood-test-' + process.pid;
const home = os.homedir();
const hDir = path.join(home, '.dsh', 'profiles', tmpProfile, '.dsh-hormone');
fs.mkdirSync(hDir, { recursive: true });
fs.writeFileSync(path.join(hDir, 'state.json'), JSON.stringify({
  turns: 5,
  lastEvent: 'praise',
  levels: { dopamine: 72, oxytocin: 55, serotonin: 55, endorphin: 54, cortisol: 12, adrenaline: 35, melatonin: 14 }
}));

const sections = [];
const prompt = {
  sections,
  section(obj) { sections.push(obj); },
  async assemble() {
    return { sections: [
      { name: 'dsh-heart:state', order: 10160, text: 'HEART' },
      { name: 'dsh-hormone:state', order: 10130, text: 'HORMONE' },
      ...sections
    ] };
  }
};
const ctx = { systemPrompt: prompt };
apply(ctx, { enabled: true, operator: 'YG', profile: tmpProfile, verbose: false, reset: true });

const res = await prompt.assemble({ messages: [
  { role: 'user', content: '谢谢你，太棒了，一起聊聊吧' },
  { role: 'assistant', content: '被夸得有点开心，也想多陪你一会儿' }
] });
const names = res.sections.map((x) => x.name);
assert.ok(names.includes('dsh-mood:baseline'));
assert.ok(names.includes('dsh-mood:state'));
assert.ok(names.includes('dsh-hormone:state'));
assert.ok(names.includes('dsh-heart:state'));

const st = getState();
assert.equal(st.turns, 1);
assert.equal(st.lastHormoneEvent, 'praise');
assert.ok(st.valence > 0.2);
assert.ok(fs.existsSync(path.join(home, '.dsh', 'profiles', tmpProfile, '.dsh-mood', 'state.json')));

const before = prompt.assemble;
apply(ctx, { enabled: true, operator: 'YG', profile: tmpProfile, verbose: false });
assert.equal(prompt.assemble, before);
fs.rmSync(path.join(home, '.dsh', 'profiles', tmpProfile), { recursive: true, force: true });
console.log('test_mood_plugin.mjs OK');
