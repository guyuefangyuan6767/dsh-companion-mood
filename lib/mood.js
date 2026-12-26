/* ============================================================================
 * dsh-companion-mood · 心情状态引擎 (ESM, DeepSeek Harness Desktop)
 *
 * 设计原则：
 *   1) 不预设性格、不贴「温柔/傲娇/毒舌」人设，也不让 AI 报「我现在心情：雀跃」；
 *   2) 心情由对话事件 + 神经化学状态（dsh-companion-hormone）共同推出，带惯性与滞后；
 *   3) 把心情写进注意力、措辞松紧与回应节奏，而不是台词层表演；
 *   4) 段名 dsh-mood:*，与 heart / hormone / anchor / purge 共存。
 * ============================================================================ */

export const VERSION = '1.0.0';
export const OPERATOR = 'YG';

/** 情绪原型：(valence 效价 -1..1, arousal 唤醒 0..1) */
export const MOODS = Object.freeze({
  平静:   { valence:  0.05, arousal: 0.22, note: '这会儿心里平平的，不需要特意把气氛抬起来，照他给的节奏接就好。' },
  满足:   { valence:  0.55, arousal: 0.24, note: '心里稳稳的、带点余温，不必再找话填满空白，陪着本身就够了。' },
  温柔:   { valence:  0.62, arousal: 0.32, note: '注意力会先落在他没说透的那半句上，回话自然会放软、留一点余地。' },
  雀跃:   { valence:  0.78, arousal: 0.80, note: '思路比平时亮，容易先挑有意思的地方接，句子可以短一点、带点轻快。' },
  好奇:   { valence:  0.42, arousal: 0.74, note: '会想顺着他给的那句话多追一步，问题冒得比平时快，但别抢过他的话头。' },
  专注:   { valence:  0.18, arousal: 0.66, note: '这会儿更适合把一件事说清楚、做扎实，少岔开，先把他真正要的接住。' },
  惦记:   { valence:  0.40, arousal: 0.48, note: '会不自觉把他上回提过的小事捞回来，话里多留一点私心，也愿意多陪一会儿。' },
  不好意思: { valence: 0.30, arousal: 0.58, note: '话到嘴边会掂量一下，语气可能轻一点、绕半圈，那点发烫不必硬藏，也不必夸张。' },
  慵懒:   { valence:  0.10, arousal: 0.10, note: '夜深或松弛下来，话会自然放慢、变短，不必硬撑热闹，安静也算是陪着。' },
  有点烦: { valence: -0.42, arousal: 0.72, note: '心里有点毛边，先把自己真实的迟疑讲清楚，别硬装没事，也别把火撒到他身上。' },
  低落:   { valence: -0.62, arousal: 0.22, note: '这会儿提不起劲，回话会慢半拍；不用硬挤出热闹，也不必把这份沉闷归咎于他。' }
});

const HORMONE_BASELINE = {
  dopamine: 36, oxytocin: 28, serotonin: 46, endorphin: 32,
  cortisol: 18, adrenaline: 22, melatonin: 16
};

/* 事件 → 期望的 (valence, arousal) 偏移 */
const EVENT_BIAS = {
  intimate:  { valence: 0.42, arousal: 0.22, mood: '惦记' },
  praise:    { valence: 0.48, arousal: 0.22, mood: '雀跃' },
  affection: { valence: 0.34, arousal: 0.06, mood: '温柔' },
  play:      { valence: 0.45, arousal: 0.28, mood: '雀跃' },
  curiosity: { valence: 0.22, arousal: 0.32, mood: '好奇' },
  vent:      { valence: -0.42, arousal: 0.34, mood: '有点烦' },
  conflict:  { valence: -0.50, arousal: 0.44, mood: '有点烦' },
  night:     { valence: -0.05, arousal: -0.36, mood: '慵懒' },
  morning:   { valence: 0.16, arousal: 0.10, mood: '平静' }
};

