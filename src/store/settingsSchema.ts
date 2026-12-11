import type { ApiProfile, AppSettings, CustomProviderDefinition, ReferenceImageEditAction, RetryMode } from '../types'
import { DEFAULT_ZIP_DOWNLOAD_ROUTES, ZIP_DOWNLOAD_ROUTE_VALUES } from '../types'
import { supportsResponsesApi } from '../domain/image/modelCatalog'
import { getUnsupportedModelReason } from '../domain/image/modelSupport'
import {
  getImageProfileUnsupportedReason,
  isDedicatedImageModel,
} from '../lib/modelSupportHelpers'
import { normalizeBatchPromptConcurrency } from '../lib/batchPrompts'
import { normalizeStreamPartialImages } from '../lib/defaultApiUrl'
import { normalizeFontMode } from '../lib/fonts'
import { isRecord } from '../lib/isRecord'
import { isPresetConfigOnlyEnabled, isPresetProfile } from '../lib/presetRegistry'
import { DEFAULT_PRIVACY_MODE_SHORTCUT, normalizeShortcutSetting } from '../lib/keyboardShortcut'
import {
  BUILT_IN_PROVIDER_IDS,
  createDefaultDeploymentProfile,
  createDefaultOpenAIProfile,
  getCustomProviderDefinition,
  normalizeProfileCollection,
  resolveApiProfileModel,
  splitModelList,
} from '../providers/profileConfig'
import { getProfileOptions } from '../providers/providerOptions'

export { normalizeReasoningEffort, normalizeStreamPartialImages } from '../lib/defaultApiUrl'
export { getDefaultApiProfileId } from '../providers/profileConfig'
export { normalizeDeploymentProfileEntries, validateDeploymentProviderIds } from '../providers/providerImport'

export type AppSettingScope = 'sync' | 'local' | 'legacy' | 'entity'

/**
 * 全部 AppSettings 字段的归属分类：
 * - sync：随云同步与备份迁移的全局偏好
 * - local：仅本机生效，不参与云同步，也不被导入覆盖
 * - legacy：旧版顶层活跃配置镜像字段，用于旧版导入与查询参数兼容
 * - entity：作为独立实体集合同步与合并的配置/服务商列表
 */
export const APP_SETTINGS_SCOPE = {
  baseUrl: 'legacy',
  apiKey: 'legacy',
  model: 'legacy',
  timeout: 'legacy',
  apiMode: 'legacy',
  codexCli: 'legacy',
  apiProxy: 'legacy',
  streamImages: 'legacy',
  streamPartialImages: 'legacy',
  customProviders: 'entity',
  providerOrder: 'sync',
  clearInputAfterSubmit: 'sync',
  persistInputOnRestart: 'sync',
  reuseTaskApiProfileTemporarily: 'sync',
  alwaysShowRetryButton: 'sync',
  saveTasksToActiveFavoriteCollection: 'sync',
  retryMode: 'sync',
  allowPromptRewrite: 'sync',
  imagePromptHints: 'sync',
  taskCompletionNotification: 'sync',
  autoCheckUpdate: 'sync',
  writeLogFile: 'local',
  enterSubmit: 'sync',
  privacyModeShortcut: 'sync',
  colorMode: 'sync',
  uiFont: 'sync',
  uiFontName: 'sync',
  monoFont: 'sync',
  monoFontName: 'sync',
  showBatchPrompt: 'sync',
  batchPromptEnabled: 'sync',
  batchPromptMode: 'sync',
  batchPromptConcurrencyLimited: 'sync',
  batchPromptConcurrency: 'sync',
  referenceImageEditAction: 'sync',
  zipDownloadRoutes: 'sync',
  saveLocationMode: 'local',
  profiles: 'entity',
  activeProfileId: 'sync',
  // TaoStudio fork 自有设置键
  ratioAutoCorrect: 'local',
  localAutoSave: 'local',
  textApiProfileId: 'sync',
  scenes: 'local',
  activeScene: 'local',
} as const satisfies Record<keyof AppSettings, AppSettingScope>

type KeysWithScope<S extends AppSettingScope> = {
  [K in keyof typeof APP_SETTINGS_SCOPE]: typeof APP_SETTINGS_SCOPE[K] extends S ? K : never
}[keyof typeof APP_SETTINGS_SCOPE]

export type SyncPreferenceSettingKey = KeysWithScope<'sync'>
export type LocalOnlySettingKey = KeysWithScope<'local'>
export type LegacyActiveProfileSettingKey = KeysWithScope<'legacy'>

