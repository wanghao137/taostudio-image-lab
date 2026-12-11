import type { TaskParams } from '../types'
import { COMMON_SIZE_PRESETS, calculateImageSize as calculateCoreImageSize } from '../../packages/image-job-core/index.mjs'

export const SIZE_PATTERN = /^\s*(\d+)\s*[xX×]\s*(\d+)\s*$/
const RATIO_PATTERN = /^\s*(\d+(?:\.\d+)?)\s*[:xX×]\s*(\d+(?:\.\d+)?)\s*$/
const SIZE_MULTIPLE = 16
const MAX_EDGE = 3840
const MAX_ASPECT_RATIO = 3
const MIN_PIXELS = 655_360
const MAX_PIXELS = 8_294_400
const MAX_1K_PIXELS = 1_572_864

export type SizeTier = '1K' | '2K' | '4K'
export const COMMON_IMAGE_RATIOS = [
  { label: '1:1', value: '1:1' },
  { label: '2:1', value: '2:1' },
  { label: '3:2', value: '3:2' },
  { label: '2:3', value: '2:3' },
  { label: '16:9', value: '16:9' },
  { label: '9:16', value: '9:16' },
  { label: '4:3', value: '4:3' },
  { label: '3:4', value: '3:4' },
  { label: '21:9', value: '21:9' },
  { label: '4:5', value: '4:5' },
  { label: '5:4', value: '5:4' },
  { label: '3:5', value: '3:5' },
  { label: '5:3', value: '5:3' },
] as const

export type CommonImageRatio = typeof COMMON_IMAGE_RATIOS[number]['value']

export interface ImageSize {
  width: number
  height: number
}

function roundToMultiple(value: number, multiple: number) {
  return Math.max(multiple, Math.round(value / multiple) * multiple)
}

function floorToMultiple(value: number, multiple: number) {
  return Math.max(multiple, Math.floor(value / multiple) * multiple)
}

function ceilToMultiple(value: number, multiple: number) {
  return Math.max(multiple, Math.ceil(value / multiple) * multiple)
}

function normalizeDimensions(width: number, height: number) {
  let normalizedWidth = roundToMultiple(width, SIZE_MULTIPLE)
  let normalizedHeight = roundToMultiple(height, SIZE_MULTIPLE)

  const scaleToFit = (scale: number) => {
    normalizedWidth = floorToMultiple(normalizedWidth * scale, SIZE_MULTIPLE)
    normalizedHeight = floorToMultiple(normalizedHeight * scale, SIZE_MULTIPLE)
  }

  const scaleToFill = (scale: number) => {
    normalizedWidth = ceilToMultiple(normalizedWidth * scale, SIZE_MULTIPLE)
    normalizedHeight = ceilToMultiple(normalizedHeight * scale, SIZE_MULTIPLE)
  }

  for (let i = 0; i < 4; i++) {
    const maxEdge = Math.max(normalizedWidth, normalizedHeight)
    if (maxEdge > MAX_EDGE) {
      scaleToFit(MAX_EDGE / maxEdge)
    }

    if (normalizedWidth / normalizedHeight > MAX_ASPECT_RATIO) {
      normalizedWidth = floorToMultiple(normalizedHeight * MAX_ASPECT_RATIO, SIZE_MULTIPLE)
    } else if (normalizedHeight / normalizedWidth > MAX_ASPECT_RATIO) {
      normalizedHeight = floorToMultiple(normalizedWidth * MAX_ASPECT_RATIO, SIZE_MULTIPLE)
    }

    const pixels = normalizedWidth * normalizedHeight
    if (pixels > MAX_PIXELS) {
      scaleToFit(Math.sqrt(MAX_PIXELS / pixels))
    } else if (pixels < MIN_PIXELS) {
      scaleToFill(Math.sqrt(MIN_PIXELS / pixels))
    }
  }

  return { width: normalizedWidth, height: normalizedHeight }
}

