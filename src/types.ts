// ===== 设置 =====

import type { IMAGE_PARAMETER_VALUES } from './domain/image/parameterSchema'
export { IMAGE_PARAMETER_VALUES, IMAGE_SAFETY_TOLERANCES, IMAGE_THINKING_LEVELS, IMAGE_BACKGROUNDS, OUTPUT_IMAGE_COUNT_RANGE, OUTPUT_COMPRESSION_RANGE } from './domain/image/parameterSchema'

export type ImageChoiceParameter = keyof typeof IMAGE_PARAMETER_VALUES
export type DisabledParameterValues = { [K in ImageChoiceParameter]?: Array<typeof IMAGE_PARAMETER_VALUES[K][number]> }
export type ImageCapabilityValue = string | number | boolean
export type ImageCapabilityParameter = keyof TaskParams | 'input_image_count' | 'mask'
export type ImageCapabilityRange = { min?: number; max?: number }
export interface ImageParameterLimit extends ImageCapabilityRange {
  allowed?: readonly ImageCapabilityValue[]
  excluded?: readonly ImageCapabilityValue[]
  required?: true
}
export interface ImageCapabilityRule {
  when?: Partial<Record<ImageCapabilityParameter | 'mode', ImageCapabilityValue | readonly ImageCapabilityValue[] | ImageCapabilityRange>>
  params: Partial<Record<ImageCapabilityParameter, false | ImageParameterLimit>>
  reason?: string
}
export interface CustomProviderModelMapping {
  capabilityRules?: ImageCapabilityRule[]
  disabledParameterValues?: DisabledParameterValues
  models: string[]
  imageSize?: CustomProviderImageSize
  submit: CustomProviderSubmitMapping
  editSubmit?: CustomProviderSubmitMapping
  poll?: CustomProviderPollMapping
}
export interface RemoteImageOutput {
  requestIndex: number
  url: string
  downloadError?: string
  actualParams?: Partial<TaskParams>
  revisedPrompt?: string
}
export interface TaskAsyncJob {
  kind: 'fal' | 'custom'
  jobId: string
  endpoint?: string
  recoverable: boolean
}

export type ApiMode = 'images' | 'responses'
export const REASONING_EFFORT_VALUES = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type ReasoningEffort = typeof REASONING_EFFORT_VALUES[number]
export type AppMode = 'gallery' | 'engine'
export type AgentApiConfigMode = 'off' | 'native' | 'hybrid'
/** 接口允许的参考图数量上限 */
export const MAX_INPUT_IMAGES = 16
/** 参考图预览中“编辑图片”按钮的默认行为（v0.7.16 起对齐上游画板/遮罩语义；旧值 add-mask 迁移为 mask） */
export type ReferenceImageEditAction = 'ask' | 'sketch' | 'mask'

/** 重试任务时新建任务，还是覆盖原任务 */
export type RetryMode = 'new' | 'overwriteFailed' | 'overwriteAll'

/** 仅客户端：下载和导出时每次询问保存位置，还是直接保存到默认保存地址 */
export type SaveLocationMode = 'ask' | 'default'

/** 字体选择：default 表示使用部署默认（VITE_DEFAULT_UI_FONT / VITE_DEFAULT_MONO_FONT）；builtin 为内置字体，加载来源由 VITE_BUILTIN_FONT_SOURCE 决定 */
export type FontMode = 'default' | 'builtin' | 'system' | 'custom'
export type ColorMode = 'system' | 'light' | 'dark'
export const ZIP_DOWNLOAD_ROUTE_VALUES = [
  'task-selection',
  'favorite-collection-selection',
  'image-context-menu-all',
  'task-detail-all',
  'task-detail-partial',
] as const
export type ZipDownloadRoute = typeof ZIP_DOWNLOAD_ROUTE_VALUES[number]
export const DEFAULT_ZIP_DOWNLOAD_ROUTES: ZipDownloadRoute[] = ['task-selection', 'favorite-collection-selection']
export type BuiltInApiProvider = 'openai' | 'google' | 'xai' | 'bytedance' | 'new-api' | 'sb2api-async' | 'fal'
export type ApiProvider = BuiltInApiProvider | string
export type CustomProviderTemplate = 'http-image'
export const DEFAULT_STREAM_PARTIAL_IMAGES = 1

export type CustomProviderRequestMethod = 'GET' | 'POST'
export type CustomProviderContentType = 'json' | 'multipart'
export type CustomProviderFileSource = 'inputImages' | 'mask'

