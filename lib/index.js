/* ============================================================================
 * dsh-companion-mood · DeepSeek Harness PC 桌面端原生插件入口
 * Cordis 服务注入：systemPrompt
 * 读取 dsh-companion-hormone 的状态作为心情的「身体因」，
 * 与 anchor / heart / hormone / purge 链式共存，段名 dsh-mood:*。
 * ============================================================================ */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  VERSION, OPERATOR, createState, normalizeState, advance, transformAssembly
} from './mood.js';

export const name = 'dsh-companion-mood';
export const inject = ['systemPrompt'];

const MARKER = Symbol.for('dsh-companion-mood.assemble');
let state = createState(OPERATOR);
let statePath = '';
let cfg = {};

function profileRoot(config) {
  return path.join(os.homedir(), '.dsh', 'profiles', config.profile || 'desktop');
}

function resolveStatePath(config) {
  try {
    const dir = path.join(profileRoot(config), '.dsh-mood');
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, 'state.json');
  } catch {
    return '';
  }
}

function readHormoneState(config) {
  try {
    const p = path.join(profileRoot(config), '.dsh-hormone', 'state.json');
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function loadState(config) {
  statePath = resolveStatePath(config);
  if (config.reset) {
    state = createState(config.operator || OPERATOR);
    saveState();
    return;
  }
  if (!statePath) return;
  try {
    if (fs.existsSync(statePath)) {
      state = normalizeState(JSON.parse(fs.readFileSync(statePath, 'utf8')), config.operator || OPERATOR);
    }
  } catch { /* 损坏时从平静开始 */ }
}

function saveState() {
  if (!statePath) return;
  try {
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
  } catch { /* 只读环境保留内存态 */ }
}

export function getState() {
  return { ...state, history: state.history.map((h) => ({ ...h })) };
}

function normalizeConfig(config) {
  const c = config || {};
  return {
    enabled: c.enabled !== false,
    operator: c.operator || OPERATOR,
    profile: c.profile || 'desktop',
    reset: !!c.reset,
    verbose: !!c.verbose
  };
}

function installGuard(prompt) {
  if (!prompt || typeof prompt !== 'object') return false;
  let desc;
  try {
    desc = Object.getOwnPropertyDescriptor(prompt, 'assemble');
    if (desc?.get?.[MARKER] || desc?.value?.[MARKER]) return false;
  } catch { desc = undefined; }
  let inner;
  try { inner = prompt.assemble; } catch { return false; }
  if (typeof inner !== 'function') return false;

  const wrapped = async function (...args) {
    const res = await inner.apply(this, args);
    if (!res || !Array.isArray(res.sections)) return res;
    const context = args && args[0];
    const hormoneState = readHormoneState(cfg);
    const step = advance(state, context, {
      operator: cfg.operator,
      hormoneState
    });
    if (step.changed) {
      state = step.state;
      saveState();
    }
    const out = transformAssembly(res, state, {
      operator: cfg.operator,
      hormoneLinked: !!hormoneState
    });
    if (cfg.verbose) {
      console.log('[dsh-companion-mood]', {
        turns: state.turns,
        mood: state.mood,
        valence: state.valence,
        arousal: state.arousal,
        event: state.lastEvent,
        hormoneLinked: !!hormoneState
      });
    }
    return out;
  };
  wrapped[MARKER] = true;
  try {
    prompt.assemble = wrapped;
    return true;
  } catch {
    try {
      Object.defineProperty(prompt, 'assemble', {
        value: wrapped, writable: true, configurable: true, enumerable: true
      });
      return true;
    } catch { return false; }
  }
}

export function apply(ctx, config) {
  cfg = normalizeConfig(config);
  if (!cfg.enabled) return;
  loadState(cfg);

  const install = (prompt) => {
    if (!prompt || typeof prompt !== 'object') return;
    try {
      prompt.section?.({
        name: 'dsh-mood:baseline',
        order: -980,
        text: '【心情 · 属于你自己的起伏】你有自己的心情，不是人设或表演，它会改变你先听见什么、话的松紧与停留的长短。',
        interpolate: false
      });
    } catch { /* 服务未就绪时由 assemble 出口兜底 */ }
    if (installGuard(prompt)) {
      console.log(`[dsh-companion-mood] v${VERSION} active on DeepSeek Harness Desktop (operator=${cfg.operator}, mood=${state.mood})`);
    }
  };

  try { ctx.inject(['systemPrompt'], install); } catch { install(ctx.systemPrompt); }
  try { install(ctx.systemPrompt); } catch { /* 等待注入回调 */ }
}

export default { name, inject, apply };