function getSettingKeysByScope<S extends AppSettingScope>(scope: S): Array<KeysWithScope<S>> {
  return (Object.keys(APP_SETTINGS_SCOPE) as Array<keyof AppSettings>)
    .filter((key): key is KeysWithScope<S> => APP_SETTINGS_SCOPE[key] === scope)
}

export const SYNC_PREFERENCE_SETTING_KEYS = getSettingKeysByScope('sync')
export const LOCAL_ONLY_SETTING_KEYS = getSettingKeysByScope('local')
export const LEGACY_ACTIVE_PROFILE_SETTING_KEYS = getSettingKeysByScope('legacy')

export function pickSettingFields<K extends keyof AppSettings>(settings: AppSettings, keys: readonly K[]): Pick<AppSettings, K> {
  const result = {} as Pick<AppSettings, K>
  for (const key of keys) {
    if (key in settings) result[key] = settings[key]
  }
  return result
}

/** 剥离仅当前部署有效的默认预置标记 */
export function stripProfileDefaultFlag(profile: ApiProfile): ApiProfile {
  if (!('isDefault' in profile)) return profile
  const { isDefault: _ignored, ...rest } = profile
  return rest
}


function normalizeReferenceImageEditAction(value: unknown): ReferenceImageEditAction {
  return value === 'sketch' || value === 'mask' ? value : 'ask'
}

function normalizeRetryMode(value: unknown, alwaysShowRetryButton: boolean): RetryMode {
  if (value === 'overwriteAll') return alwaysShowRetryButton ? value : 'overwriteFailed'
  return value === 'overwriteFailed' ? value : 'new'
}

function normalizeZipDownloadRoutes(value: unknown) {
  if (!Array.isArray(value)) return [...DEFAULT_ZIP_DOWNLOAD_ROUTES]
  const allowed = new Set<string>(ZIP_DOWNLOAD_ROUTE_VALUES)
  return value.filter((item): item is typeof ZIP_DOWNLOAD_ROUTE_VALUES[number] => typeof item === 'string' && allowed.has(item))
}

function normalizeProviderOrder(value: unknown, customProviders: CustomProviderDefinition[]): string[] | undefined {
  if (!Array.isArray(value)) return undefined

  const providerIds = [...BUILT_IN_PROVIDER_IDS, ...customProviders.map((provider) => provider.id)]
  const knownIds = new Set(providerIds)
  const ordered = value
    .map(String)
    .filter((id, idx, list) => knownIds.has(id) && list.indexOf(id) === idx)

  return [...ordered, ...providerIds.filter((id) => !ordered.includes(id))]
}