export interface CustomProviderFileMapping {
  field: string
  source: CustomProviderFileSource
  array?: boolean
}

export interface CustomProviderResultMapping {
  imageUrlPaths?: string[]
  b64JsonPaths?: string[]
}

export interface CustomProviderSubmitMapping {
  path: string
  method?: CustomProviderRequestMethod
  contentType?: CustomProviderContentType
  query?: Record<string, string>
  body?: Record<string, unknown>
  files?: CustomProviderFileMapping[]
  taskIdPath?: string
  result?: CustomProviderResultMapping
  omitValues?: Record<string, Array<string | number | boolean>>
  disabledParameterValues?: DisabledParameterValues
}

export interface CustomProviderPollMapping {
  path: string
  method?: CustomProviderRequestMethod
  query?: Record<string, string>
  intervalSeconds?: number
  statusPath: string
  successValues: string[]
  failureValues: string[]
  errorPath?: string
  result: CustomProviderResultMapping
}

export type CustomProviderImageSize = { mode: 'pixels' } | {
  mode: 'aspect-ratio'
  ratios: string[]
  resolutions: string[]
}

export interface CustomProviderDefinition {
  id: string
  name: string
  template?: CustomProviderTemplate
  capabilityRules?: ImageCapabilityRule[]
  disabledParameterValues?: DisabledParameterValues
  modelList?: {
    path: string
    listPath?: string
    idPath?: string
    nextCursorPath?: string
    cursorParam?: string
  }
  imageSize?: CustomProviderImageSize
  submit: CustomProviderSubmitMapping
  editSubmit?: CustomProviderSubmitMapping
  poll?: CustomProviderPollMapping
  /** 按顺序匹配模型 ID，支持 * 通配符；匹配后使用整套接口映射 */
  modelOverrides?: CustomProviderModelMapping[]
}

export interface ApiProfile {
  id: string
  /** 当前部署指定的默认预置配置。 */
  isDefault?: boolean
  name: string
  /** 预置配置的 Markdown 说明。 */
  description?: string
  provider: ApiProvider
  baseUrl: string
  apiKey: string
  /** 模型 ID 列表，多个模型以 `, ` 分隔 */
  model: string
  /** 首页选中的模型；不在列表中时回退到第一个 */
  selectedModel?: string
  /** Responses 模式下 image_generation 工具独立使用的图像模型 ID；留空时不发送工具模型 ID（走 API 默认）。 */
  imageGenerationModel?: string
  timeout: number
  apiMode: ApiMode
  reasoningEffort?: ReasoningEffort
  /** SVG 编写模型的思考等级（上游 v0.9.5） */
  svgReasoningEffort?: ReasoningEffort
  /** 是否在模型列表中显示（预置配置展示控制，上游 v0.9.5） */
  showInModelList?: boolean
  codexCli: boolean
  apiProxy: boolean
  responseFormatB64Json?: boolean
  streamImages?: boolean
  streamPartialImages?: number
  transparentBackgroundMethod: 'api' | 'local'
  /** 生成 SVG 的文本模型，留空沿用接口默认配置。 */
  svgModel?: string
  /** 请求尺寸收口开关：设为 true 表示服务商真实支持大尺寸原生输出，
   * 跳过 exact_size 大目标的请求尺寸收口（默认收口到 ~1.5MP 原生档）。 */
  nativeLargeOutput?: boolean
  /** 按接口类型记忆的模型 ID：切换 Images/Responses 时互相恢复，
   * 避免单一 model 字段被另一接口类型的模型覆盖。 */
  modelByApiMode?: { images?: string; responses?: string }
  providerDrafts?: Partial<Record<ApiProvider, Partial<Pick<ApiProfile, 'baseUrl' | 'apiKey' | 'model' | 'imageGenerationModel' | 'apiMode' | 'reasoningEffort' | 'codexCli' | 'apiProxy' | 'responseFormatB64Json' | 'streamImages' | 'streamPartialImages' | 'transparentBackgroundMethod'>>>>
}

export interface PresetConfig {
  customProviders: CustomProviderDefinition[]
  profiles: ApiProfile[]
}

/** 打开画板的请求：baseImageSrc 为空时是空白画板，replaceImageId 表示完成后替换该参考图 */
export interface SketchBoardRequest {
  baseImageSrc: string | null
  replaceImageId?: string
}

/** 正在进行的批量提交进度 */
export interface BatchProgress {
  total: number
  started: number
  finished: number
}