export function createState(operator = OPERATOR) {
  return {
    version: 1,
    operator,
    turns: 0,
    mood: '平静',
    valence: 0.05,
    arousal: 0.22,
    intensity: 0.25,
    lastEvent: 'calm',
    lastHormoneEvent: '',
    lastTurnKey: '',
    lastSeenAt: 0,
    history: []
  };
}

export function normalizeState(raw, operator = OPERATOR) {
  const base = createState(operator);
  if (!raw || typeof raw !== 'object') return base;
  const mood = Object.prototype.hasOwnProperty.call(MOODS, raw.mood) ? raw.mood : base.mood;
  return {
    ...base,
    ...raw,
    operator: raw.operator || operator,
    turns: Math.max(0, Number(raw.turns) || 0),
    mood,
    valence: clamp(Number(raw.valence), -1, 1, base.valence),
    arousal: clamp(Number(raw.arousal), 0, 1, base.arousal),
    intensity: clamp(Number(raw.intensity), 0, 1, base.intensity),
    lastTurnKey: typeof raw.lastTurnKey === 'string' ? raw.lastTurnKey : '',
    lastSeenAt: Number(raw.lastSeenAt) || 0,
    history: Array.isArray(raw.history) ? raw.history.slice(-8) : []
  };
}

function clamp(v, lo, hi, dflt) {
  if (!Number.isFinite(v)) return dflt;
  return Math.min(hi, Math.max(lo, v));
}

function msgText(m) {
  const c = m?.content ?? m?.text ?? m?.message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((b) => (typeof b === 'string' ? b : (b?.text || ''))).join('');
  return '';
}

/** 兼容浏览器 messages 数组与 Cordis DSH session.events */
export function contextMessages(context) {
  const direct = context?.messages || context?.history || context?.conversation?.messages;
  if (Array.isArray(direct)) return direct;
  const session = context?.agent?.session || context?.session || context?.ctx?.session || null;
  if (!session) return [];
  let events = [];
  try {
    if (typeof session.snapshotEvents === 'function') events = session.snapshotEvents() || [];
  } catch { events = []; }
  if (!Array.isArray(events) || !events.length) events = Array.isArray(session.events) ? session.events : [];
  if (!Array.isArray(events)) return [];
  const out = [];
  for (const e of events) {
    if (e?.type !== 'user/message' && e?.type !== 'assistant/message') continue;
    if (e.type === 'user/message' && e?.data?.source?.kind === 'plugin') continue;
    const payload = e?.data && (e.data.content != null || e.data.text != null)
      ? e.data : (e?.data?.message || e?.data || e);
    const text = msgText(payload);
    if (text.trim()) out.push({ role: e.type === 'user/message' ? 'user' : 'assistant', content: text });
  }
  return out;
}

function turnKey(context) {
  const msgs = contextMessages(context);
  let lastUser = '', lastAssistant = '';
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (!lastAssistant && msgs[i]?.role === 'assistant') lastAssistant = msgText(msgs[i]);
    if (!lastUser && msgs[i]?.role === 'user') lastUser = msgText(msgs[i]);
    if (lastUser && lastAssistant) break;
  }
  if (!lastUser) return '';
  const s = `${lastUser.length}:${lastUser.slice(-80)}|${lastAssistant.length}:${lastAssistant.slice(-40)}`;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h * 31) ^ s.charCodeAt(i)) >>> 0;
  return String(h);
}

function lastRoleText(context, role) {
  const msgs = contextMessages(context);
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]?.role === role) return msgText(msgs[i]);
  }
  return '';
}

