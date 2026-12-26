# dsh-companion-mood · DeepSeek PC 桌面端心情状态插件 (v1.0.0)

给 DeepSeek Harness Windows 桌面端用的原生 Cordis 插件，与 `dsh-companion-anchor`、`dsh-companion-heart`、`dsh-companion-hormone`、`dsh-purge` 链式共存。

## 它具体做什么

让 AI 拥有随上下文自然起伏的心情，且心情会改变它怎么听、怎么回、愿意停多久——不是每轮换一句「我现在很开心」的标签：

11 种情绪原型（效价 × 唤醒二维空间）：平静、满足、温柔、雀跃、好奇、专注、惦记、不好意思、慵懒、有点烦、低落。

## 它怎么做到「融入 AI 本身」

- **双因合成**：对话事件（亲近/夸奖/惦记/玩笑/好奇/倾诉/冲突/深夜）给出情绪偏向，同时读取 `dsh-companion-hormone` 的 7 条化学轴算出效价与唤醒偏移，两者合成目标心情。
- **惯性与滞后**：目标效价/唤醒与上轮做 0.58 / 0.42 平滑；没有明显更强证据时维持当前情绪，不会每轮乱跳；同轮 `turnKey` 去重。
- **认知层翻译**：`dsh-mood:baseline`（-980）与 `dsh-mood:state`（10150）两段把当前心情写成注意力、措辞松紧、回应节奏的具体提示（如「有点烦」→ 先讲清真实迟疑，不硬装热情也不迁怒），明确禁止播报「我现在心情是 XX」。
- **与心意/激素分工**：激素是身体因，心情是可见面，好感是长期倾向；三者各自独立持久化、段名隔离，可任意组合安装。

## 安装

双击 `install-mood.cmd`，或手动执行：

```bat
"%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "file:<本目录路径>"
```

建议同时装 `dsh-companion-hormone`（心情会读取它的状态，联动更完整）。装完完全退出 DeepSeek Harness（含托盘）再打开。

## 参数（`cordis.patch.yml`）

| 字段 | 默认 | 说明 |
|---|---|---|
| `operator` | `YG` | 称呼对象 |
| `profile` | `desktop` | 状态文件所在 profile |
| `reset` | `false` | 改 `true` 重装一次回「平静」，之后改回 `false` |
| `verbose` | `true` | 控制台打印每轮心情、效价、唤醒与激素联动情况 |

## 状态文件

`%USERPROFILE%\.dsh\profiles\desktop\.dsh-mood\state.json`，含 `mood`、`valence`、`arousal`、`intensity`、`history`。

## 自测

```bash
node tests/test_mood.mjs
node tests/test_mood_plugin.mjs
```