/** 批量提交模式：排队逐条执行，或按并发数同时执行 */
export type BatchPromptMode = 'queue' | 'concurrent'

/** 参考图上的评论标注，x / y 为相对原图宽高的比例（0~1） */
export interface ImageComment {
  x: number
  y: number
  text: string
}

export type LocalAutoSaveStatus =
  | 'not_applicable'
  | 'pending'
  | 'saving'
  | 'saved'
  | 'failed'
  | 'needs_permission'

export interface LocalAutoSaveSettings {
  enabled: boolean
  directoryName: string | null
  lastSavedAt: number | null
  lastSavedFolderName: string | null
}

export interface LocalAutoSaveTaskState {
  status: LocalAutoSaveStatus
  folderName?: string
  savedAt?: number
  files?: string[]
  error?: string
}

export type SceneId = 'portrait' | 'general' | 'sticker' | 'skill'
export const SCENE_ID_VALUES = ['portrait', 'general', 'sticker', 'skill'] as const
/** 参与场景草稿隔离的场景。skill 工坊的输入区独立（prompt/输入图恒空），只用 params 部分——
 *  工坊生图尺寸随场景保存/恢复，不被其他场景的参数冲掉。 */
export type SceneDraftSceneId = SceneId

/** 场景草稿：切换场景时按场景保存/恢复的工作区快照（提示词 + 参数 + 输入图引用） */
export interface SceneDraft {
  prompt: string
  params: TaskParams
  /** 输入图只存 IndexedDB 引用 id：图片数据不进草稿，预览 dataUrl 在内存缓存/IndexedDB 按 id 找回 */
  inputImageIds: string[]
  /** 输入图 id 到独立标注层 id 的映射，仅存在标注时保存。 */
  inputMarkupImageIds?: Record<string, string>
}

export type SceneDrafts = Partial<Record<SceneDraftSceneId, SceneDraft>>

export interface SceneDefaults {
  /** COMMON_IMAGE_RATIOS 的比例 key（如 '3:4'、'1:1'）；缺省不覆盖 */
  ratio?: string
  /** 与 src/lib/size.ts 的 SizeTier 对齐 */
  tier?: '1K' | '2K' | '4K'
  transparentBackground?: boolean
}

export interface SceneSettings {
  /** 场景生图配置引用：null = 跟随全局 activeProfileId */
  imageProfileId: string | null
  /** 场景服务商覆盖：必须是所引用 profile 的当前 provider 或其 providerDrafts 已有草稿的 provider；null=跟随该配置当前 */
  imageProviderId?: string | null
  /** 场景模型 ID 覆盖（trim 非空生效）；null=跟随 */
  imageModelOverride?: string | null
  /** 场景图像生成模型覆盖（responses 模式生效）；null=跟随 */
  imageGenerationModelOverride?: string | null
  /** 场景文本模型引用：null = 走全局 textApiProfileId 自动链 */
  textProfileId: string | null
  /** 场景独立保存目录名（句柄存 IndexedDB sceneDirectory:<id>）；null = 跟随全局目录 */
  saveDirectoryName?: string | null
  defaults: SceneDefaults
}

