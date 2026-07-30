# Image Generator MCP

一个通过 stdio 向 Codex 暴露 `generate_image` 的 TypeScript MCP Server。它支持普通图片生成，也支持 `hatch-pet` 所需的主造型、身份参考图、多图输入、布局参考和单动作行色键源图。

服务只负责调用图像模型、保存原始结果和执行基础验证。它不会替 `hatch-pet` 抠图、补帧、拼接动作行、切帧、镜像或组装图集。

## 运行条件

- Node.js 22 或更高版本
- pnpm 11
- OpenAI API Key
- 使用第三方 OpenAI 兼容地址时需要系统 `curl`

本项目使用了实现时的稳定依赖：MCP Server `2.0.0`、OpenAI Node SDK `7.1.0`。

## 安装和构建

```bash
cd /path/to/image-generator-mcp
pnpm install
pnpm run typecheck
pnpm test
pnpm run build
```

不要把真实密钥写入 `.env`、`.env.example`、Codex 配置或源码。`.env.example` 仅列出变量名。

## 环境变量

在启动 Codex 的环境中设置：

```bash
export OPENAI_API_KEY="你的本地密钥"
export IMAGE_MODEL="gpt-image-2"
```

macOS 图形界面版 Codex 通常不会继承已经打开的终端环境。可以在启动 Codex 前设置当前用户的 GUI 环境并完全退出后重开 Codex：

```bash
launchctl setenv OPENAI_API_KEY "你的本地密钥"
launchctl setenv IMAGE_MODEL "gpt-image-2"
```

密钥会进入当前登录会话的环境。用完可执行：

```bash
launchctl unsetenv OPENAI_API_KEY
```

不要使用 `codex mcp add --env OPENAI_API_KEY=...`，因为该选项可能把值保存到 Codex 配置。`IMAGE_MODEL` 不是机密，可以按需要通过 `--env` 配置。

可选变量：

| 变量 | 用途 |
| --- | --- |
| `IMAGE_MODEL` | 默认模型，未设置时使用 `gpt-image-2` |
| `IMAGE_INPUT_ROOTS` | 允许读取参考图的额外绝对目录，逗号分隔 |
| `IMAGE_REQUEST_TIMEOUT_MS` | API 请求超时，默认 120000，范围 1000-600000 |
| `IMAGE_HTTP_TRANSPORT` | `auto`、`fetch` 或 `curl`；默认 `auto`，第三方 Base URL 自动使用 `curl` |
| `IMAGE_CONNECT_TIMEOUT_MS` | `curl` 连接超时，默认 30000，范围 1000-120000 |
| `IMAGE_PROJECT_ROOT` | 项目根目录，通常无需设置 |

项目目录永远是允许的参考图根目录。额外路径必须通过 `IMAGE_INPUT_ROOTS` 预先配置，单次工具调用不能注入任意读取根目录。

## 启动和注册

直接启动当前源码：

```bash
cd /path/to/image-generator-mcp
pnpm start
```

当前安装的 Codex CLI `0.146.0-alpha.3.1` 支持以下 stdio 注册格式：

```bash
codex mcp add image-generator -- /path/to/node /path/to/image-generator-mcp/node_modules/tsx/dist/cli.mjs /path/to/image-generator-mcp/src/index.ts
```

如果系统已全局安装 Node 和 pnpm，也可以注册构建产物：

```bash
cd /path/to/image-generator-mcp
pnpm run build
codex mcp add image-generator-dist -- node /path/to/image-generator-mcp/dist/src/index.js
```

注册后完全退出并重新打开 Codex，再开始一个新任务。检查注册：

```bash
codex mcp list
codex mcp get image-generator
```