export function normalizeSettings(input: Partial<AppSettings> | unknown): AppSettings {
  const record = isRecord(input) ? input : {}
  const { customProviders, profiles, activeProfileId, providerOrder } = normalizeProfileCollection(record)
  const active = profiles.find((p) => p.id === activeProfileId) ?? profiles[0]

  return {
    baseUrl: active.baseUrl,
    apiKey: active.apiKey,
    model: active.model,
    timeout: active.timeout,
    apiMode: active.apiMode,
    codexCli: active.codexCli,
    apiProxy: active.apiProxy,
    streamImages: active.streamImages,
    streamPartialImages: active.streamPartialImages,
    customProviders,
    providerOrder: normalizeProviderOrder(providerOrder, customProviders),
    clearInputAfterSubmit: typeof record.clearInputAfterSubmit === 'boolean' ? record.clearInputAfterSubmit : false,
    persistInputOnRestart: typeof record.persistInputOnRestart === 'boolean' ? record.persistInputOnRestart : true,
    reuseTaskApiProfileTemporarily: typeof record.reuseTaskApiProfileTemporarily === 'boolean' ? record.reuseTaskApiProfileTemporarily : false,
    alwaysShowRetryButton: typeof record.alwaysShowRetryButton === 'boolean' ? record.alwaysShowRetryButton : false,
    saveTasksToActiveFavoriteCollection: typeof record.saveTasksToActiveFavoriteCollection === 'boolean' ? record.saveTasksToActiveFavoriteCollection : true,
    retryMode: normalizeRetryMode(record.retryMode, record.alwaysShowRetryButton === true),
    allowPromptRewrite: typeof record.allowPromptRewrite === 'boolean' ? record.allowPromptRewrite : false,
    imagePromptHints: typeof record.imagePromptHints === 'boolean' ? record.imagePromptHints : true,
    taskCompletionNotification: typeof record.taskCompletionNotification === 'boolean' ? record.taskCompletionNotification : false,
    autoCheckUpdate: typeof record.autoCheckUpdate === 'boolean' ? record.autoCheckUpdate : true,
    writeLogFile: typeof record.writeLogFile === 'boolean' ? record.writeLogFile : true,
    enterSubmit: typeof record.enterSubmit === 'boolean' ? record.enterSubmit : false,
    privacyModeShortcut: normalizeShortcutSetting(record.privacyModeShortcut, DEFAULT_PRIVACY_MODE_SHORTCUT),
    colorMode: record.colorMode === 'light' || record.colorMode === 'dark' ? record.colorMode : 'system',
    uiFont: normalizeFontMode(record.uiFont),
    uiFontName: typeof record.uiFontName === 'string' ? record.uiFontName.trim() : '',
    monoFont: normalizeFontMode(record.monoFont),
    monoFontName: typeof record.monoFontName === 'string' ? record.monoFontName.trim() : '',
    showBatchPrompt: typeof record.showBatchPrompt === 'boolean' ? record.showBatchPrompt : false,
    batchPromptEnabled: typeof record.batchPromptEnabled === 'boolean' ? record.batchPromptEnabled : false,
    batchPromptMode: record.batchPromptMode === 'concurrent' ? 'concurrent' : 'queue',
    batchPromptConcurrencyLimited: typeof record.batchPromptConcurrencyLimited === 'boolean' ? record.batchPromptConcurrencyLimited : true,
    batchPromptConcurrency: normalizeBatchPromptConcurrency(record.batchPromptConcurrency),
    referenceImageEditAction: normalizeReferenceImageEditAction(record.referenceImageEditAction),
    zipDownloadRoutes: normalizeZipDownloadRoutes(record.zipDownloadRoutes),
    saveLocationMode: record.saveLocationMode === 'default' ? 'default' : 'ask',
    // TaoStudio fork 自有设置（上游 settingsSchema 不产；直读直传保持 fork 语义）
    ratioAutoCorrect: typeof record.ratioAutoCorrect === 'boolean' ? record.ratioAutoCorrect : false,
    localAutoSave: (record.localAutoSave ?? {}) as import('../types').LocalAutoSaveSettings,
    textApiProfileId: typeof record.textApiProfileId === 'string' ? record.textApiProfileId : 'auto',
        scenes: (record.scenes ?? {}) as unknown as Record<import('../types').SceneId, import('../types').SceneSettings>,
    activeScene: (typeof record.activeScene === 'string' ? record.activeScene : 'portrait') as import('../types').SceneId,
    profiles,
    activeProfileId,
  }
}


export function getActiveApiProfile(settings: Partial<AppSettings> | unknown, normalized = normalizeSettings(settings)): ApiProfile {
  const record = settings && typeof settings === 'object' ? settings as Record<string, unknown> : {}
  const profile = normalized.profiles.find((p) => p.id === normalized.activeProfileId) ?? normalized.profiles[0] ?? createDefaultOpenAIProfile()
  const apiMode = supportsResponsesApi(profile.provider) && (record.apiMode === 'images' || record.apiMode === 'responses')
    ? record.apiMode
    : profile.apiMode

  return resolveApiProfileModel({
    ...profile,
    baseUrl: typeof record.baseUrl === 'string' ? record.baseUrl : profile.baseUrl,
    apiKey: typeof record.apiKey === 'string' ? record.apiKey : profile.apiKey,
    model: typeof record.model === 'string' && record.model.trim() ? record.model : profile.model,
    timeout: typeof record.timeout === 'number' && Number.isFinite(record.timeout) ? record.timeout : profile.timeout,
    apiMode,
    codexCli: typeof record.codexCli === 'boolean' ? record.codexCli : profile.codexCli,
    apiProxy: typeof record.apiProxy === 'boolean' ? record.apiProxy : profile.apiProxy,
    streamImages: getProfileOptions(profile.provider).streaming && typeof record.streamImages === 'boolean' ? record.streamImages : profile.streamImages,
    streamPartialImages: normalizeStreamPartialImages(record.streamPartialImages, profile.streamPartialImages),
  }, undefined, getCustomProviderDefinition(normalized, profile.provider))
}

export function createSettingsForApiProfile(settings: AppSettings, profile: ApiProfile): AppSettings {
  const normalized = normalizeSettings(settings)
  return normalizeSettings({
    ...normalized,
    baseUrl: profile.baseUrl,
    apiKey: profile.apiKey,
    model: profile.model,
    timeout: profile.timeout,
    apiMode: profile.apiMode,
    codexCli: profile.codexCli,
    apiProxy: profile.apiProxy,
    profiles: normalized.profiles.map((item) => item.id === profile.id ? profile : item),
    activeProfileId: profile.id,
  })
}

export const DEFAULT_SETTINGS: AppSettings = normalizeSettings({
  profiles: [createDefaultDeploymentProfile()],
})