export interface AppSettings {
  /** 旧版单配置字段：保留用于导入/查询参数兼容，实际请求以 active profile 为准 */
  baseUrl: string
  apiKey: string
  model: string
  timeout: number
  apiMode: ApiMode
  codexCli: boolean
  apiProxy: boolean
  streamImages?: boolean
  streamPartialImages?: number
  customProviders: CustomProviderDefinition[]
  providerOrder?: string[]
  clearInputAfterSubmit: boolean
  persistInputOnRestart: boolean
  reuseTaskApiProfileTemporarily: boolean
  alwaysShowRetryButton: boolean
  /** 在收藏夹页新建的任务自动加入当前收藏夹 */
  saveTasksToActiveFavoriteCollection: boolean
  retryMode: RetryMode
  /** 启动时检查 GitHub 上的新版本 */
  autoCheckUpdate: boolean
  /** 仅客户端：把警告和错误写入日志文件 */
  writeLogFile: boolean
  uiFont: FontMode
  /** uiFont 为 custom 时使用的本机字体名称 */
  uiFontName: string
  monoFont: FontMode
  /** monoFont 为 custom 时使用的本机字体名称 */
  monoFontName: string
  /** 仅客户端：默认保存地址本身由 Rust 侧保存，不在设置中 */
  saveLocationMode: SaveLocationMode
  allowPromptRewrite: boolean
  taskCompletionNotification: boolean
  /** 附加图像生成提示词（Google 模型生成提示词 + 搜索提示词；上游 v0.9.0） */
  imagePromptHints: boolean
  enterSubmit: boolean
  /** 切换隐私模式的快捷键，如 Ctrl+Shift+H；空字符串表示禁用 */
  privacyModeShortcut: string
  colorMode: ColorMode
  /** 输出比例自动校正：非 exact_size 任务返回图比例与请求尺寸偏差 >5% 时本地 cover 裁切到目标比例 */
  ratioAutoCorrect: boolean
  /** 偏好设置：是否在首页提供多提示词批量提交 */
  showBatchPrompt: boolean
  /** 多提示词批量提交，提示词之间空两行分隔 */
  batchPromptEnabled: boolean
  batchPromptMode: BatchPromptMode
  /** 并发模式下是否限制并发数（默认开启），关闭时全部同时提交 */
  batchPromptConcurrencyLimited: boolean
  batchPromptConcurrency: number
  referenceImageEditAction: ReferenceImageEditAction
  zipDownloadRoutes: ZipDownloadRoute[]
  localAutoSave: LocalAutoSaveSettings
  /** 全局文本能力路由（反推/标题等文本类功能）：null=自动（跟随生图配置或唯一可用文本配置），
   *  指向 Responses 类型 profile 则显式使用它。归一化只校验有效性，不固化推导值。 */
  textApiProfileId?: string | null
  profiles: ApiProfile[]
  activeProfileId: string
  scenes: Record<SceneId, SceneSettings>
  activeScene: SceneId
}

// ===== 任务参数 =====

/** 编辑任务输入图比例预处理策略 */
export type InputRatioPolicy = 'auto' | 'crop' | 'outpaint' | 'off'

export const OUTPUT_FORMATS = ['png', 'jpeg', 'webp', 'svg', 'gif'] as const
export const IMAGE_COMPLEXITIES = ['auto', 'low', 'medium', 'high'] as const
export const GIF_FRAME_COUNT_RANGE = { min: 2, max: 16 }
export const GIF_FRAME_DURATION_RANGE = { min: 20, max: 2000 }

/** 参数面板中不可选的项及原因，undefined 表示可选 */
export interface ParamDisabledReasons {
  outputFormat?: string
  moderation?: string
  complexity?: string
  gif?: string
  svg?: string
  autoQuality?: string
  extendedQuality?: string
  autoSize?: string
}

export interface TaskParams {
  size: string
  exact_size: boolean
  quality: 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  complexity: typeof IMAGE_COMPLEXITIES[number]
  output_format: typeof OUTPUT_FORMATS[number]
  gif?: import('./lib/gif').GifOptions
  /** 仅 GIF 输出 */
  frame_count: number
  /** 仅 GIF 输出 */
  frame_duration_ms: number
  output_compression: number | null
  moderation: 'auto' | 'low'
  /** Google/Grok 供应商专用参数（上游 v0.9.0） */
  aspect_ratio?: string
  resolution?: string
  google_search?: boolean
  image_search?: boolean
  thinking_level?: 'auto' | 'minimal' | 'low' | 'medium' | 'high'
  n: number
  transparent_output: boolean
  background?: 'auto' | 'transparent' | 'opaque'
  watermark?: boolean
  /** fal.ai Nano Banana 系列安全容忍度 1-6（默认 4，上游 v0.9.11） */
  safety_tolerance?: '1' | '2' | '3' | '4' | '5' | '6'
  /** 编辑任务输入图比例预处理策略（仅 size 为具体尺寸时有意义）：
   *  auto=输入图比例与目标偏差 >2% 时按 crop 处理；off=不做预处理。
   *  网关编辑链路输出画幅=输入图原尺寸，预处理输入图是控画幅的主力手段。 */
  input_ratio_policy?: InputRatioPolicy
}

/** 画廊提示词历史条目：提交生成时记录，供一键回填提示词与参数。 */
export interface PromptHistoryEntry {
  id: string
  prompt: string
  size: string
  quality: TaskParams['quality']
  output_format: TaskParams['output_format']
  n: number
  usedAt: number
}

export const DEFAULT_PARAMS: TaskParams = {
  size: 'auto',
  exact_size: false,
  quality: 'auto',
  complexity: 'auto',
  output_format: 'png',
  frame_count: 9,
  frame_duration_ms: 200,
  output_compression: null,
  moderation: 'low',
  n: 1,
  transparent_output: false,
  input_ratio_policy: 'auto',
}