## 参数

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `prompt` | 是 | 权威生成提示词，最长 40000 字符 |
| `provider` | 否 | 当前只允许 `openai` |
| `model` | 否 | 默认来自 `IMAGE_MODEL`，否则 `gpt-image-2` |
| `size` | 否 | `1024x1024`、`1536x1024`、`1024x1536`、`auto` |
| `quality` | 否 | `low`、`medium`、`high`、`auto` |
| `output_format` | 否 | `png`、`webp`、`jpeg` |
| `background` | 否 | `opaque`、`transparent`、`chroma-key` |
| `chroma_key_color` | 条件必填 | `#RRGGBB`；省略时使用 `#00FF00` |
| `n` | 否 | 1-4；桌宠任务固定为 1 |
| `output_name` | 否 | 仅文件名主体，不允许路径；已有文件自动使用 `-v2` |
| `negative_prompt` | 否 | OpenAI 无原生字段时合并到 `Avoid:` 段落 |
| `provider_options` | 否 | OpenAI 当前仅允许 `moderation: auto\|low` |
| `input_images` | 否 | 带 `path` 和明确 `role` 的参考图数组，最多 8 张 |
| `task_type` | 否 | `general`、`pet-base`、`pet-row` |
| `identity_lock` | 否 | 桌宠跨动作必须保持的身份特征 |
| `state_id` | pet-row 必填 | 9 个 hatch-pet 状态之一 |
| `expected_frame_count` | pet-row 必填 | 2-16，只验证，不自动补帧 |
| `input_fidelity` | 否 | 模型支持时可用 `low`、`high` |

输入图角色：`identity-reference`、`canonical-base`、`layout-guide`、`style-reference`、`edit-target`、`supporting-reference`。

## 模型能力

能力矩阵是显式白名单。未知模型不会被猜测或透传。

| 模型 | 文生图 | 多参考图编辑 | 原生透明 | 色键 | input_fidelity |
| --- | --- | --- | --- | --- | --- |
| `gpt-image-2` | 是 | 是 | 否 | 是 | 不传递 |
| `gpt-image-1.5` | 是 | 是 | 是 | 是 | low/high |
| `gpt-image-1` | 是 | 是 | 是 | 是 | low/high |
| `gpt-image-1-mini` | 是 | 是 | 否 | 是 | low/high |
| `chatgpt-image-latest` | 是 | 是 | 是 | 是 | low/high |

`hatch-pet` 默认使用色键源图，因此适合 `gpt-image-2`。只有明确需要原生透明时，调用方才应选择支持透明背景的模型。服务不会静默切换模型、丢弃参考图或忽略参数。

## 普通调用示例

让 Codex 调用：

```text
使用 generate_image 生成一只正在大声吠叫的大狗，写实摄影风格，横向构图。size=1536x1024，quality=high，output_format=png，output_name=barking-dog。
```

等价参数：

```json
{
  "prompt": "生成一只正在大声吠叫的大狗，写实摄影风格，横向构图。",
  "size": "1536x1024",
  "quality": "high",
  "output_format": "png",
  "output_name": "barking-dog"
}
```

## Hatch-pet 主造型示例

```json
{
  "prompt": "Create one centered full-body tricolor beagle puppy desktop pet, faithful to the attached identity reference.",
  "task_type": "pet-base",
  "model": "gpt-image-2",
  "size": "1024x1024",
  "quality": "high",
  "output_format": "png",
  "background": "chroma-key",
  "chroma_key_color": "#00FFFF",
  "output_name": "beagle-base",
  "identity_lock": "Keep the exact tricolor markings, broad white blaze, floppy ears, puppy body ratio, black sunglasses, and blue bone-shaped collar tag.",
  "input_images": [
    {
      "path": "/absolute/project/reference-beagle.png",
      "role": "identity-reference"
    }
  ]
}
```

## Hatch-pet 单动作行示例

每次只生成一个状态。`canonical-base` 必填；布局图只用于帧位与间距。

```json
{
  "prompt": "Create a six-frame idle animation row for the same pet. Use subtle breathing, blinking, and a tiny head bob.",
  "task_type": "pet-row",
  "state_id": "idle",
  "expected_frame_count": 6,
  "model": "gpt-image-2",
  "size": "1536x1024",
  "quality": "high",
  "output_format": "png",
  "background": "chroma-key",
  "chroma_key_color": "#00FFFF",
  "output_name": "beagle-idle",
  "identity_lock": "Preserve the canonical base face, markings, proportions, glasses, tag, material, and silhouette.",
  "input_images": [
    {
      "path": "/absolute/run/references/canonical-base.png",
      "role": "canonical-base"
    },
    {
      "path": "/absolute/run/references/layout-guides/idle.png",
      "role": "layout-guide"
    }
  ]
}
```