export function normalizeImageSize(size: string) {
  const trimmed = size.trim()
  const match = trimmed.match(SIZE_PATTERN)
  if (!match) return trimmed

  const { width, height } = normalizeDimensions(Number(match[1]), Number(match[2]))
  return `${width}x${height}`
}

export function normalizeCodexCliImageSize(size: string) {
  const trimmed = size.trim()
  const match = trimmed.match(SIZE_PATTERN)
  if (!match) return trimmed

  const originalWidth = Number(match[1])
  const originalHeight = Number(match[2])
  const normalized = normalizeDimensions(originalWidth, originalHeight)
  if (normalized.width * normalized.height > MAX_1K_PIXELS) {
    return calculateImageSize('1K', `${normalized.width}:${normalized.height}`) ?? `${normalized.width}x${normalized.height}`
  }

  const { width, height } = normalized
  return `${width}x${height}`
}

export function prependCodexCliSizePrompt(prompt: string, size: string) {
  if (size === 'auto') return prompt
  const trimmed = prompt.trimStart()
  const hint = `Generate at ${size} resolution.`
  if (trimmed.startsWith(hint)) return trimmed
  return `${hint} ${trimmed}`
}

export function stripInjectedCodexCliSizePrompt(prompt: string, originalPrompt: string, size: string) {
  if (size === 'auto') return prompt
  const prefix = `Generate at ${size} resolution.`
  if (originalPrompt.trimStart().startsWith(prefix)) return prompt
  const trimmed = prompt.trimStart()
  if (!trimmed.startsWith(prefix)) return prompt
  return trimmed.slice(prefix.length).trimStart()
}

export function parseImageSize(size: string): ImageSize | null {
  const match = size.trim().match(SIZE_PATTERN)
  if (!match) return null

  const width = Number(match[1])
  const height = Number(match[2])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null
  }

  return { width, height }
}

export function parseRatio(ratio: string) {
  const match = ratio.match(RATIO_PATTERN)
  if (!match) return null

  const width = Number(match[1])
  const height = Number(match[2])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null
  }

  return { width, height }
}

export function formatImageRatio(width: number, height: number) {
  const roundedWidth = Math.round(width)
  const roundedHeight = Math.round(height)
  if (
    !Number.isFinite(roundedWidth) ||
    !Number.isFinite(roundedHeight) ||
    roundedWidth <= 0 ||
    roundedHeight <= 0
  ) {
    return ''
  }

  const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b)
  const divisor = gcd(roundedWidth, roundedHeight)
  const simplifiedWidth = roundedWidth / divisor
  const simplifiedHeight = roundedHeight / divisor
  const simplified = `${simplifiedWidth}:${simplifiedHeight}`
  const commonRatios = [
    [1, 1],
    [2, 1],
    [4, 3],
    [3, 4],
    [3, 2],
    [2, 3],
    [16, 9],
    [9, 16],
    [21, 9],
    [9, 21],
  ]

  for (const [commonWidth, commonHeight] of commonRatios) {
    if (simplifiedWidth === commonWidth && simplifiedHeight === commonHeight) {
      return simplified
    }
  }

  const actualRatio = roundedWidth / roundedHeight
  const squareDelta = Math.abs(actualRatio - 1)
  if (squareDelta <= 0.18) return '≈1:1'

  const nearest = commonRatios
    .map(([commonWidth, commonHeight]) => {
      const ratio = commonWidth / commonHeight
      return {
        label: `${commonWidth}:${commonHeight}`,
        delta: Math.abs(actualRatio - ratio) / ratio,
      }
    })
    .sort((a, b) => a.delta - b.delta)[0]

  if (nearest && nearest.delta <= 0.01) return `≈${nearest.label}`

  const friendlyNearest = Array.from({ length: 12 }, (_, widthIndex) => widthIndex + 1)
    .flatMap((friendlyWidth) =>
      Array.from({ length: 12 }, (_, heightIndex) => heightIndex + 1).map((friendlyHeight) => {
        const ratio = friendlyWidth / friendlyHeight
        const delta = Math.abs(actualRatio - ratio) / ratio
        return {
          label: `${friendlyWidth}:${friendlyHeight}`,
          delta,
          // 在误差接近时偏向更短、更好读的比例，例如 7:6 优于 8:7。
          score: delta + (friendlyWidth + friendlyHeight) * 0.002,
        }
      }),
    )
    .filter((item) => item.label !== simplified)
    .sort((a, b) => a.score - b.score)[0]

  return friendlyNearest && friendlyNearest.delta <= 0.04 ? `≈${friendlyNearest.label}` : simplified
}