export type ExactSizeFitMode = 'cover' | 'contain'

export interface ExactSizeTransformRecord {
  mode: ExactSizeFitMode
  sourceWidth: number
  sourceHeight: number
  rawSourceWidth?: number
  rawSourceHeight?: number
  sourceNormalized?: boolean
  targetWidth: number
  targetHeight: number
  scale: number
  drawX: number
  drawY: number
  drawWidth: number
  drawHeight: number
  aspectMismatch: boolean
  /** 实际执行重采样的后端：browser-lanczos3（HQ）或 browser-canvas（兼容回退） */
  resizerBackend?: 'browser-lanczos3' | 'browser-canvas'
  /** Worker → canvas 回退原因（禁止静默质量降级，供详情页展示） */
  resizerFallbackReason?: string
  /** JPEG/WebP 编码失败回退 PNG 的原因（像素已保住，仅格式降级） */
  encoderFallbackReason?: string
}

export type RefusalRecoveryTriggerCategory =
  | 'age_ambiguity'
  | 'nudity_or_explicitness'
  | 'private_or_voyeuristic_framing'
  | 'body_measurement_emphasis'
  | 'missing_reference_dependency'
  | 'identity_exactness'
  | 'unsupported_generation_profile'
  | 'policy_or_safety_refusal'
  | 'unknown'

export interface RefusalRecoveryRecord {
  status: 'not_triggered' | 'recovered' | 'blocked'
  attempt_1: {
    prompt_file: string | null
    result: 'success' | 'refused'
    refusal_summary: string | null
    /** 第一次失败的原始错误信息（区分真审核拒绝与网关误判） */
    first_error?: string
  }
  rewrite: {
    trigger_category: RefusalRecoveryTriggerCategory | null
    summary: string
    preserved_constraints: string[]
  }
  attempt_2: {
    prompt_file: string | null
    result: 'success' | 'refused' | 'not_run'
  }
}

// ===== 输入图片（UI 层面） =====

export interface InputImage {
  /** IndexedDB image store 的 id（SHA-256 hash） */
  id: string
  /** data URL，用于预览 */
  dataUrl: string
  /** 独立保存的透明标注层，坐标与原图一致。 */
  markupImageId?: string
  /** 原图宽度，用于按上传图比例推导目标尺寸 */
  width?: number
  /** 原图高度，用于按上传图比例推导目标尺寸 */
  height?: number
}

export interface MaskDraft {
  targetImageId: string
  maskDataUrl: string
  updatedAt: number
}

/** 贴纸切图入口：生成图（imageId）或任意图片地址（右键场景可能只有 src）。 */
export interface StickerSplitSource {
  imageId?: string
  url?: string
}

export interface PromptReverseSource {
  /** 反推目标图。null = 模态以「粘贴/拖入/选择」落区形式打开，等待输入。 */
  imageId: string | null
}

export interface AgentInputDraft {
  prompt: string
  inputImages: InputImage[]
  maskDraft: MaskDraft | null
  maskEditorImageId: string | null
  updatedAt?: number
}

// ===== 任务记录 =====

export type TaskStatus = 'running' | 'done' | 'error'

export interface ImageTaskLink {
  jobId: string
  state: 'queued' | 'validating' | 'generating' | 'source_ready' | 'enhancing' | 'finalizing' | 'succeeded' | 'failed' | 'cancelled'
  attempts: number
  maxAttempts: number
  sourceAssetId?: string | null
  finalAssetId?: string | null
  updatedAt: string
}

export interface ImageParameterControl {
  allowedValues?: ReadonlyArray<string | number | boolean>
  type: 'string' | 'enum' | 'boolean' | 'integer'
  visible: boolean
  disabledReason?: string
  options?: Array<{ label: string; value: string; disabledReason?: string }>
  min?: number
  max?: number
  nullable?: boolean
  hint?: string
}

export interface ImageSearchGrounding {
  renderedContent?: string
  sources: Array<{ uri: string; title: string; imageUri?: string; domain?: string }>
}