返回文本首段兼容 hatch-pet worker：

```text
selected_source=/absolute/project/output/imagegen/beagle-idle.png
qa_note=文件已解码并通过基础格式、尺寸与背景检查；角色身份和动作语义仍需视觉验收。
```

结构化结果同时包含模型、参数、提示词哈希、输出尺寸、文件哈希和验证警告。

## 安全边界

- 参考图必须是绝对路径，并在项目或预配置根目录内。
- 路径经 `realpath` 检查，阻止 `..` 和符号链接越界。
- 验证文件头、MIME、可解码性、文件大小和像素数量。
- `provider_options` 是严格白名单，不能传 URL、请求头、Token、代理或本地路径。
- 输出只能写入 `output/imagegen/`，使用同目录临时文件和原子硬链接。
- 不覆盖已有图片，自动生成 `-v2`、`-v3`。
- 日志不记录密钥、base64、完整提示词或参考图二进制。
- `curl` transport 通过独立标准输入传递认证头，密钥不会出现在进程参数中。
- 用户取消 MCP 调用后会把取消信号传给 OpenAI SDK。
- 基础验证失败时保留原始图片并返回警告，不会自动修图或伪造帧数。

## 测试

测试不需要 API Key，Provider 请求使用 mock。运行：

```bash
pnpm run typecheck
pnpm test
pnpm run build
pnpm run smoke:mcp
```

开发时也可直接验证最新 TypeScript 源码：

```bash
MCP_SMOKE_SOURCE=1 pnpm exec tsx scripts/mcp-smoke.ts
```

覆盖参数校验、输出名、提示词合并、能力拒绝、参考图顺序、路径和符号链接越界、OpenAI generations/edits 映射、损坏图片、色键角落、动作区域估算、版本化文件名，以及 `pet-base -> canonical-base -> idle row` 集成链路。

真实 API 测试不属于默认测试，不会在 CI 或本地意外产生费用。

## 故障排查

`OPENAI_API_KEY_MISSING`：密钥没有进入 MCP 进程。设置启动 Codex 的环境变量并完全重启 Codex。

`INPUT_PATH_FORBIDDEN`：参考图不在项目目录。把图片复制进项目，或在启动 Codex 前通过 `IMAGE_INPUT_ROOTS` 增加精确的只读根目录。

`BACKGROUND_UNSUPPORTED`：所选模型不支持原生透明。明确改用支持透明的模型，或使用 `chroma-key`；服务不会自动降级。

`CANONICAL_BASE_REQUIRED`：动作行缺少主造型参考图。先完成 `pet-base` 并把结果作为 `canonical-base`。

`validation.status=failed`：文件仍会保存。检查警告并进行视觉验收；不要把基础区域估算当作最终身份或动作审核。

网络、429 或 5xx：失败结果会标记 `retryable=true`。检查网络、账户限额后再重试当前单个视觉任务。

`OPENAI_CONNECTION_ERROR` 或 `OPENAI_CONNECTION_TIMEOUT`：先检查 Base URL。第三方 OpenAI 兼容网关默认自动使用 `curl` transport；也可显式设置 `IMAGE_HTTP_TRANSPORT=curl`。官方 `https://api.openai.com/v1` 默认继续使用 Node `fetch`。

## 新增 Provider

1. 实现 `ImageProvider`。
2. 为每个模型定义显式能力矩阵。
3. 在静态配置中注册 provider 和服务地址。
4. 为请求映射、不支持参数、空响应和脱敏错误补测试。
5. 不允许单次调用传任意 base URL、请求头、工作流路径或本地服务地址。

ComfyUI 应使用管理员预配置的具名端点和工作流模板，不能把任意 URL 或工作流文件暴露为工具参数。

## 官方资料

- [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- [MCP Build a server](https://modelcontextprotocol.io/docs/develop/build-server)
- [OpenAI Image generation](https://developers.openai.com/api/docs/guides/image-generation)
- [OpenAI Node SDK image resource](https://github.com/openai/openai-node/blob/master/src/resources/images.ts)

---

[English Documentation](./README.md)