export function calculateImageSize(tier: SizeTier, ratio: string) {
  return calculateCoreImageSize(tier, ratio)
}

/**
 * 交付尺寸解析：Provider Request Size ≠ Production Target Size（P0-B）。
 * 请求侧尺寸经 normalizeImageSize 归一化为 16 倍数（Provider 约束，如官方
 * OpenAI 要求 width/height 为 16 的倍数）；但最终生产资产没有该约束——
 * 4:5 4K 的交付目标必须严格是预设原始值 2400x3000，而不是 2400x3008。
 *
 * 规则：若入参尺寸归一化后与某档预设的归一化形态一致，则返回该预设的
 * 原始精确值（预设表本身就是各比例的精确整数目标）；否则原样返回（自定义
 * 尺寸保持用户输入的归一化值）。预设表（engine 直发 provider 的唯一真源）
 * 本身不做任何改动。
 */
let deliverySizeByNormalized: Map<string, ImageSize> | null = null

function buildDeliverySizeIndex(): Map<string, ImageSize> {
  const index = new Map<string, ImageSize>()
  for (const tierPresets of Object.values(COMMON_SIZE_PRESETS)) {
    for (const preset of Object.values(tierPresets)) {
      const normalized = normalizeImageSize(preset)
      const parsed = parseImageSize(preset)
      if (normalized && parsed && !index.has(normalized)) {
        index.set(normalized, parsed)
      }
    }
  }
  return index
}

export function resolveExactDeliverySize(size: string): ImageSize | null {
  const parsed = parseImageSize(size)
  if (!parsed) return null
  if (!deliverySizeByNormalized) deliverySizeByNormalized = buildDeliverySizeIndex()
  const normalized = normalizeImageSize(size)
  return (normalized && deliverySizeByNormalized.get(normalized)) || parsed
}

export const SIZE_TIERS: SizeTier[] = ['1K', '2K', '4K']

export const SIZE_RATIOS = [
  { label: '1:1', value: '1:1' },
  { label: '3:2', value: '3:2' },
  { label: '2:3', value: '2:3' },
  { label: '16:9', value: '16:9' },
  { label: '9:16', value: '9:16' },
  { label: '4:3', value: '4:3' },
  { label: '3:4', value: '3:4' },
  { label: '21:9', value: '21:9' },
]

/** Seedream 5.5 的分辨率档位，每档对应基准边长 1K=1024、1.5K=1536、2K=2048 */

export const SEEDREAM_RESOLUTIONS = ['1K', '1.5K', '2K'] as const

export const SEEDREAM_SIZE_LIMIT_TEXT = '由于模型限制，不符合要求的分辨率会被自动规整：\n宽高比不超过 16:1，总像素限制为 921600-4624220。'

export const SIZE_LIMIT_TEXT = '由于模型限制，不符合要求的分辨率会被自动规整：\n宽高均为 16 的倍数，最大边长 3840px，宽高比不超过 3:1，总像素限制为 655360-8294400。'

export const CODEX_CLI_SIZE_LIMIT_TEXT = '由于模型和 Codex CLI 限制，不符合要求的分辨率会被自动规整：\n宽高均为 16 的倍数，宽高比不超过 3:1，分辨率不超过 1K。'

const MODEL_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '1:2', '2:1', '5:2', '1:4', '4:1', '1:8', '8:1', '1:16', '16:1', '9:19.5', '19.5:9', '9:20', '20:9'].map((label) => {
  const [width, height] = label.split(':').map(Number)
  return { label, value: width / height }
})

/** 分辨率档位的基准边长，档位按总像素的平方根划分 */