export interface TaskRecord {
  markupImageId?: string | null
  gifCompanionCount?: number
  animation?: import('./lib/gif').GifMetadata
  animations?: import('./lib/gif').GifMetadata[]
  id: string
  /** IndexedDB task generation. Writes from a generation cleared in another tab are rejected. */
  storageGeneration?: number
  prompt: string
  params: TaskParams
  /** 生成时使用的 Provider 类型 */
  apiProvider?: ApiProvider
  /** 生成时使用的 API 配置 ID */
  apiProfileId?: string
  /** 生成时使用的 Provider 名称 */
  apiProfileName?: string
  /** 生成时使用的 API 模式 */
  apiMode?: ApiMode
  /** 生成时使用的模型 ID */
  apiModel?: string
  /** 上游 v0.9.9：fal/自定义异步任务统一载荷；与旧 falRequestId/falEndpoint 字段并存 */
  asyncJob?: TaskAsyncJob
  /** 上游 v0.9.9：链接下载失败的远端输出，任务保留为成功态 */
  remoteOutputs?: RemoteImageOutput[]
  downloadedImageUrls?: string[]
  removedOutputImageIndices?: number[]
  searchPreferences?: string[]
  /** fal.ai 队列请求 ID，用于连接断开后的结果恢复 */
  falRequestId?: string
  /** fal.ai 队列 endpoint，用于连接断开后的状态和结果查询 */
  falEndpoint?: string
  /** fal.ai 任务连接断开后是否等待自动恢复 */
  falRecoverable?: boolean
  /** 自定义异步服务商任务 ID，用于重启后继续查询结果 */
  customTaskId?: string
  /** 自定义异步任务是否等待自动恢复 */
  customRecoverable?: boolean
  /** Image Task API 服务端任务链接，用于状态展示和后续重连恢复 */
  imageTask?: ImageTaskLink
  /** API 返回的实际生效参数，用于标记与请求值不一致的情况 */
  actualParams?: Partial<TaskParams>
  /** 输出图片对应的实际生效参数，key 为 outputImages 中的图片 id */
  actualParamsByImage?: Record<string, Partial<TaskParams>>
  /** 输出图片对应的 API 改写提示词，key 为 outputImages 中的图片 id */
  revisedPromptByImage?: Record<string, string>
  /** 审核/安全拒绝后的最小改写恢复记录 */
  refusalRecovery?: RefusalRecoveryRecord
  /** Gemini 搜索接地来源（上游 v0.9.0） */
  searchGrounding?: ImageSearchGrounding[]
  /** 请求中附加的图像生成和搜索提示词 */
  promptHints?: { prefix: string; suffix: string }
  /** 请求配置支持的可选参数，用于展示默认值 */
  paramSupport?: { thinking: boolean; complexity: boolean }
  /** 是否启用透明背景后处理 */
  transparentOutput?: boolean
  /** 实际发送给 API 的透明背景辅助提示词 */
  transparentPrompt?: string
  /** 透明背景后处理前的原始输出图片 id，顺序对应 outputImages */
  transparentOriginalImages?: string[]
  /** 精确尺寸后处理前的原始输出图片 id，顺序对应 outputImages */
  /** Canonical source image ids whose pixel ratios exactly match their final outputs. */
  exactSizeOriginalImages?: string[]
  /** 精确尺寸本地后处理几何信息，key 为 outputImages 中的图片 id */
  exactSizeTransforms?: Record<string, ExactSizeTransformRecord>
  /** 编辑任务输入图比例预处理记录：policy='crop'/'outpaint' 表示发送前已把输入图
   *  处理到目标比例；'none' 表示决策未触发处理（比例已匹配或策略关闭）。 */
  inputPreprocess?: {
    policy: 'crop' | 'outpaint' | 'none'
    /** 提交时的输入图张数 */
    originalCount: number
    /** outpaint 策略拼在提示词开头的功能性扩边指令（请求侧使用，不写入 prompt） */
    promptHint?: string
    /** 预处理执行失败（解码/canvas 编码等），已回退按原图提交 */
    failed?: boolean
  }
  /** 输入图预处理前的原始输入图 id 列表（与提交时输入图顺序一致），供下载原图 */
  originalInputImageIds?: string[]
  /** 返回图比例与请求尺寸偏差过大，已本地校正到目标比例 */
  ratioCorrected?: boolean
  // 历史任务记录专用（2026-09-11 前注入过画幅提示）；新任务不再写入
  targetAspectPromptHint?: string
  /** 输入图片的 image store id 列表 */
  inputImageIds: string[]
  maskTargetImageId?: string | null
  maskImageId?: string | null
  /** 输出图片的 image store id 列表 */
  outputImages: string[]
  /** 并发多图中失败的输出槽位，requestIndex 为从 0 开始的请求序号 */
  outputErrors?: Array<{ requestIndex: number; error: string }>
  /** 流式生成的中间步骤图片 id 列表，仅失败时保留供排查/下载 */
  streamPartialImageIds?: string[]
  /** API 返回的原始图片 HTTP URL（非 base64 时记录） */
  rawImageUrls?: string[]
  /** 存储配额不足导致输出图只保留在内存缓存、未写入 IndexedDB（刷新后会丢失） */
  outputPersistWarning?: boolean
  /** 发生解析错误时的原始响应 JSON */
  rawResponsePayload?: string
  status: TaskStatus
  error: string | null
  createdAt: number
  /** 本次生成开始时间，重试时不改变原始创建时间 */
  startedAt?: number
  finishedAt: number | null
  /** 总耗时毫秒 */
  elapsed: number | null
  /** Local filesystem archive status; independent from generation status. */
  localAutoSave?: LocalAutoSaveTaskState
  /** 是否收藏 */
  isFavorite?: boolean
  /** 所属收藏夹 ID 列表 */
  favoriteCollectionIds?: string[]
  /** 来源模式：画廊 / 引擎；旧数据可能为 'agent'（智能体 UI 已移除，仅作存量容错） */
  sourceMode?: AppMode | 'agent'
  /** 提交时所属场景；旧任务无此字段视为 general */
  sceneId?: SceneId
  /** Skill 工坊溯源：生成时使用的 skill 稳定 id（来源目录名） */
  skillId?: string
  /** Skill 工坊溯源：生成时的锚点输入原文 */
  skillInput?: string
  /** Agent 对话 ID */
  agentConversationId?: string
  /** Agent 轮次 ID */
  agentRoundId?: string
  /** Agent 消息 ID */
  agentMessageId?: string
  /** Agent 图像工具调用 ID */
  agentToolCallId?: string
  /** Agent 批量图像工具调用 ID */
  agentBatchCallId?: string
  /** Agent 批量图像工具中的稳定条目 ID */
  agentBatchItemId?: string
  /** Agent 图像工具实际动作 */
  agentToolAction?: 'generate' | 'edit' | 'auto' | string
}