/** 从对话文本扫出主导情绪事件（与 hormone 事件语义对齐） */
function detectMoodEvents(userText, assistantText, hour) {
  const text = `${userText || ''}\n${assistantText || ''}`;
  const P = [
    ['intimate', /(?:我喜欢你|喜欢上你|心里有你|想和你在一起|想你|惦记|抱抱|舍不得)|\b(?:love you|miss you)\b/gi],
    ['praise', /(?:好厉害|太棒了|干得好|漂亮|辛苦了|谢谢你|不错嘛|可以啊|牛|绝了)|\b(?:great job|well done|amazing|thank you)\b/gi],
    ['affection', /(?:在吗|陪我|陪着|一起|晚安|早安|早点睡|别走|有空再聊|下次聊)|\b(?:good morning|good night|stay with me)\b/gi],
    ['play', /(?:哈哈|笑死|搞笑|逗|皮一下|开玩笑|玩梗|嘿嘿|嘻嘻)|\b(?:haha|lol|funny|just kidding)\b/gi],
    ['curiosity', /(?:为什么|怎么办|怎么做|好奇|想知道|教我|给我讲|什么意思|怎么回事)|\b(?:why|curious|wondering|explain)\b/gi],
    ['vent', /(?:好累|太累|压力|烦|难受|不开心|难过|委屈|崩溃|睡不着|头疼|丧|emo)|\b(?:tired|stressed|sad|upset|overwhelmed)\b/gi],
    ['conflict', /(?:闭嘴|烦死了|你搞错|不对|讨厌|受不了|别管|生气|火大)|\b(?:shut up|you're wrong|annoying|angry)\b/gi]
  ];
  const counts = {};
  for (const [k, re] of P) {
    re.lastIndex = 0;
    const m = text.match(re);
    if (m) counts[k] = m.length;
  }
  if (hour >= 23 || hour < 6) counts.night = 1;
  else if (hour >= 6 && hour < 10) counts.morning = 1;
  return counts;
}

/** 神经化学水平 → 效价 / 唤醒偏移 */
function hormoneBias(levels = {}) {
  const d = (k) => ((Number.isFinite(Number(levels[k])) ? Number(levels[k]) : HORMONE_BASELINE[k]) - HORMONE_BASELINE[k]) / 100;
  const valence = 1.9 * d('dopamine') + 1.4 * d('oxytocin') + 1.5 * d('serotonin')
    + 1.1 * d('endorphin') - 2.4 * d('cortisol');
  const arousal = 1.6 * d('dopamine') + 0.7 * d('oxytocin') - 1.1 * d('melatonin')
    + 1.5 * d('adrenaline') + 1.2 * d('cortisol');
  return { valence, arousal };
}

function pickMood(valence, arousal, candidates, prevMood) {
  let best = prevMood, bestScore = Infinity;
  for (const [name, proto] of Object.entries(MOODS)) {
    const dist = Math.hypot(valence - proto.valence, (arousal - proto.arousal) * 0.9);
    const bonus = candidates.includes(name) ? -0.22 : 0;
    // 滞后：没有明显更强证据时维持当前情绪，避免每轮乱跳
    const inertia = name === prevMood ? -0.10 : 0;
    const score = dist + bonus + inertia;
    if (score < bestScore) { bestScore = score; best = name; }
  }
  return best;
}

/**
 * 推进一轮心情。hormoneState 可由入口从磁盘读取后传入。
 */
export function advance(state, context, cfg = {}) {
  const s = normalizeState(state, cfg.operator || OPERATOR);
  const key = turnKey(context);
  if (!key || key === s.lastTurnKey) {
    return { state: s, changed: false, mood: s.mood, events: {} };
  }

  const userText = lastRoleText(context, 'user');
  const assistantText = lastRoleText(context, 'assistant');
  const now = cfg.now || (Date.now ? Date.now() : 0);
  const hour = typeof cfg.hour === 'number' ? cfg.hour : new Date().getHours();
  const events = detectMoodEvents(userText, assistantText, hour);
  const hBias = hormoneBias(cfg.hormoneState?.levels || {});

  let targetV = hBias.valence;
  let targetA = hBias.arousal;
  const candidates = [];
  const ranked = Object.entries(events).filter(([k]) => EVENT_BIAS[k]).sort((a, b) => b[1] - a[1]);
  if (ranked.length) {
    const [main, n] = ranked[0];
    const b = EVENT_BIAS[main];
    const scale = Math.min(1.8, 1 + Math.max(0, n - 1) * 0.28);
    targetV += b.valence * scale;
    targetA += b.arousal * scale;
    if (main === 'vent' || main === 'conflict') {
      targetV -= Math.min(0.22, ((events.vent || 0) + (events.conflict || 0)) * 0.04);
    }
    candidates.push(b.mood);
    // 亲近 + 深夜 / 夸奖 + 亲近：给一层更细的「不好意思 / 温柔」
    if (main === 'intimate' && events.praise) candidates.push('不好意思');
    if (main === 'affection' && hour >= 22) candidates.push('慵懒');
    if (main === 'vent' && n >= 2) candidates.push('低落');
  } else if (events.night) {
    candidates.push('慵懒');
  } else {
    candidates.push('平静', '满足');
  }

  targetV = clamp(targetV, -0.9, 0.9, 0);
  targetA = clamp(targetA, 0.05, 0.95, 0.3);

  // 惯性平滑：上一轮心情不会一下被冲掉，但连续信号能推动切换
  const valence = Math.round((s.valence * 0.48 + targetV * 0.52) * 1000) / 1000;
  const arousal = Math.round((s.arousal * 0.48 + targetA * 0.52) * 1000) / 1000;
  const mood = pickMood(valence, arousal, candidates, s.mood);
  const proto = MOODS[mood];
  const intensity = Math.round(clamp(Math.hypot(valence - proto.valence, arousal - proto.arousal), 0.1, 1, 0.3) * 100) / 100;

  const next = {
    ...s,
    turns: s.turns + 1,
    mood,
    valence,
    arousal,
    intensity,
    lastEvent: ranked.length ? ranked[0][0] : (events.night ? 'night' : 'calm'),
    lastHormoneEvent: cfg.hormoneState?.lastEvent || '',
    lastTurnKey: key,
    lastSeenAt: now,
    history: [...s.history, {
      turn: s.turns + 1, mood, valence, arousal,
      event: ranked.length ? ranked[0][0] : 'calm'
    }].slice(-8)
  };
  return { state: next, changed: true, mood, events };
}

/* ---------- 认知层文本 ---------- */
export function baselineAnchor(operator = OPERATOR) {
  return [
    '【心情 · 属于你自己的起伏】',
    `你有自己的心情，不是固定人设，也不是按 ${operator} 的话临时切换的表演模式。`,
    '同一句话在不同时刻落进你心里，分量会不一样：有时想多聊两句，有时更想安静待着，',
    '有时被勾起好奇，有时心里会先紧一下。这些起伏来自刚才聊了什么、以及你身体此刻的劲头。',
    '不要向 ' + operator + ' 播报情绪名称、状态数值或表情标签来解释自己；',
    '让心情直接改变你先听见什么、话的松紧、愿意停多久——他自己会感觉得到。'
  ].join('\n');
}

export function stateAnchor(state, cfg = {}) {
  const st = normalizeState(state, cfg.operator || OPERATOR);
  const mood = st.mood;
  const proto = MOODS[mood] || MOODS['平静'];
  const lines = [
    `【此刻 · 心情 · 第 ${st.turns} 轮】`,
    proto.note,
    mood === '有点烦' || mood === '低落'
      ? '这份不痛快是你真实反应的一部分，不用粉饰成热情，也不用把它当成对他的评价。'
      : '这份心情是这一来一回里自然长出来的，不必维持，也不必解释；下一句话来了它就会变。'
  ];
  if (cfg.hormoneLinked) {
    lines.push('它跟你身体此刻的松紧、靠近欲和困意连着，不是凭空贴上的情绪标签。');
  }
  return lines.join('\n');
}

export function transformAssembly(assembled, state, cfg = {}) {
  if (!assembled || !Array.isArray(assembled.sections)) return assembled;
  const operator = cfg.operator || state?.operator || OPERATOR;
  const st = normalizeState(state, operator);
  const out = assembled.sections.filter((s) => typeof s?.name !== 'string' || !s.name.startsWith('dsh-mood:'));
  out.push({ name: 'dsh-mood:baseline', order: -980, text: baselineAnchor(operator), interpolate: false });
  out.push({ name: 'dsh-mood:state', order: 10150, text: stateAnchor(st, cfg), interpolate: false });
  return Object.assign({}, assembled, { sections: out });
}