export function getSeedreamRatioSize(resolution: string, ratio: string) {
  const parsed = parseRatio(ratio)
  if (!parsed) return ''
  const { width, height } = parsed
  const side = resolution === '1K' ? 1024 : resolution === '1.5K' ? 1536 : 2048
  const short = Math.floor(side / Math.sqrt(Math.max(width, height) / Math.min(width, height)))
  const long = Math.floor(short * Math.max(width, height) / Math.min(width, height))
  return normalizeSeedreamImageSize(width >= height ? `${long}x${short}` : `${short}x${long}`)
}


export function normalizeSeedreamImageSize(size: string) {
  const match = size.match(SIZE_PATTERN)
  if (!match) return ''
  let width = Number(match[1])
  let height = Number(match[2])
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return ''
  for (let i = 0; i < 4; i++) {
    width = Math.min(width, height * 16)
    height = Math.min(height, width * 16)
    const pixels = width * height
    if (pixels < 921600) {
      const scale = Math.sqrt(921600 / pixels)
      width = Math.ceil(width * scale)
      height = Math.ceil(height * scale)
    } else if (pixels > 4624220) {
      const scale = Math.sqrt(4624220 / pixels)
      width = Math.floor(width * scale)
      height = Math.floor(height * scale)
    }
  }
  return `${width}x${height}`
}

// 按档位基准边长算出指定比例的宽高，再按模型限制规整，保证预览与实际发送的尺寸一致。

export function getActualRatioAndResolution(size: string | undefined, requested: Pick<TaskParams, 'aspect_ratio' | 'resolution'>): Pick<TaskParams, 'aspect_ratio' | 'resolution'> {
  const match = size?.match(SIZE_PATTERN)
  if (!match) return {}
  const width = Number(match[1])
  const height = Number(match[2])
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return {}

  // 按对数比较，放大和缩小相同倍数算作相同差距
  const distance = (a: number, b: number) => Math.abs(Math.log(a / b))
  const ratio = width / height
  const side = Math.sqrt(width * height)
  const requestedRatio = parseRatio(requested.aspect_ratio ?? '')
  const closestRatio = MODEL_RATIOS.reduce((best, item) => distance(ratio, item.value) < distance(ratio, best.value) ? item : best)
  const closestTier = RESOLUTION_TIERS.reduce((best, tier) => distance(side, tier.side) < distance(side, best.side) ? tier : best)

  return {
    aspect_ratio: requestedRatio && distance(ratio, requestedRatio.width / requestedRatio.height) <= RATIO_TOLERANCE
      ? requested.aspect_ratio
      : distance(ratio, closestRatio.value) <= RATIO_TOLERANCE ? closestRatio.label : formatImageRatio(width, height),
    resolution: requested.resolution?.toUpperCase() === closestTier.label ? requested.resolution : closestTier.label,
  }
}

/**
 * 每个档位的像素预算上限。
 * 在该预算内、满足所有 OpenAI 约束的前提下，选取总像素最大的候选尺寸。
 */

export function hasImageDimensions(size: { width?: number; height?: number } | undefined): size is { width: number; height: number } {
  return typeof size?.width === 'number' && typeof size.height === 'number' && Number.isSafeInteger(size.width) && Number.isSafeInteger(size.height) && size.width > 0 && size.height > 0
}


const RESOLUTION_TIERS = [
  { label: '512', side: 512 },
  { label: '1K', side: 1024 },
  { label: '1.5K', side: 1536 },
  { label: '2K', side: 2048 },
  { label: '3K', side: 3072 },
  { label: '4K', side: 4096 },
]
const RATIO_TOLERANCE = 0.04

/** 从尺寸字符串解析宽高（上游 v0.9.11 providers/fal 使用；fork size 预设表语义不变） */
export function parseImageDimensions(size: string) {
  const match = size.match(SIZE_PATTERN)
  if (!match) return null
  const dimensions = { width: Number(match[1]), height: Number(match[2]) }
  return hasImageDimensions(dimensions) ? dimensions : null
}