export interface FavoriteCollection {
  id: string
  name: string
  createdAt: number
  updatedAt: number
}

// ===== Skill 工坊 =====

export interface SkillSummary {
  /** 展示名（frontmatter name，无则目录名） */
  name: string
  /** 可选中文标题（frontmatter title，未设置/空串为 undefined），展示层回落 name */
  title?: string
  description: string
  /** 来源目录名（内置=public/skills 目录名，本地=一级子目录名），作稳定 id */
  id: string
  source: 'builtin' | 'local'
  body: string
}

// ===== Agent 模式 =====

export type AgentMessageRole = 'user' | 'assistant'
export type AgentRoundStatus = 'running' | 'done' | 'error'

export interface AgentMessage {
  id: string
  role: AgentMessageRole
  content: string
  roundId: string
  inputImageIds?: string[]
  maskTargetImageId?: string | null
  maskImageId?: string | null
  outputTaskIds?: string[]
  createdAt: number
}

export interface AgentRound {
  id: string
  index: number
  parentRoundId?: string | null
  userMessageId: string
  assistantMessageId?: string
  prompt: string
  inputImageIds: string[]
  maskTargetImageId?: string | null
  maskImageId?: string | null
  outputTaskIds: string[]
  responseId?: string
  responseOutput?: ResponsesOutputItem[]
  status: AgentRoundStatus
  error: string | null
  createdAt: number
  finishedAt: number | null
}

export interface AgentConversation {
  id: string
  title: string
  activeRoundId?: string | null
  createdAt: number
  updatedAt: number
  rounds: AgentRound[]
  messages: AgentMessage[]
}

// ===== IndexedDB 存储的图片 =====

export interface StoredImage {
  id: string
  dataUrl: string
  /**
   * 存储层内部字段：IndexedDB 新格式以 Blob 存二进制（省 ~25-33% 空间）。
   * 上层不应读写它——getImage 返回时 dataUrl 已填充、blob 已清空；
   * putImage 写入时若带 blob 则直接落盘不再转换。
   */
  blob?: Blob
  /** 图片首次存储时间（ms） */
  createdAt?: number
  /** 图片来源：用户上传 / API 生成 / 遮罩 */
  source?: 'upload' | 'generated' | 'mask'
  /** 原图宽度 */
  width?: number
  /** 原图高度 */
  height?: number
}

export interface StoredImageThumbnail {
  id: string
  /** 列表缩略图，用于避免卡片页解码完整 4K 原图 */
  thumbnailDataUrl: string
  /** 原图宽度 */
  width?: number
  /** 原图高度 */
  height?: number
  /** 缩略图生成参数版本 */
  thumbnailVersion?: number
}

// ===== API 响应 =====

export interface ImageResponseItem {
  b64_json?: string
  url?: string
  revised_prompt?: string
  size?: string
  quality?: string
  output_format?: string
  output_compression?: number
  moderation?: string
}

export interface ImageApiResponse {
  data: ImageResponseItem[]
  size?: string
  quality?: string
  output_format?: string
  output_compression?: number
  moderation?: string
  n?: number
}

export interface ResponsesInputContentItem {
  type?: string
  text?: string
  image_url?: string
  file_id?: string
  file_url?: string
  file_data?: string
  filename?: string
  detail?: string
}

export interface ResponsesOutputItem {
  id?: string
  type?: string
  status?: string
  action?: string | Record<string, unknown>
  /** function_call: unique call id for sending back function_call_output */
  call_id?: string
  /** function_call: function name */
  name?: string
  /** function_call: JSON-encoded arguments string */
  arguments?: string
  /** function_call_output: JSON/text string or Responses input content */
  output?: string | ResponsesInputContentItem[]
  annotations?: Array<{
    type?: string
    start_index?: number
    end_index?: number
    url?: string
    title?: string
  }>
  content?: Array<{
    type?: string
    text?: string
    refusal?: string
    annotations?: Array<{
      type?: string
      start_index?: number
      end_index?: number
      url?: string
      title?: string
    }>
  }>
  result?: string | {
    b64_json?: string
    base64?: string
    image?: string
    data?: string
  }
  size?: string
  quality?: string
  output_format?: string
  output_compression?: number
  moderation?: string
  revised_prompt?: string
}

export interface ResponsesApiResponse {
  id?: string
  output?: ResponsesOutputItem[]
  tools?: Array<{
    type?: string
    size?: string
    quality?: string
    output_format?: string
    output_compression?: number
    moderation?: string
    n?: number
  }>
}

export interface FalImageFile {
  url?: string
  content_type?: string
  file_name?: string
  width?: number
  height?: number
  b64_json?: string
  base64?: string
  data?: string
}

export interface FalApiResponse {
  svg?: string
  preview_image?: string
  grounding_metadata?: { searchEntryPoint?: { renderedContent?: string }; sourceRendering?: unknown; sources?: unknown[] }
  images?: FalImageFile[]
  image?: FalImageFile | string
  url?: string
  seed?: number
}

// ===== 导出数据 =====

/** ZIP manifest.json 格式 */
export interface ExportData {
  version: number
  exportedAt: string
  backupPart?: {
    id: string
    index: number
    total: number
  }
  settings?: Omit<AppSettings, 'customProviders'> & { customProviders?: CustomProviderDefinition[] }
  tasks?: TaskRecord[]
  favoriteCollections?: FavoriteCollection[]
  defaultFavoriteCollectionId?: string | null
  agentConversations?: AgentConversation[]
  /** imageId → 图片信息 */
  imageFiles?: Record<string, {
    path: string
    createdAt?: number
    source?: 'upload' | 'generated' | 'mask'
    width?: number
    height?: number
    /** 通过链接添加时的原链接 */
    sourceUrl?: string
  }>
  /** imageId → 缩略图信息 */
  thumbnailFiles?: Record<string, {
    path: string
    width?: number
    height?: number
    thumbnailVersion?: number
  }>
}

// ===== Skill（仅客户端） =====

/** 对应 Rust `src-tauri/src/cli/skill.rs` 的 `SkillTarget`：`~/.claude/skills` 或 `~/.agents/skills` */
export type SkillTarget = 'claude' | 'agents'
/** 对应 Rust `State`：找不到用户文件夹、未安装、已安装、已安装但与当前版本不同、同名文件夹不是本应用的 Skill */
export type SkillState = 'notFound' | 'absent' | 'added' | 'outdated' | 'invalid'

export interface SkillInfo {
  /** 随安装包附带的 Skill 文件夹 */
  skillDir: string
  /** `path` 为安装后的 Skill 文件夹 */
  skills: { id: SkillTarget; path: string; state: SkillState }[]
}

export type LightboxContext = { type: 'input' } | {
  type: 'history'
  maskTargetImageId?: string | null
  maskImageId?: string | null
}
