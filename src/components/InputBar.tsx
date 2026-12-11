import { getInputImageLimit } from '../lib/inputImageLimits'
import { lazy, Suspense, useRef, useEffect, useCallback, useState, useLayoutEffect, useMemo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ImageUp, Maximize2, SlidersHorizontal } from 'lucide-react'
import { deleteFavoriteCollection, useStore, createInputImageFromFile, deleteImageIfUnreferenced, removeMultipleTasks, stopBatchPrompts } from '../store'
import { GIF_FRAME_COUNT_RANGE, GIF_FRAME_DURATION_RANGE, IMAGE_COMPLEXITIES, type TaskParams, type TaskRecord } from '../types'
import { ALL_FAVORITES_COLLECTION_ID, getTaskFavoriteCollectionIds as getTaskFavoriteCollectionIdsForState } from '../lib/favoriteState'
import { filterAndSortTasks } from '../lib/taskFilters'
import { splitModelList } from '../lib/apiProfiles'
import { splitBatchPrompts } from '../lib/batchPrompts'
import {
  getContentEditableBoundaryOffset,
  getContentEditableCursor,
  getContentEditablePlainText,
  getContentEditableSelection,
  setContentEditableCursor,
  setContentEditableSelection,
  syncMentionTagSelection,
  escapeHtml,
  getMentionTagHtml,
} from '../lib/contentEditableTools'
import { ensureImageCached } from '../lib/imageCache'
import { isVectorOrAnimatedFormat, supportsExtendedQuality, supportsGptImage26Params } from '../lib/imageModels'
import { toReferenceImage } from '../lib/inputImages'
import { DEFAULT_FAL_IMAGE_SIZE } from '../lib/paramCompatibility'
import { getAtImageQuery, getImageComments, getImageMentionLabel, getPromptIndexFromVisibleIndex, getPromptMentionParts, getSelectedImageMentionLabel, getSelectedTextMentionLabel, imageMentionMatches, insertImageMentionAtVisibleRange, isCursorInSelectedImageMention, stripImageMentionMarkers } from '../lib/promptImageMentions'
import {
  ASSET_4K_RATIO_PRESETS,
  getAsset4KRatioSize,
} from '../lib/asset4kPresets'
import { createMaskPreviewDataUrl } from '../lib/canvasImage'
import { dismissAllTooltips } from '../lib/tooltipDismiss'
import { getSafeBoundingClientRect } from '../lib/domRect'
import { useHintTooltip } from '../hooks/useHintTooltip'
import { useVisibleTasks } from '../hooks/usePrivacyMode'
import { useTooltip } from '../hooks/useTooltip'
import { useIsMobile } from '../hooks/useIsMobile'
import { useImageComposer } from '../hooks/useImageComposer'
import { downloadImageEntriesAsZip, downloadImageIds, formatExportFileTime, getTaskOutputImageZipEntries } from '../lib/downloadImages'
import Select from './Select'
import ViewportTooltip from './ViewportTooltip'
import { CloseIcon, LinkIcon, SketchIcon } from './icons'
import { CommentBadge } from './CommentMarks'
import MarkupOverlay from './input/markupOverlay'

const SizePickerModal = lazy(() => import('./SizePickerModal'))
const AddImageUrlsModal = lazy(() => import('./input/addImageUrlsModal'))
const PromptHistoryPopoverLazy = lazy(() => import('./input/PromptHistoryPopover'))

function getTaskFavoriteCollectionIds(task: TaskRecord) {
  // 调用点全部在事件回调内（点击时执行），getState 实时读取即为最新值。
  return getTaskFavoriteCollectionIdsForState(task, useStore.getState().defaultFavoriteCollectionId)
}

function ButtonTooltip({ visible, text }: { visible: boolean; text: ReactNode }) {
  if (!visible) return null

  return (
    <ViewportTooltip visible className="z-10 whitespace-nowrap">
      {text}
    </ViewportTooltip>
  )
}

function BatchActionButton({
  tooltip,
  className,
  onClick,
  children,
}: {
  tooltip: string
  className: string
  onClick: () => void | Promise<void>
  children: ReactNode
}) {
  const tooltipState = useTooltip()

  return (
    <span className="relative inline-flex" {...tooltipState.handlers}>
      <button
        type="button"
        onClick={() => {
          tooltipState.dismiss()
          void onClick()
        }}
        className={className}
        aria-label={tooltip}
      >
        {children}
      </button>
      <ViewportTooltip visible={tooltipState.visible} className="whitespace-nowrap">
        {tooltip}
      </ViewportTooltip>
    </span>
  )
}

/** API 支持的最大参考图数量 */
const API_MAX_IMAGES = 16

function getFavoriteCollectionTasksForBatch(collectionId: string, tasks: TaskRecord[]) {
  const favoriteTasks = tasks.filter((task) => task.isFavorite)
  if (collectionId === ALL_FAVORITES_COLLECTION_ID) return favoriteTasks
  return favoriteTasks.filter((task) => getTaskFavoriteCollectionIds(task).includes(collectionId))
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

type AtImageOption = { type: 'input'; key: string; label: string; imageId: string; dataUrl: string; imageIndex: number }

function AtImageOptionThumb({ option }: { option: AtImageOption }) {
  return (
    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-gray-200/70 bg-gray-100 dark:border-white/[0.08] dark:bg-white/[0.04]">
      {option.dataUrl && <img src={option.dataUrl} className="h-full w-full object-cover" alt="" />}
    </span>
  )
}

/** localStorage key for persisting the params panel expand/collapse state. */
export const PARAMS_EXPANDED_KEY = 'inputBar.paramsExpanded'

/** Read persisted params-expanded preference. Defaults to false (collapsed). */
export function readParamsExpanded(): boolean {
  try {
    return localStorage.getItem(PARAMS_EXPANDED_KEY) === 'true'
  } catch {
    return false
  }
}

/** Persist params-expanded preference. Silently ignores quota/private-mode errors. */
export function writeParamsExpanded(value: boolean): void {
  try {
    localStorage.setItem(PARAMS_EXPANDED_KEY, String(value))
  } catch {
    // ignore
  }
}

export default function InputBar() {
  const addInputImage = useStore((s) => s.addInputImage)
  const replaceInputImage = useStore((s) => s.replaceInputImage)
  const removeInputImage = useStore((s) => s.removeInputImage)
  const clearInputImages = useStore((s) => s.clearInputImages)
  const setSettings = useStore((s) => s.setSettings)
  const setShowSettings = useStore((s) => s.setShowSettings)
  const setLightboxImageId = useStore((s) => s.setLightboxImageId)
  const setSketchBoard = useStore((s) => s.setSketchBoard)
  const batchProgress = useStore((s) => s.batchProgress)
  const reusedTaskApiModel = useStore((s) => s.reusedTaskApiModel)
  const setReusedTaskApiModel = useStore((s) => s.setReusedTaskApiModel)
  const reusedTaskApiProfileId = useStore((s) => s.reusedTaskApiProfileId)
  const setPromptSelection = useStore((s) => s.setPromptSelection)
  const setConfirmDialog = useStore((s) => s.setConfirmDialog)
  const selectedTaskIds = useStore((s) => s.selectedTaskIds)
  const setSelectedTaskIds = useStore((s) => s.setSelectedTaskIds)
  const clearSelection = useStore((s) => s.clearSelection)
  const selectedFavoriteCollectionIds = useStore((s) => s.selectedFavoriteCollectionIds)
  const setSelectedFavoriteCollectionIds = useStore((s) => s.setSelectedFavoriteCollectionIds)
  const clearFavoriteCollectionSelection = useStore((s) => s.clearFavoriteCollectionSelection)
  // 订阅收窄：完整 tasks 数组只在批量操作回调里按需 getState 读取。
  // 此前整订 s.tasks 让 2738 行的输入栏在每次任务 tick/选中切换时全量重渲染。
  const getTasks = useCallback(() => useStore.getState().tasks, [])
  /** 批量栏收藏图标所需的最小派生值（布尔，引用稳定）。 */
  const allSelectedTasksFavorite = useStore((s) => {
    if (s.selectedTaskIds.length === 0) return false
    const byId = new Map(s.tasks.map((t) => [t.id, t]))
    return s.selectedTaskIds.every((id) => byId.get(id)?.isFavorite === true)
  })
  const favoriteCollections = useStore((s) => s.favoriteCollections)
  const filterStatus = useStore((s) => s.filterStatus)
  const filterFavorite = useStore((s) => s.filterFavorite)
  const activeFavoriteCollectionId = useStore((s) => s.activeFavoriteCollectionId)
  const openFavoritePicker = useStore((s) => s.openFavoritePicker)
  const searchQuery = useStore((s) => s.searchQuery)
  const privacyMode = useStore((s) => Boolean(s.privacyMode))
  const appMode = useStore((s) => s.appMode)
  const setPromptReverseSource = useStore((s) => s.setPromptReverseSource)

  const {
    prompt,
    setPrompt,
    inputImages,
    params,
    setParams,
    settings,
    showToast,
    maskDraft,
    outputCompressionInput,
    setOutputCompressionInput,
    nInput,
    setNInputFocused,
    hasSubmitApiConfig,
    canSubmit,
    submitButtonAriaLabel,
    submitTooltipText,
    promptPlaceholder,
    submitCurrentMode,
    activeProfile,
    isFalProvider,
    moderationDisabled,
    transparentOutputAvailable,
    showTransparentOutputControl,
    transparentOutputEnabled,
    compressionDisabled,
    outputImageLimit,
    isFalTextToImage,
    streamConcurrentByN,
    nLimitHintText,
    displaySize,
    exactSizeDisabled,
    exactSizeEnabled,
    showAsset4KRatioOptions,
    setShowAsset4KRatioOptions,
    generationStrategyItems,
    asset4KSourceSize,
    asset4KOriginalRatioLabel,
    asset4KOriginalSize,
    asset4KSourceSizeLabel,
    asset4KSourceKindLabel,
    asset4KKeepRatioHint,
    activeAsset4KOriginalRatio,
    activeAsset4KRatio,
    atImageLimit,
    uploadImageTooltipText,
    maskTargetImage,
    referenceImages,
    commitOutputCompression,
    commitN,
    applyAsset4KOriginalRatioPreset,
    applyAsset4KRatioPreset,
    nLimitHint,
    hideNLimitHint,
    clearNHintTouchTimer,
    handleNInputChange,
    handleNLimitIncreaseAttempt,
    handleFiles,
  } = useImageComposer()

  const getFilteredTasks = useCallback(() => {
    return filterAndSortTasks(getTasks(), {
      searchQuery,
      filterStatus,
      filterFavorite,
      activeFavoriteCollectionId,
      defaultFavoriteCollectionId: useStore.getState().defaultFavoriteCollectionId,
    })
  }, [getTasks, searchQuery, filterStatus, filterFavorite, activeFavoriteCollectionId])

  const inCollectionOverview = filterFavorite && !activeFavoriteCollectionId

  const getFavoriteCollectionCards = useCallback(() => {
    const tasks = getTasks()
    return [
      {
        id: ALL_FAVORITES_COLLECTION_ID,
        name: '全部',
        tasks: getFavoriteCollectionTasksForBatch(ALL_FAVORITES_COLLECTION_ID, tasks),
      },
      ...favoriteCollections.map((collection) => ({
        id: collection.id,
        name: collection.name,
        collection,
        tasks: getFavoriteCollectionTasksForBatch(collection.id, tasks),
      })),
    ]
  }, [favoriteCollections, getTasks])

  const getFilteredFavoriteCollectionCards = useCallback(() => {
    const favoriteCollectionCards = getFavoriteCollectionCards()
    if (!searchQuery.trim()) return favoriteCollectionCards
    const lowerQuery = searchQuery.toLowerCase()
    return favoriteCollectionCards.filter((collection) => collection.name.toLowerCase().includes(lowerQuery))
  }, [getFavoriteCollectionCards, searchQuery])

  const handleSelectAllVisibleTasks = useCallback(() => {
    setSelectedTaskIds(getFilteredTasks().map((task) => task.id))
  }, [getFilteredTasks, setSelectedTaskIds])

  const handleInvertVisibleTasks = useCallback(() => {
    const filteredTasks = getFilteredTasks()
    const visibleIds = new Set(filteredTasks.map((task) => task.id))
    setSelectedTaskIds((current) => {
      const currentSet = new Set(current)
      const next = current.filter((id) => !visibleIds.has(id))
      filteredTasks.forEach((task) => {
        if (!currentSet.has(task.id)) next.push(task.id)
      })
      return next
    })
  }, [getFilteredTasks, setSelectedTaskIds])

  const handleSelectAllVisibleFavoriteCollections = useCallback(() => {
    setSelectedFavoriteCollectionIds(getFilteredFavoriteCollectionCards().map((collection) => collection.id))
  }, [getFilteredFavoriteCollectionCards, setSelectedFavoriteCollectionIds])

  const handleInvertVisibleFavoriteCollections = useCallback(() => {
    const filteredFavoriteCollectionCards = getFilteredFavoriteCollectionCards()
    const visibleIds = new Set(filteredFavoriteCollectionCards.map((collection) => collection.id))
    setSelectedFavoriteCollectionIds((current) => {
      const currentSet = new Set(current)
      const next = current.filter((id) => !visibleIds.has(id))
      filteredFavoriteCollectionCards.forEach((collection) => {
        if (!currentSet.has(collection.id)) next.push(collection.id)
      })
      return next
    })
  }, [getFilteredFavoriteCollectionCards, setSelectedFavoriteCollectionIds])

  const handleToggleFavorite = useCallback(() => {
    openFavoritePicker(selectedTaskIds)
  }, [openFavoritePicker, selectedTaskIds])

  const handleDeleteSelected = useCallback(() => {
    setConfirmDialog({
      title: '批量删除',
      message: `确定要删除选中的 ${selectedTaskIds.length} 个任务吗？`,
      action: () => {
        removeMultipleTasks(selectedTaskIds)
      },
    })
  }, [selectedTaskIds, setConfirmDialog])

  const handleDownloadSelected = useCallback(async () => {
    const selectedTasks = getTasks().filter((t) => selectedTaskIds.includes(t.id))
    const imageIds = selectedTasks.flatMap(t => t.outputImages || [])
    if (imageIds.length === 0) {
      showToast('选中的任务没有图片', 'info')
      return
    }

    try {
      const timeStr = formatExportFileTime(new Date())
      const fileNameBase = `batch-${timeStr}`
      const { successCount, failCount } = settings.zipDownloadRoutes.includes('task-selection')
        ? await downloadImageEntriesAsZip(getTaskOutputImageZipEntries(selectedTasks), fileNameBase)
        : await downloadImageIds(imageIds, fileNameBase)

      if (successCount === 0) {
        showToast('下载失败', 'error')
      } else if (failCount > 0) {
        showToast(`部分下载失败：成功 ${successCount}，失败 ${failCount}`, 'error')
      } else {
        showToast(successCount > 1 ? `下载成功：${successCount} 张图片` : '下载成功', 'success')
      }
    } catch (err) {
      console.error(err)
      showToast('下载失败', 'error')
    }
    clearSelection()
  }, [getTasks, selectedTaskIds, settings.zipDownloadRoutes, showToast, clearSelection])

  const handleDownloadSelectedFavoriteCollections = useCallback(async () => {
    const selectedIdSet = new Set(selectedFavoriteCollectionIds)
    const selectedCollections = getFavoriteCollectionCards().filter((collection) => selectedIdSet.has(collection.id))
    if (selectedCollections.length === 0) return

    let successCount = 0
    let failCount = 0
    let downloadedCollectionCount = 0
    const useZipDownload = settings.zipDownloadRoutes.includes('favorite-collection-selection')
    const timeStr = formatExportFileTime(new Date())

    try {
      for (const collection of selectedCollections) {
        const entries = getTaskOutputImageZipEntries(collection.tasks)
        if (entries.length === 0) continue
        const zipName = collection.id === ALL_FAVORITES_COLLECTION_ID
          ? `favorites-all-${timeStr}`
          : `favorites-${collection.name}-${timeStr}`
        const result = useZipDownload
          ? await downloadImageEntriesAsZip(entries, zipName)
          : await downloadImageIds(entries.map((entry) => entry.imageId), zipName)
        successCount += result.successCount
        failCount += result.failCount
        if (result.successCount > 0) downloadedCollectionCount++
        if (selectedCollections.length > 1) await delay(100)
      }

      if (successCount === 0) {
        showToast('选中的收藏夹没有图片', 'info')
      } else if (failCount > 0) {
        showToast(`部分下载失败：成功 ${successCount}，失败 ${failCount}`, 'error')
      } else {
        showToast(useZipDownload && downloadedCollectionCount > 1 ? `下载成功：${downloadedCollectionCount} 个压缩包，${successCount} 张图片` : `下载成功：${successCount} 张图片`, 'success')
      }
    } catch (err) {
      console.error(err)
      showToast('下载失败', 'error')
    }
    clearFavoriteCollectionSelection()
  }, [clearFavoriteCollectionSelection, getFavoriteCollectionCards, selectedFavoriteCollectionIds, settings.zipDownloadRoutes, showToast])

  const handleDeleteSelectedFavoriteCollections = useCallback(() => {
    const selectedIdSet = new Set(selectedFavoriteCollectionIds)
    const selectedCollections = favoriteCollections.filter((collection) => selectedIdSet.has(collection.id))
    if (selectedCollections.length === 0) {
      showToast('没有可删除的收藏夹', 'info')
      return
    }
    if (favoriteCollections.length - selectedCollections.length < 1) {
      showToast('至少保留一个收藏夹', 'error')
      return
    }

    const selectedCollectionIds = new Set(selectedCollections.map((collection) => collection.id))
    const imageCount = new Set(
      getTasks()
        .filter((task) => getTaskFavoriteCollectionIds(task).some((id) => selectedCollectionIds.has(id)))
        .flatMap((task) => task.outputImages || []),
    ).size
    setConfirmDialog({
      title: '批量删除收藏夹',
      message: `确定要删除选中的 ${selectedCollections.length} 个收藏夹吗？`,
      checkbox: imageCount > 0
        ? {
            label: `同时删除收藏夹中的图片（${imageCount} 张）`,
            tone: 'danger',
          }
        : undefined,
      action: async (deleteImages = false) => {
        for (const collection of selectedCollections) {
          await deleteFavoriteCollection(collection.id, deleteImages)
        }
        clearFavoriteCollectionSelection()
      },
    })
  }, [clearFavoriteCollectionSelection, favoriteCollections, getTasks, selectedFavoriteCollectionIds, setConfirmDialog, showToast])

  const setMaskEditorImageId = useStore((s) => s.setMaskEditorImageId)
  const moveInputImage = useStore((s) => s.moveInputImage)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const replaceFileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const imagesRef = useRef<HTMLDivElement>(null)
  const prevHeightRef = useRef(42)

  const [isDragging, setIsDragging] = useState(false)
  const [isSingleLine, setIsSingleLine] = useState(true)
  const [submitHover, setSubmitHover] = useState(false)
  const [attachHover, setAttachHover] = useState(false)
  const [showUploadMenu, setShowUploadMenu] = useState(false)
  const [showAddImageUrls, setShowAddImageUrls] = useState(false)
  const [reverseUploadHover, setReverseUploadHover] = useState(false)
  const [imageHintId, setImageHintId] = useState<string | null>(null)
  const [mobileCollapsed, setMobileCollapsed] = useState(false)

  const [paramsExpanded, setParamsExpanded] = useState(() => readParamsExpanded())

  const toggleParamsExpanded = useCallback(() => {
    setParamsExpanded((prev) => {
      const next = !prev
      writeParamsExpanded(next)
      return next
    })
  }, [])
  const [showSizePicker, setShowSizePicker] = useState(false)
  const [showPromptHistory, setShowPromptHistory] = useState(false)
  const promptHistoryAnchorRef = useRef<HTMLDivElement>(null)

  // `/` 快捷聚焦提示词输入框（表单/编辑态/任何模态打开时不触发——
  // 否则会把焦点设到遮罩后面，后续输入进不可见的输入框）
  const hasBlockingOverlay = useStore((s) => Boolean(
    s.detailTaskId || s.lightboxImageId || s.showSettings || s.confirmDialog
    || s.maskEditorImageId || (s.favoritePickerTaskIds?.length ?? 0) > 0 || s.isManageCollectionsModalOpen,
  ))
  useEffect(() => {
    if (hasBlockingOverlay) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (useStore.getState().appMode === 'engine') return
      e.preventDefault()
      textareaRef.current?.focus()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [hasBlockingOverlay])
  const [showMobileUploadMenu, setShowMobileUploadMenu] = useState(false)
  const [maskPreviewUrl, setMaskPreviewUrl] = useState('')
  const [imageDragIndex, setImageDragIndex] = useState<number | null>(null)
  const [imageDragOverIndex, setImageDragOverIndex] = useState<number | null>(null)
  const [atImageMenuIndex, setAtImageMenuIndex] = useState(0)
  const [atImageMenuDismissed, setAtImageMenuDismissed] = useState(false)
  const [touchDragPreview, setTouchDragPreview] = useState<{ src: string; x: number; y: number } | null>(null)
  const handleRef = useRef<HTMLDivElement>(null)
  const dragTouchRef = useRef({ startY: 0, moved: false })
  const suppressHandleClickUntilRef = useRef(0)
  const imageDragIndexRef = useRef<number | null>(null)
  const imageTouchDragRef = useRef({ index: null as number | null, startX: 0, startY: 0, moved: false })
  const imageDragOverIndexRef = useRef<number | null>(null)
  const imageDragPreviewRef = useRef<HTMLElement | null>(null)
  const suppressImageClickRef = useRef(false)
  const replaceImageTargetRef = useRef<{ index: number; id: string } | null>(null)
  const isUserInputRef = useRef(false)
  const isComposingRef = useRef(false)
  const imageHintLockedRef = useRef(false)
  const imageHintReleaseRef = useRef<(() => void) | null>(null)
  const [cursorPos, setCursorPos] = useState(0)
  const [menuLeft, setMenuLeft] = useState(0)
  const maskConflictNoticeShownRef = useRef(false)

  const updateInputBarClearance = useCallback(() => {
    const bar = cardRef.current?.closest<HTMLElement>('[data-input-bar]')
    if (!bar) return

    const rect = bar.getBoundingClientRect()
    const clearance = Math.max(0, window.innerHeight - rect.top)
    document.documentElement.style.setProperty('--input-bar-clearance', `${Math.ceil(clearance)}px`)
  }, [])

  useLayoutEffect(() => {
    const bar = cardRef.current?.closest<HTMLElement>('[data-input-bar]')
    if (!bar) return

    const frame = window.requestAnimationFrame(updateInputBarClearance)
    const observer = new ResizeObserver(updateInputBarClearance)
    observer.observe(bar)

    const visualViewport = window.visualViewport
    window.addEventListener('resize', updateInputBarClearance)
    visualViewport?.addEventListener('resize', updateInputBarClearance)
    visualViewport?.addEventListener('scroll', updateInputBarClearance)

    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', updateInputBarClearance)
      visualViewport?.removeEventListener('resize', updateInputBarClearance)
      visualViewport?.removeEventListener('scroll', updateInputBarClearance)
      document.documentElement.style.removeProperty('--input-bar-clearance')
    }
  }, [updateInputBarClearance])
  const imageHintTimerRef = useRef<number | null>(null)
  const dragCounter = useRef(0)
  const isMobile = useIsMobile()

  const syncPromptFromContentEditable = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    isUserInputRef.current = true
    const range = getContentEditableSelection(el)
    setCursorPos(range.start)
    syncMentionTagSelection(el)
    setPrompt(getContentEditablePlainText(el))
  }, [setPrompt])

  const qualityOptions = [
    ...(!isFalProvider ? [{ label: 'auto', value: 'auto' }] : []),
    { label: 'low', value: 'low' },
    { label: 'medium', value: 'medium' },
    { label: 'high', value: 'high' },
    ...(supportsExtendedQuality(activeProfile)
      ? [
          { label: 'xhigh', value: 'xhigh' },
          { label: 'max', value: 'max' },
        ]
      : []),
  ]
  const complexityAvailable = supportsGptImage26Params(activeProfile)
  const vectorAndAnimatedFormatsAvailable = complexityAvailable && appMode === 'gallery'
  // 多模型切换（上游 v0.7.16）：模型 ID 支持逗号分隔列表，首页按配置记忆选择。
  const isTemporarilyReusedProfile = Boolean(settings.reuseTaskApiProfileTemporarily && reusedTaskApiProfileId && activeProfile.id === reusedTaskApiProfileId)
  const modelOptions = useMemo(() => (
    splitModelList(settings.profiles.find((profile) => profile.id === activeProfile.id)?.model ?? activeProfile.model)
      .map((model) => ({ label: model, value: model }))
  ), [activeProfile.id, activeProfile.model, settings.profiles])
  const handleModelChange = useCallback((model: string) => {
    if (isTemporarilyReusedProfile) {
      setReusedTaskApiModel(model)
      return
    }
    setSettings({
      profiles: settings.profiles.map((profile) => profile.id === activeProfile.id ? { ...profile, selectedModel: model } : profile),
    })
  }, [activeProfile.id, isTemporarilyReusedProfile, setReusedTaskApiModel, setSettings, settings.profiles])
  // 场景对图像模型有显式覆盖时切换器不生效（覆盖优先级高于 selectedModel），直接隐藏。
  const sceneModelOverride = !isTemporarilyReusedProfile
    ? (settings.scenes[settings.activeScene]?.imageModelOverride?.trim() || '')
    : ''
  // 多提示词批量提交（上游 v0.7.16）：偏好设置开启后，提示词之间空两行分隔。
  const batchRunning = Boolean(batchProgress)
  const batchEnabled = settings.showBatchPrompt && settings.batchPromptEnabled
  const batchPromptCount = useMemo(() => (batchEnabled ? splitBatchPrompts(prompt).length : 0), [batchEnabled, prompt])
  const transparentOutputHint = useHintTooltip()
  const handleTransparentOutputMenuOpenChange = useCallback((open: boolean) => {
    if (open) transparentOutputHint.hide()
  }, [transparentOutputHint.hide])
  const compressionHint = useHintTooltip({ enabled: () => compressionDisabled })
  const moderationHint = useHintTooltip({ enabled: () => moderationDisabled })
  const sizeHint = useHintTooltip({ enabled: () => isFalTextToImage || activeProfile.codexCli })
  const exactSizeHint = useHintTooltip({ enabled: () => exactSizeDisabled })
  const inputRatioHint = useHintTooltip({ enabled: () => inputImages.length > 0 && params.size === 'auto' })
  const qualityHint = useHintTooltip({ enabled: () => settings.codexCli || isFalProvider })
  const cursorPosition = cursorPos
  const visiblePrompt = stripImageMentionMarkers(prompt)
  const atImageSourceCount = inputImages.length
  const atImageQuery = isCursorInSelectedImageMention(prompt, cursorPosition)
    ? null
    : getAtImageQuery(visiblePrompt, cursorPosition, { length: atImageSourceCount })
  const atImageOptions = atImageQuery
    ? [
        ...inputImages
          .map((img, index) => ({
            type: 'input',
            key: `input:${img.id}:${index}`,
            label: getImageMentionLabel(index),
            imageId: img.id,
            dataUrl: img.dataUrl,
            imageIndex: index,
          } satisfies AtImageOption))
          .filter((option) => imageMentionMatches(atImageQuery.query, option.imageIndex)),
      ]
    : []
  const showAtImageMenu = !atImageMenuDismissed && atImageOptions.length > 0





  const selectAtImageOption = useCallback((option: AtImageOption) => {
    const el = textareaRef.current
    const cursor = el ? getContentEditableCursor(el) : prompt.length
    const query = getAtImageQuery(stripImageMentionMarkers(prompt), cursor, { length: atImageSourceCount })
    setAtImageMenuDismissed(true)
    setAtImageMenuIndex(0)
    if (!query) return

    const mentionText = getImageMentionLabel(option.imageIndex)
    const nextCursor = query.start + mentionText.length
    if (el) {
      el.focus()
      setContentEditableSelection(el, query.start, cursor)
      if (document.execCommand('insertHTML', false, getMentionTagHtml(mentionText))) {
        setContentEditableCursor(el, nextCursor)
        syncPromptFromContentEditable()
        return
      }
    }

    const next = insertImageMentionAtVisibleRange(prompt, query.start, cursor, option.imageIndex)
    isUserInputRef.current = false
    setPrompt(next.prompt)
    window.setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        setContentEditableCursor(textareaRef.current, next.cursor)
      }
    }, 0)
  }, [atImageSourceCount, prompt, setPrompt, syncPromptFromContentEditable])



  const insertPromptTextAtSelection = useCallback((text: string) => {
    const el = textareaRef.current
    // 换行文本改用 state 渲染以避免 execCommand 插入 <br>/<div> 导致高度和换行异常
    if (el && !text.includes('\n')) {
      el.focus()
      if (document.execCommand('insertText', false, text)) {
        syncPromptFromContentEditable()
        return
      }
    }

    const selection = el ? getContentEditableSelection(el) : { start: prompt.length, end: prompt.length }
    const promptStart = getPromptIndexFromVisibleIndex(prompt, selection.start)
    const promptEnd = getPromptIndexFromVisibleIndex(prompt, selection.end)
    const nextPrompt = `${prompt.slice(0, promptStart)}${text}${prompt.slice(promptEnd)}`
    const nextCursor = selection.start + text.length
    isUserInputRef.current = false
    setPrompt(nextPrompt)
    window.setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        setContentEditableCursor(textareaRef.current, nextCursor)
      }
    }, 0)
  }, [prompt, setPrompt, syncPromptFromContentEditable])

  const handleClearPrompt = useCallback(() => {
    isUserInputRef.current = false
    setPrompt('')
    if (textareaRef.current) {
      textareaRef.current.innerHTML = ''
      textareaRef.current.focus()
    }
  }, [setPrompt])

  useEffect(() => () => {
    if (imageHintTimerRef.current != null) {
      window.clearTimeout(imageHintTimerRef.current)
    }
    imageHintReleaseRef.current?.()
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!maskDraft || !maskTargetImage) {
      setMaskPreviewUrl('')
      return
    }

    createMaskPreviewDataUrl(maskTargetImage.dataUrl, maskDraft.maskDataUrl)
      .then((url) => {
        if (!cancelled) setMaskPreviewUrl(url)
      })
      .catch(() => {
        if (!cancelled) setMaskPreviewUrl('')
      })

    return () => {
      cancelled = true
    }
  }, [maskDraft, maskTargetImage?.id, maskTargetImage?.dataUrl])

  const clearImageHintTimer = () => {
    if (imageHintTimerRef.current != null) {
      window.clearTimeout(imageHintTimerRef.current)
      imageHintTimerRef.current = null
    }
  }

  const showImageHint = (id: string) => setImageHintId(id)

  const hideImageHint = () => {
    if (imageHintLockedRef.current) return
    setImageHintId(null)
    clearImageHintTimer()
  }

  const hideLockedImageHint = () => {
    imageHintLockedRef.current = false
    imageHintReleaseRef.current?.()
    imageHintReleaseRef.current = null
    setImageHintId(null)
    clearImageHintTimer()
  }

  const showImageHintUntilRelease = (id: string) => {
    if (imageHintLockedRef.current) {
      setImageHintId(id)
      return
    }
    imageHintLockedRef.current = true
    setImageHintId(id)
    const release = () => {
      window.removeEventListener('mouseup', release)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('dragend', release)
      if (imageHintReleaseRef.current === release) {
        imageHintReleaseRef.current = null
        imageHintLockedRef.current = false
        setImageHintId(null)
        clearImageHintTimer()
      }
    }
    imageHintReleaseRef.current = release
    window.addEventListener('mouseup', release)
    window.addEventListener('pointerup', release)
    window.addEventListener('dragend', release)
  }

  const handleFilesRef = useRef(handleFiles)
  handleFilesRef.current = handleFiles

  const openReplaceReferenceFilePicker = useCallback((idx: number, imageId: string) => {
    replaceImageTargetRef.current = { index: idx, id: imageId }
    replaceFileInputRef.current?.click()
  }, [])

  const commitReferenceEditChoice = useCallback((choice: 'sketch' | 'mask', remember?: boolean) => {
    if (remember) setSettings({ referenceImageEditAction: choice })
  }, [setSettings])

  const handleEditReferenceImage = useCallback((img: (typeof inputImages)[number], idx: number, isMaskTarget: boolean) => {
    // 已是遮罩主图时继续编辑遮罩
    if (isMaskTarget) {
      setMaskEditorImageId(img.id)
      return
    }

    const openSketch = () => setSketchBoard({ baseImageSrc: img.dataUrl, replaceImageId: img.id })
    const openMask = () => {
      if (maskDraft) {
        showToast('只能有一张遮罩图，请先移除现有遮罩', 'info')
        return
      }
      setMaskEditorImageId(img.id)
    }

    if (settings.referenceImageEditAction === 'sketch') {
      openSketch()
      return
    }
    if (settings.referenceImageEditAction === 'mask') {
      openMask()
      return
    }

    setConfirmDialog({
      title: '编辑图片',
      message: '画板可在图片上手绘、评论，标注修改意图；遮罩可指定需要重绘的区域；替换图片直接换一张参考图文件。\n若勾选下方选项，之后可在 **设置-习惯配置** 中修改。',
      checkbox: { label: '以后默认执行此选择' },
      buttons: [
        {
          label: '遮罩',
          tone: 'secondary',
          action: (remember) => {
            commitReferenceEditChoice('mask', remember)
            openMask()
          },
        },
        {
          label: '画板',
          tone: 'primary',
          action: (remember) => {
            commitReferenceEditChoice('sketch', remember)
            openSketch()
          },
        },
        {
          label: '替换图片',
          tone: 'secondary',
          action: () => {
            openReplaceReferenceFilePicker(idx, img.id)
          },
        },
      ],
    })
  }, [commitReferenceEditChoice, maskDraft, openReplaceReferenceFilePicker, setConfirmDialog, setMaskEditorImageId, setSketchBoard, settings.referenceImageEditAction, showToast])

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    await handleFilesRef.current(e.target.files || [])
    e.target.value = ''
  }

  const handleReplaceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    const target = replaceImageTargetRef.current
    replaceImageTargetRef.current = null
    if (!file || !target) return

    try {
      const image = await createInputImageFromFile(file)
      if (!image) {
        showToast('请选择有效图片', 'error')
        return
      }

      const currentImages = useStore.getState().inputImages
      const currentIdx = currentImages.findIndex((item) => item.id === target.id)
      const targetIdx = currentIdx >= 0 ? currentIdx : target.index
      const previous = currentImages[targetIdx]
      if (!previous) {
        void deleteImageIfUnreferenced(image.id)
        showToast('原参考图已不存在', 'error')
        return
      }
      if (previous.id === image.id) {
        showToast('参考图未变化', 'info')
        return
      }
      if (currentImages.some((item, itemIdx) => itemIdx !== targetIdx && item.id === image.id)) {
        showToast('这张图片已在参考图中', 'info')
        return
      }

      replaceInputImage(targetIdx, image)
      showToast('参考图已替换', 'success')
    } catch (err) {
      showToast(`参考图替换失败：${err instanceof Error ? err.message : String(err)}`, 'error')
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // 兼容部分输入法：用 Enter 确认候选字时会额外派发 Enter keydown，
    // 组字期间忽略该事件，避免重复插入或误触发提交/换行。
    if (e.key === 'Enter' && (e.nativeEvent.isComposing || isComposingRef.current || e.nativeEvent.keyCode === 229)) {
      return
    }

    if (showAtImageMenu) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setAtImageMenuIndex((idx) => (idx + 1) % atImageOptions.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setAtImageMenuIndex((idx) => (idx - 1 + atImageOptions.length) % atImageOptions.length)
        return
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault()
        selectAtImageOption(atImageOptions[atImageMenuIndex] ?? atImageOptions[0])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setAtImageMenuIndex(0)
        textareaRef.current?.blur()
        return
      }
    }

    // 阻止 contentEditable 默认换行
    if (e.key === 'Enter') {
      e.preventDefault()

      const isModifier = e.ctrlKey || e.metaKey

      if (settings.enterSubmit) {
        if (e.shiftKey) {
          insertPromptTextAtSelection('\n')
        } else if (!isModifier) {
          if (canSubmit && !batchRunning) submitCurrentMode()
        }
      } else {
        if (isModifier) {
          if (canSubmit && !batchRunning) submitCurrentMode()
        } else {
          insertPromptTextAtSelection('\n')
        }
      }
      return
    }
  }

  const handlePromptPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const text = e.clipboardData.getData('text/plain')
    if (!text) return
    if (Array.from(e.clipboardData.items).some((item) => item.type.startsWith('image/'))) return

    e.preventDefault()
    insertPromptTextAtSelection(text.replace(/\r\n?/g, '\n'))
  }

  const handlePromptCopy = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const el = textareaRef.current
    if (!el) return

    const selection = getContentEditableSelection(el)
    if (selection.start === selection.end) return

    const promptStart = getPromptIndexFromVisibleIndex(prompt, selection.start)
    const promptEnd = getPromptIndexFromVisibleIndex(prompt, selection.end)
    const text = stripImageMentionMarkers(prompt.slice(promptStart, promptEnd))
    const copyText = /^\s*@图\d+\s*$/.test(text) ? text.trim() : text

    e.preventDefault()
    e.clipboardData.setData('text/plain', copyText)
  }

  // 粘贴图片（加为生图参考图）。反推模态打开期间让位——落区态的粘贴归反推（见 PromptReverseModal）。
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (useStore.getState().promptReverseSource) return
      const items = e.clipboardData?.items
      if (!items) return
      const imageFiles: File[] = []
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) imageFiles.push(file)
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault()
        handleFilesRef.current(imageFiles)
      }
    }
    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [])

  // 拖拽图片 - 监听整个页面
  useEffect(() => {
    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      // 反推模态打开期间不弹全页拖拽遮罩，落区自己接管。
      if (useStore.getState().promptReverseSource) return
      dragCounter.current++
      if (e.dataTransfer?.types.includes('Files')) {
        setIsDragging(true)
      }
    }

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
    }

    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (useStore.getState().promptReverseSource) return
      dragCounter.current--
      if (dragCounter.current === 0) {
        setIsDragging(false)
      }
    }

    const handleDrop = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      dragCounter.current = 0
      setIsDragging(false)
      // 反推模态打开期间让位：拖入的图片归反推落区（其 drop 事件会冒泡到这里）。
      if (useStore.getState().promptReverseSource) return
      const files = e.dataTransfer?.files
      if (files && files.length > 0) {
        handleFilesRef.current(files)
        return
      }

      const transferredText = e.dataTransfer?.getData('text/plain')

      // 任务卡拖拽载荷（画廊任务 → 参考图）
      const imageIds = transferredText?.startsWith('task-images:')
        ? transferredText.slice('task-images:'.length).split(',')
        : transferredText?.startsWith('task-image:')
        ? [transferredText.slice('task-image:'.length)]
        : []

      if (imageIds.length > 0) {
        Promise.all(imageIds.map(async (imageId) => {
          const dataUrl = await ensureImageCached(imageId)
          if (!dataUrl) {
            showToast('部分图片已不存在', 'error')
            return
          }
          addInputImage(await toReferenceImage(imageId, dataUrl))
        })).then(() => {
          showToast('已上传图片', 'success')
        }).catch((err) => showToast(`上传图片失败：${err instanceof Error ? err.message : String(err)}`, 'error'))
      }
    }

    document.addEventListener('dragenter', handleDragEnter)
    document.addEventListener('dragover', handleDragOver)
    document.addEventListener('dragleave', handleDragLeave)
    document.addEventListener('drop', handleDrop)

    return () => {
      document.removeEventListener('dragenter', handleDragEnter)
      document.removeEventListener('dragover', handleDragOver)
      document.removeEventListener('dragleave', handleDragLeave)
      document.removeEventListener('drop', handleDrop)
    }
  }, [addInputImage, showToast])

  const adjustTextareaHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return

    // 提示词框自身高度上限 8rem（128px，约 3 行）
    const maxH = 128

    // 1. 清零高度以获取真实文本高度
    el.style.transition = 'none'
    el.style.height = '0'
    el.style.overflowY = 'hidden'
    const scrollH = el.scrollHeight

    const placeholderEl = el.parentElement?.querySelector('.prompt-placeholder')
    const placeholderH = placeholderEl ? placeholderEl.scrollHeight : 0
    const minH = Math.max(42, placeholderH)

    const desired = Math.max(scrollH, minH)
    const targetH = desired > maxH ? maxH : desired

    // 判断是否为单行
    setIsSingleLine(desired <= minH)

    // 2. 回设旧高度并重绘以准备触发动画
    el.style.height = prevHeightRef.current + 'px'
    void el.offsetHeight

    // 3. 恢复平滑过渡并设置新目标高度
    el.style.transition = 'height 150ms ease, border-color 200ms, box-shadow 200ms'
    el.style.height = targetH + 'px'
    el.style.overflowY = desired > maxH ? 'auto' : 'hidden'

    prevHeightRef.current = targetH
  }, [])

  // 同步 prompt 至 contentEditable
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    // 输入时不重复渲染以防光标跳动
    if (isUserInputRef.current) {
      isUserInputRef.current = false
      return
    }
    const parts = getPromptMentionParts(prompt, inputImages)
    const html = prompt
      ? parts.map((part) =>
          part.type === 'mention'
              ? `<span contenteditable="false" class="mention-tag" data-mention-text="${part.mentionText ?? getSelectedImageMentionLabel(part.imageIndex ?? 0)}">${part.text}</span>`
            : part.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        ).join('')
      : ''
    if (el.innerHTML !== html) {
      el.innerHTML = html
    }
  }, [prompt, inputImages])

  // 补 <br> 哨兵避免 pre-wrap 吃掉行尾 \n，同时不影响纯文本读取。
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    const last = el.lastChild
    const hasSentinel = last instanceof HTMLBRElement && last.dataset.sentinelBr === 'true'
    const needSentinel = prompt.endsWith('\n')
    if (needSentinel && !hasSentinel) {
      const br = document.createElement('br')
      br.dataset.sentinelBr = 'true'
      el.appendChild(br)
    } else if (!needSentinel && hasSentinel) {
      last.remove()
    }
  }, [prompt, inputImages])

  useEffect(() => {
    adjustTextareaHeight()
  }, [prompt, inputImages, adjustTextareaHeight, isMobile, mobileCollapsed])

  // 监听 selectionchange 更新光标位置（onSelect 在 contentEditable 下不可靠）
  useEffect(() => {
    const handleSelectionChange = () => {
      const el = textareaRef.current
      if (!el) return
      const sel = window.getSelection()
      if (!sel || sel.rangeCount === 0) return

      const domRange = sel.getRangeAt(0)
      try {
        if (!domRange.intersectsNode(el)) {
          syncMentionTagSelection(el)
          return
        }
      } catch {
        return
      }

      const range = getContentEditableSelection(el)
      setCursorPos(range.start)
      // 记录选区供画板等外部入口插入胶囊并覆盖选中内容；只记录完全落在输入框内的选区。
      if (domRange.startContainer && el.contains(domRange.startContainer) && el.contains(domRange.endContainer)) {
        setPromptSelection({ start: range.start, end: range.end })
      }
      syncMentionTagSelection(el)

      const rangeRect = domRange.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      if (rangeRect.width === 0 && rangeRect.height === 0) return
      setMenuLeft(rangeRect.left - elRect.left)
    }
    document.addEventListener('selectionchange', handleSelectionChange)
    return () => document.removeEventListener('selectionchange', handleSelectionChange)
  }, [])

  // 点击外部时使 input 栏失焦
  useEffect(() => {
    const handleGlobalMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return

      if (document.activeElement instanceof HTMLElement) {
        // 若当前聚焦在输入栏内
        if (document.activeElement.closest('[data-input-bar]')) {
          // 若点击在输入栏外部
          if (!target.closest('[data-input-bar]')) {
            document.activeElement.blur()
          }
        }
      }
    }

    document.addEventListener('mousedown', handleGlobalMouseDown, true)
    return () => {
      document.removeEventListener('mousedown', handleGlobalMouseDown, true)
    }
  }, [])
  useEffect(() => {
    adjustTextareaHeight()
  }, [inputImages.length, Boolean(maskDraft), maskPreviewUrl, adjustTextareaHeight])

  // “+”菜单打开时点击外部关闭
  useEffect(() => {
    if (!showUploadMenu) return
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target?.closest('[data-add-image-menu]')) setShowUploadMenu(false)
    }
    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [showUploadMenu])

  useEffect(() => {
    window.addEventListener('resize', adjustTextareaHeight)
    return () => window.removeEventListener('resize', adjustTextareaHeight)
  }, [adjustTextareaHeight])

  // 移动端拖动条手势
  useEffect(() => {
    const el = handleRef.current
    if (!el) return
    const onTouchStart = (e: TouchEvent) => {
      dragTouchRef.current = { startY: e.touches[0].clientY, moved: false }
    }
    const onTouchMove = (e: TouchEvent) => {
      const dy = e.touches[0].clientY - dragTouchRef.current.startY
      if (Math.abs(dy) > 10) dragTouchRef.current.moved = true
      if (dy > 30) setMobileCollapsed(true)
      if (dy < -30) setMobileCollapsed(false)
    }
    const onTouchEnd = () => {
      if (dragTouchRef.current.moved) {
        suppressHandleClickUntilRef.current = Date.now() + 500
      }
    }
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    el.addEventListener('touchend', onTouchEnd)
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
    }
  }, [])

  const selectClass = 'px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] text-xs transition-all duration-200 shadow-sm'

  const getTouchDropIndex = (touch: React.Touch) => {
    const target = document
      .elementFromPoint(touch.clientX, touch.clientY)
      ?.closest<HTMLElement>('[data-input-image-index]')
    if (!target) return null
    const idx = Number(target.dataset.inputImageIndex)
    if (!Number.isInteger(idx)) return null
    const rect = getSafeBoundingClientRect(target)
    if (!rect) return null
    return touch.clientX < rect.left + rect.width / 2 ? idx : idx + 1
  }

  const normalizeImageDropIndex = (idx: number) => {
    const minIdx = maskTargetImage ? 1 : 0
    return Math.max(minIdx, Math.min(inputImages.length, idx))
  }

  const isBeforeMaskDropArea = (clientX: number) => {
    if (!maskTargetImage) return false
    const maskEl = document.querySelector<HTMLElement>('[data-input-image-index="0"]')
    if (!maskEl) return false
    const rect = getSafeBoundingClientRect(maskEl)
    if (!rect) return false
    return clientX < rect.left + rect.width / 2
  }

  const resetImageDrag = () => {
    setImageDragIndex(null)
    setImageDragOverIndex(null)
    imageDragIndexRef.current = null
    imageDragOverIndexRef.current = null
    imageTouchDragRef.current = { index: null, startX: 0, startY: 0, moved: false }
    setTouchDragPreview(null)
    imageDragPreviewRef.current?.remove()
    imageDragPreviewRef.current = null
    hideImageHint()
  }

  useEffect(() => {
    if (!touchDragPreview) return
    const previousOverflow = document.body.style.overflow
    const previousOverscroll = document.body.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.body.style.overscrollBehavior = 'none'
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.overscrollBehavior = previousOverscroll
    }
  }, [touchDragPreview])

  const getDataTransferDragIndex = (e: React.DragEvent) => {
    const value = e.dataTransfer.getData('text/plain')
    const idx = Number(value)
    return Number.isInteger(idx) ? idx : null
  }

  const setImageDragTarget = (idx: number | null, clientX?: number) => {
    const fromIdx = imageDragIndexRef.current
    if (fromIdx !== null && maskTargetImage && (idx === 0 || (clientX != null && isBeforeMaskDropArea(clientX)))) {
      showImageHint(maskTargetImage.id)
      imageDragOverIndexRef.current = null
      setImageDragOverIndex(null)
      return
    }

    if (fromIdx !== null) hideImageHint()
    const normalizedIdx = idx == null ? null : normalizeImageDropIndex(idx)
    const isNoopTarget = fromIdx !== null && normalizedIdx !== null && (normalizedIdx === fromIdx || normalizedIdx === fromIdx + 1)
    const nextIdx = isNoopTarget ? null : normalizedIdx
    imageDragOverIndexRef.current = nextIdx
    setImageDragOverIndex(nextIdx)
  }

  const renderImageThumb = (img: (typeof inputImages)[number], idx: number) => {
    const isMaskTarget = maskDraft?.targetImageId === img.id
    const canEdit = !maskTargetImage || isMaskTarget
    const imageHintText = isMaskTarget ? '遮罩图必须为第一张图' : ''
    const displaySrc = isMaskTarget && maskPreviewUrl ? maskPreviewUrl : img.dataUrl
    const isImageDragging = imageDragIndex === idx
    const isLast = idx === inputImages.length - 1
    const showDropBefore = imageDragOverIndex === idx && imageDragIndex !== idx
    const showDropAfter = imageDragOverIndex === inputImages.length && isLast && imageDragIndex !== idx
    const commentCount = isMaskTarget ? 0 : getImageComments(prompt, idx).length

    const handleDragStart = (e: React.DragEvent) => {
      if (isMaskTarget) {
        showImageHintUntilRelease(img.id)
        e.preventDefault()
        return
      }
      hideImageHint()
      imageDragIndexRef.current = idx
      setImageDragIndex(idx)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', String(idx))
      const preview = document.createElement('div')
      preview.style.cssText = 'position:fixed;left:-1000px;top:-1000px;width:40px;height:40px;border-radius:8px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.25);'
      const previewImg = document.createElement('img')
      previewImg.src = displaySrc
      previewImg.style.cssText = 'width:40px;height:40px;object-fit:cover;display:block;'
      preview.appendChild(previewImg)
      document.body.appendChild(preview)
      imageDragPreviewRef.current = preview
      e.dataTransfer.setDragImage(preview, 26, 26)
    }

    const handleDragOver = (e: React.DragEvent) => {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const fromIdx = imageDragIndexRef.current
      if (fromIdx === null || fromIdx === idx) return
      const rect = getSafeBoundingClientRect(e.currentTarget)
      if (!rect) return
      setImageDragTarget(e.clientX < rect.left + rect.width / 2 ? idx : idx + 1, e.clientX)
    }

    const handleDrop = (e: React.DragEvent) => {
      e.preventDefault()
      const fromIdx = imageDragIndexRef.current ?? getDataTransferDragIndex(e)
      const toIdx = imageDragOverIndexRef.current
      if (fromIdx !== null && toIdx !== null) {
        moveInputImage(fromIdx, toIdx)
      }
      resetImageDrag()
    }

    const handleTouchStart = (e: React.TouchEvent) => {
      if (isMaskTarget) {
        const touch = e.touches[0]
        imageTouchDragRef.current = { index: idx, startX: touch.clientX, startY: touch.clientY, moved: false }
        return
      }
      const touch = e.touches[0]
      imageDragIndexRef.current = idx
      imageTouchDragRef.current = { index: idx, startX: touch.clientX, startY: touch.clientY, moved: false }
      setTouchDragPreview(null)
    }

    const handleTouchMove = (e: React.TouchEvent) => {
      const touch = e.touches[0]
      const touchDrag = imageTouchDragRef.current
      if (touchDrag.index === null) return

      if (isMaskTarget) {
        if (Math.abs(touch.clientX - touchDrag.startX) > 6 || Math.abs(touch.clientY - touchDrag.startY) > 6) {
          e.preventDefault()
          showImageHintUntilRelease(img.id)
        }
        return
      }

      touchDrag.moved = true
      clearImageHintTimer()
      setImageHintId(null)
      suppressImageClickRef.current = true
      e.preventDefault()
      setImageDragIndex(touchDrag.index)
      setTouchDragPreview({ src: displaySrc, x: touch.clientX, y: touch.clientY })
      const dropIndex = getTouchDropIndex(touch)
      setImageDragTarget(dropIndex, touch.clientX)
    }

    const handleTouchEnd = (e: React.TouchEvent) => {
      const touchDrag = imageTouchDragRef.current
      clearImageHintTimer()
      if (touchDrag.index !== null && imageDragOverIndexRef.current !== null) {
        e.preventDefault()
        moveInputImage(touchDrag.index, imageDragOverIndexRef.current)
        window.setTimeout(() => {
          suppressImageClickRef.current = false
        }, 0)
      }
      resetImageDrag()
      hideLockedImageHint()
    }

    const handleTouchCancel = () => {
      suppressImageClickRef.current = false
      hideLockedImageHint()
      resetImageDrag()
    }

    return (
      <div
        key={img.id}
        data-input-image-index={idx}
        className={`relative group inline-block h-[40px] w-[40px] shrink-0 self-start transition-opacity ${isImageDragging ? 'opacity-40' : ''}`}
        style={{ touchAction: isMaskTarget ? 'auto' : 'none' }}
        draggable={!isMobile}
        onMouseLeave={hideImageHint}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onDragEnd={resetImageDrag}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onContextMenu={(e) => {
          e.preventDefault()
          const el = textareaRef.current
          const cursor = el ? getContentEditableCursor(el) : prompt.length
          if (el) {
            el.focus()
            setContentEditableCursor(el, cursor)
            if (document.execCommand('insertHTML', false, getMentionTagHtml(getImageMentionLabel(idx)))) {
              syncPromptFromContentEditable()
              return
            }
          }
          const next = insertImageMentionAtVisibleRange(prompt, cursor, cursor, idx)
          isUserInputRef.current = false
          setPrompt(next.prompt)
          window.setTimeout(() => {
            if (textareaRef.current) {
              textareaRef.current.focus()
              setContentEditableCursor(textareaRef.current, next.cursor)
            }
          }, 0)
        }}
      >
        <ButtonTooltip
          visible={imageHintId === img.id && Boolean(imageHintText) && (!isMobile || isMaskTarget)}
          text={imageHintText}
        />
        {showDropBefore && (
          <div className="absolute -left-[5px] top-0 bottom-0 w-[2px] bg-blue-500 rounded-full z-40 shadow-sm pointer-events-none" />
        )}
        {showDropAfter && (
          <div className="absolute -right-[5px] top-0 bottom-0 w-[2px] bg-blue-500 rounded-full z-40 shadow-sm pointer-events-none" />
        )}
        <div
          className={`relative w-[40px] h-[40px] rounded-lg overflow-hidden shadow-sm cursor-grab active:cursor-grabbing select-none ${
            isMaskTarget || commentCount > 0 || img.markupImageId
              ? 'border-2 border-blue-500'
              : 'border border-gray-200 dark:border-white/[0.08]'
          }`}
          onClick={() => {
            if (suppressImageClickRef.current) return
            if (isMaskTarget) {
              setMaskEditorImageId(img.id)
              return
            }
            if (maskTargetImage && !maskConflictNoticeShownRef.current) {
              maskConflictNoticeShownRef.current = true
              showToast('只能有一张遮罩图', 'info')
            }
            setLightboxImageId(img.id, inputImages.map((i) => i.id), prompt)
          }}
        >
          {displaySrc && (
            <div className="h-full w-full overflow-hidden rounded-xl">
              <img
                src={displaySrc}
                className="w-full h-full object-cover hover:opacity-90 transition-opacity pointer-events-none"
                alt=""
              />
            </div>
          )}
          {isMaskTarget && (
            <span className="absolute left-1 top-1 rounded bg-blue-500/90 px-1.5 py-0.5 text-[8px] leading-none text-white font-bold tracking-wider backdrop-blur-sm z-10 pointer-events-none">
              MASK
            </span>
          )}
          {img.markupImageId && !isMaskTarget && <MarkupOverlay imageId={img.markupImageId} />}
          {commentCount > 0 && <CommentBadge count={commentCount} className={isMaskTarget ? 'left-1 top-[18px]' : 'left-1 top-1'} />}
          <span className="absolute bottom-1 left-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/55 text-[9px] font-semibold text-white backdrop-blur-sm z-10 pointer-events-none">
            {idx + 1}
          </span>
          {canEdit && (
            <button 
              className="absolute inset-0 w-full h-full bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer z-20 focus:outline-none border-none"
              onClick={(e) => {
                e.stopPropagation()
                handleEditReferenceImage(img, idx, isMaskTarget)
              }}
              title={isMaskTarget ? "编辑遮罩" : "编辑"}
            >
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
              </svg>
            </button>
          )}
        </div>
        {!isMaskTarget && (
          <span
            className="absolute right-0 top-0 flex h-5 w-5 translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-red-500 text-white opacity-0 shadow-md transition-opacity hover:bg-red-600 group-hover:opacity-100 z-30"
            onClick={(e) => {
              e.stopPropagation()
              removeInputImage(idx)
            }}
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </span>
        )}
      </div>
    )
  }

  const renderClearAllButton = () => (
    <button
      onClick={() =>
        setConfirmDialog({
          title: maskTargetImage ? '清空全部输入图' : '清空参考图',
          message: maskTargetImage
            ? `确定要清空遮罩主图、${referenceImages.length} 张参考图和当前遮罩吗？`
            : `确定要清空全部 ${inputImages.length} 张参考图吗？`,
          action: () => clearInputImages(),
        })
      }
      className="w-[40px] h-[40px] rounded-lg border border-dashed border-gray-300 dark:border-white/[0.08] flex flex-col items-center justify-center gap-0.5 text-gray-400 dark:text-gray-500 hover:text-red-500 hover:border-red-300 hover:bg-red-50/50 dark:hover:bg-red-950/30 transition-all cursor-pointer flex-shrink-0"
      title={maskTargetImage ? '清空遮罩主图、参考图和遮罩' : '清空全部参考图'}
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
      </svg>
      <span className="text-[8px] leading-none">{maskTargetImage ? '清空全部' : '清空'}</span>
    </button>
  )

  const renderImageThumbs = () => {
    return (
      <div ref={imagesRef}>
        <div className="grid grid-cols-[repeat(auto-fill,40px)] justify-between gap-x-2 gap-y-2 mb-2">
          {inputImages.map((img, idx) => renderImageThumb(img, idx))}
          {renderClearAllButton()}
        </div>
        {touchDragPreview?.src && createPortal(
          <div
            className="fixed z-[140] h-[40px] w-[40px] overflow-hidden rounded-lg shadow-xl pointer-events-none opacity-90"
            style={{ left: touchDragPreview.x, top: touchDragPreview.y, transform: 'translate(-50%, -50%)' }}
          >
            <img src={touchDragPreview.src} className="h-full w-full object-cover" alt="" />
          </div>,
          document.body,
        )}
      </div>
    )
  }

  const renderParams = (cols: string) => (
    <div className={`grid ${cols} min-w-0 gap-2 text-xs flex-1`}>
      <label
        className="relative flex flex-col gap-0.5"
        onMouseEnter={sizeHint.show}
        onMouseLeave={sizeHint.hide}
        onTouchStart={sizeHint.startTouch}
        onTouchEnd={sizeHint.clearTimer}
        onTouchCancel={sizeHint.hide}
        onClick={sizeHint.show}
      >
        <span className="text-gray-400 dark:text-gray-500 ml-1">尺寸</span>
        <button
          type="button"
          onClick={() => { dismissAllTooltips(); setShowSizePicker(true) }}
          className="px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] focus:outline-none text-xs text-left transition-all duration-200 shadow-sm font-mono"
          title="选择尺寸"
        >
          {displaySize}
        </button>
        <ButtonTooltip
          visible={(isFalTextToImage || activeProfile.codexCli) && sizeHint.visible}
          text={isFalTextToImage
            ? <>fal.ai 的文生图模式不支持 <code className="rounded bg-white/10 px-1 py-0.5 font-mono">auto</code> 参数</>
            : <>Codex CLI 自定义尺寸会自动限制在 1K 以内</>}
        />
      </label>
      {modelOptions.length > 1 && !sceneModelOverride && (
        <label className="flex flex-col gap-0.5">
          <span className="text-gray-400 dark:text-gray-500 ml-1">模型</span>
          <Select
            value={activeProfile.model}
            onChange={handleModelChange}
            options={modelOptions}
            className="px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] focus:outline-none text-xs text-left transition-all duration-200 shadow-sm font-mono"
          />
        </label>
      )}
      {settings.showBatchPrompt && (
        <label className="flex flex-col gap-0.5">
          <span className="text-gray-400 dark:text-gray-500 ml-1">批量</span>
          <Select
            value={!settings.batchPromptEnabled ? 'off' : settings.batchPromptMode}
            onChange={(val) => {
              if (val === 'off') {
                setSettings({ batchPromptEnabled: false })
              } else {
                setSettings({ batchPromptEnabled: true, batchPromptMode: val as 'queue' | 'concurrent' })
              }
            }}
            options={[
              { label: '关闭', value: 'off' },
              { label: `排队${batchEnabled && batchPromptCount > 0 ? ` · ${batchPromptCount} 条` : ''}`, value: 'queue' },
              { label: `并发${batchEnabled && batchPromptCount > 0 ? ` · ${batchPromptCount} 条` : ''}`, value: 'concurrent' },
            ]}
            className="px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-white dark:hover:bg-white/[0.06] focus:outline-none text-xs text-left transition-all duration-200 shadow-sm font-mono"
          />
        </label>
      )}
      <label
        className="relative flex flex-col gap-0.5"
        onMouseEnter={exactSizeHint.show}
        onMouseLeave={exactSizeHint.hide}
        onTouchStart={exactSizeHint.startTouch}
        onTouchEnd={exactSizeHint.clearTimer}
        onTouchCancel={exactSizeHint.hide}
        onClick={exactSizeHint.show}
      >
        <span className="text-gray-400 dark:text-gray-500 ml-1">精确尺寸</span>
        <Select
          value={exactSizeEnabled ? 'on' : 'off'}
          onChange={(val) => {
            if (!exactSizeDisabled) setParams({ exact_size: val === 'on' })
          }}
          options={[
            { label: '关', value: 'off' },
            { label: '开', value: 'on' },
          ]}
          disabled={exactSizeDisabled}
          className={exactSizeDisabled
            ? 'px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-gray-100/50 dark:bg-white/[0.05] opacity-50 cursor-not-allowed text-xs transition-all duration-200 shadow-sm'
            : selectClass}
        />
        <ButtonTooltip
          visible={exactSizeDisabled && exactSizeHint.visible}
          text="auto 尺寸下不执行本地尺寸兜底"
        />
      </label>
      {inputImages.length > 0 && (
        <label
          className="relative flex flex-col gap-0.5"
          onMouseEnter={inputRatioHint.show}
          onMouseLeave={inputRatioHint.hide}
          onTouchStart={inputRatioHint.startTouch}
          onTouchEnd={inputRatioHint.clearTimer}
          onTouchCancel={inputRatioHint.hide}
          onClick={inputRatioHint.show}
        >
          <span className="text-gray-400 dark:text-gray-500 ml-1">输入图比例</span>
          <Select
            value={params.input_ratio_policy ?? 'auto'}
            onChange={(val) => {
              setParams({ input_ratio_policy: val as TaskParams['input_ratio_policy'] })
            }}
            options={[
              { label: '自动（偏差大时裁切）', value: 'auto' },
              { label: '裁切到目标比例', value: 'crop' },
              { label: '智能扩边（补全边缘）', value: 'outpaint' },
              { label: '关闭（保持原图）', value: 'off' },
            ]}
            disabled={params.size === 'auto'}
            showValueTooltips={false}
            className={params.size === 'auto'
              ? 'px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-gray-100/50 dark:bg-white/[0.05] opacity-50 cursor-not-allowed text-xs transition-all duration-200 shadow-sm'
              : selectClass}
          />
          <ButtonTooltip
            visible={params.size === 'auto' && inputRatioHint.visible}
            text="编辑前先把输入图处理到目标比例（网关按输入图出图）；auto 尺寸下不生效"
          />
        </label>
      )}
      <label
        className="relative flex flex-col gap-0.5"
        onMouseEnter={qualityHint.show}
        onMouseLeave={qualityHint.hide}
        onTouchStart={qualityHint.startTouch}
        onTouchEnd={qualityHint.clearTimer}
        onTouchCancel={qualityHint.hide}
        onClick={qualityHint.show}
      >
        <span className="text-gray-400 dark:text-gray-500 ml-1">质量</span>
        <Select
          value={settings.codexCli ? 'auto' : isFalProvider && params.quality === 'auto' ? 'high' : params.quality}
          onChange={(val) => {
            if (!settings.codexCli) setParams({ quality: val as any })
          }}
          options={qualityOptions}
          disabled={settings.codexCli}
          className={settings.codexCli
            ? 'px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-gray-100/50 dark:bg-white/[0.05] opacity-50 cursor-not-allowed text-xs transition-all duration-200 shadow-sm'
            : selectClass}
        />
        <ButtonTooltip
          visible={(settings.codexCli || isFalProvider) && qualityHint.visible}
          text={isFalProvider ? <>fal.ai 不支持 <code className="rounded bg-white/10 px-1 py-0.5 font-mono">auto</code> 质量参数</> : 'Codex CLI 不支持质量参数'}
        />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="text-gray-400 dark:text-gray-500 ml-1">格式</span>
        <Select
          value={params.output_format}
          onChange={(val) => {
            setParams({
              output_format: val as any,
              gif: undefined,
              ...(val === 'png' || isVectorOrAnimatedFormat(val) ? { output_compression: null } : {}),
              ...(isVectorOrAnimatedFormat(val) ? { exact_size: false } : {}),
              ...(val === 'jpeg' ? { transparent_output: false } : {}),
            })
          }}
          options={[
            { label: 'PNG', value: 'png' },
            { label: 'JPEG', value: 'jpeg' },
            { label: 'WebP', value: 'webp' },
            ...(vectorAndAnimatedFormatsAvailable ? [{ label: 'GIF', value: 'gif' }] : []),
            ...(vectorAndAnimatedFormatsAvailable && !isFalProvider && inputImages.length === 0 ? [{ label: 'SVG（仅文生图）', value: 'svg' }] : []),
          ]}
          className={selectClass}
        />
      </label>
      {complexityAvailable && <label className="flex min-w-0 flex-col gap-0.5">
        <span className="ml-1 text-gray-400 dark:text-gray-500">复杂度</span>
        <Select value={params.complexity ?? 'auto'} onChange={(value) => setParams({ complexity: value as TaskParams['complexity'] })} options={IMAGE_COMPLEXITIES.map((value) => ({ label: value, value }))} className={selectClass} />
      </label>}
      {vectorAndAnimatedFormatsAvailable && params.output_format === 'gif' && <>
        <label className="flex min-w-0 flex-col gap-0.5"><span className="ml-1 text-gray-400 dark:text-gray-500">GIF 帧数</span><input aria-label="画廊 GIF 帧数" type="number" min={GIF_FRAME_COUNT_RANGE.min} max={GIF_FRAME_COUNT_RANGE.max} step={1} value={params.frame_count ?? ''} placeholder="9" onChange={(e) => setParams({ frame_count: Number.isNaN(e.target.valueAsNumber) ? params.frame_count : Math.min(GIF_FRAME_COUNT_RANGE.max, Math.max(GIF_FRAME_COUNT_RANGE.min, Math.round(e.target.valueAsNumber))) })} className={`${selectClass} w-full min-w-0`} /></label>
        <label className="flex min-w-0 flex-col gap-0.5"><span className="ml-1 text-gray-400 dark:text-gray-500">每帧时长 ms</span><input aria-label="画廊 GIF 每帧时长" type="number" min={GIF_FRAME_DURATION_RANGE.min} max={GIF_FRAME_DURATION_RANGE.max} step={10} value={params.frame_duration_ms ?? ''} placeholder="200" onChange={(e) => setParams({ frame_duration_ms: Number.isNaN(e.target.valueAsNumber) ? params.frame_duration_ms : Math.min(GIF_FRAME_DURATION_RANGE.max, Math.max(GIF_FRAME_DURATION_RANGE.min, Math.round(e.target.valueAsNumber / 10) * 10)) })} className={`${selectClass} w-full min-w-0`} /></label>
      </>}
      {showTransparentOutputControl ? (
        <label
          className="relative flex flex-col gap-0.5"
          onMouseEnter={transparentOutputHint.show}
          onMouseLeave={transparentOutputHint.hide}
          onTouchStart={transparentOutputHint.startTouch}
          onTouchEnd={transparentOutputHint.clearTimer}
          onTouchCancel={transparentOutputHint.hide}
          onClick={transparentOutputHint.show}
        >
          <span className="text-gray-400 dark:text-gray-500 ml-1">透明背景</span>
          <Select
            value={transparentOutputEnabled ? 'on' : 'off'}
            onChange={(val) => {
              if (!transparentOutputAvailable) return
              setParams({ transparent_output: val === 'on', output_compression: null })
            }}
            options={[
              { label: '关闭', value: 'off' },
              { label: '开启', value: 'on' },
            ]}
            className={selectClass}
            onOpenChange={handleTransparentOutputMenuOpenChange}
          />
          <ButtonTooltip
            visible={transparentOutputHint.visible}
            text="基于提示词与后处理，并非模型原生生成"
          />
        </label>
      ) : (
        <label
          className="relative flex flex-col gap-0.5"
          onMouseEnter={compressionHint.show}
          onMouseLeave={compressionHint.hide}
          onTouchStart={compressionHint.startTouch}
          onTouchEnd={compressionHint.clearTimer}
          onTouchCancel={compressionHint.hide}
          onClick={compressionHint.show}
        >
          <span className="text-gray-400 dark:text-gray-500 ml-1">压缩率</span>
          <input
            value={outputCompressionInput}
            onChange={(e) => setOutputCompressionInput(e.target.value)}
            onBlur={commitOutputCompression}
            disabled={compressionDisabled}
            type="number"
            min={0}
            max={100}
            placeholder="0-100"
            className={`px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] focus:outline-none text-xs transition-all duration-200 shadow-sm ${
              compressionDisabled
                ? 'bg-gray-100/50 dark:bg-white/[0.05] opacity-50 cursor-not-allowed'
                : 'bg-white/50 dark:bg-white/[0.03]'
              }`}
          />
          <ButtonTooltip
            visible={compressionHint.visible}
            text={isFalProvider ? 'fal.ai 不支持压缩率参数' : '仅 JPEG 和 WebP 支持压缩率'}
          />
        </label>
      )}
      <label
        className="relative flex flex-col gap-0.5"
        onMouseEnter={moderationHint.show}
        onMouseLeave={moderationHint.hide}
        onTouchStart={moderationHint.startTouch}
        onTouchEnd={moderationHint.clearTimer}
        onTouchCancel={moderationHint.hide}
        onClick={moderationHint.show}
      >
        <span className="text-gray-400 dark:text-gray-500 ml-1">审核</span>
        <Select
          value={moderationDisabled ? 'auto' : params.moderation}
          onChange={(val) => {
            if (!moderationDisabled) setParams({ moderation: val as any })
          }}
          options={[
            { label: 'auto', value: 'auto' },
            { label: 'low', value: 'low' },
          ]}
          disabled={moderationDisabled}
          className={moderationDisabled
            ? 'px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] bg-gray-100/50 dark:bg-white/[0.05] opacity-50 cursor-not-allowed text-xs transition-all duration-200 shadow-sm'
            : selectClass}
        />
        <ButtonTooltip
          visible={moderationDisabled && moderationHint.visible}
          text="fal.ai 不支持审核参数"
        />
      </label>
      <label
        className="relative flex flex-col gap-0.5"
        onMouseLeave={hideNLimitHint}
        onTouchEnd={clearNHintTouchTimer}
        onTouchCancel={() => {
          clearNHintTouchTimer()
          hideNLimitHint()
        }}
      >
        <span className="text-gray-400 dark:text-gray-500 ml-1">数量</span>
        <input
          value={nInput}
          onChange={(e) => handleNInputChange(e.target.value)}
          onFocus={() => setNInputFocused(true)}
          onBlur={() => {
            setNInputFocused(false)
            commitN()
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              handleNLimitIncreaseAttempt(() => e.preventDefault())
            }
          }}
          onWheel={(e) => {
            if (e.deltaY < 0) {
              handleNLimitIncreaseAttempt(() => e.preventDefault())
            }
          }}
          type="number"
          min={1}
          max={outputImageLimit}
          className={`px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-white/[0.08] focus:outline-none text-xs transition-all duration-200 shadow-sm bg-white/50 dark:bg-white/[0.03]`}
        />
        <ButtonTooltip visible={nLimitHint.visible} text={nLimitHintText} />
        <ButtonTooltip visible={streamConcurrentByN && !nLimitHint.visible} text="数量大于 1 时会将多图生成拆分为并发单图" />
      </label>
    </div>
  )

  const renderGenerationStrategy = () => (
    <div className="mb-3 rounded-lg border border-gray-200/70 bg-white/65 px-3 py-3 text-[11px] text-gray-500 shadow-sm dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-gray-400">
      <div className="grid gap-3 lg:grid-cols-[minmax(150px,210px)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2 text-gray-600 dark:text-gray-300">
            <span className="h-2 w-2 shrink-0 rounded-full bg-blue-400" />
            <span className="truncate font-semibold">当前生成策略</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {generationStrategyItems.map((item) => (
              <span
                key={item}
                className="rounded-md bg-gray-100 px-2 py-1 text-gray-600 dark:bg-white/[0.06] dark:text-gray-300"
              >
                {item}
              </span>
            ))}
          </div>
        </div>

        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-gray-600 dark:text-gray-300">
            <ImageUp className="h-3.5 w-3.5 text-blue-500" aria-hidden="true" />
            <span className="font-semibold">保持比例 4K</span>
            <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
              默认路径
            </span>
            <span className="text-[10px] text-gray-400 dark:text-gray-500">
              4K 只延续第一次比例
            </span>
          </div>

          <div className="grid gap-2 xl:grid-cols-[minmax(250px,0.85fr)_minmax(0,1fr)]">
            <button
              type="button"
              onClick={applyAsset4KOriginalRatioPreset}
              disabled={!asset4KOriginalSize}
              className={`group flex min-h-[66px] items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition ${
                activeAsset4KOriginalRatio
                  ? 'border-blue-300 bg-blue-50 text-blue-700 shadow-sm dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-200'
                  : asset4KOriginalSize
                  ? 'border-gray-200 bg-white/90 text-gray-700 hover:border-blue-200 hover:bg-blue-50/60 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-gray-200 dark:hover:border-blue-500/30 dark:hover:bg-blue-500/10'
                  : 'cursor-not-allowed border-gray-200 bg-gray-50/70 text-gray-400 dark:border-white/[0.06] dark:bg-white/[0.02] dark:text-gray-500'
              }`}
              title={asset4KOriginalSize
                ? `保持 ${asset4KOriginalRatioLabel}，输出 ${asset4KOriginalSize}`
                : '先选择尺寸或上传源图后可用'}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-blue-500/10 text-blue-500">
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold">保持比例生成 4K</span>
                  <span className="block truncate text-[10px] text-gray-500 dark:text-gray-400">
                    {asset4KKeepRatioHint}
                  </span>
                </span>
              </span>
              <span className="rounded-md bg-white/70 px-1.5 py-0.5 text-[10px] font-semibold text-gray-500 dark:bg-white/[0.06] dark:text-gray-300">
                high PNG
              </span>
            </button>

            <div className="grid min-h-[66px] grid-cols-2 gap-2 rounded-lg border border-gray-200 bg-white/70 px-3 py-2 dark:border-white/[0.08] dark:bg-white/[0.03]">
              <div className="min-w-0">
                <div className="text-[10px] text-gray-400 dark:text-gray-500">{asset4KSourceKindLabel}</div>
                <div className="mt-1 truncate text-xs font-semibold text-gray-700 dark:text-gray-200">
                  {asset4KSourceSize ? `${asset4KSourceSizeLabel} · ${asset4KOriginalRatioLabel}` : '未确定'}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[10px] text-gray-400 dark:text-gray-500">4K 输出</div>
                <div className="mt-1 truncate text-xs font-semibold text-gray-700 dark:text-gray-200">
                  {asset4KOriginalSize ?? '待计算'}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-2 rounded-lg border border-dashed border-gray-200 bg-gray-50/55 px-2.5 py-2 dark:border-white/[0.08] dark:bg-white/[0.02]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowAsset4KRatioOptions((value) => !value)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                  showAsset4KRatioOptions
                    ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
                    : 'border-gray-200 bg-white text-gray-500 hover:border-gray-300 hover:text-gray-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-gray-400 dark:hover:text-gray-200'
                }`}
                aria-expanded={showAsset4KRatioOptions}
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                改比例
              </button>
              <span className="text-[10px] text-gray-400 dark:text-gray-500">
                会改变源图画布比例，不属于保持比例 4K
              </span>
            </div>

            {showAsset4KRatioOptions && (
              <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {ASSET_4K_RATIO_PRESETS.map((item) => {
                  const size = getAsset4KRatioSize(item.value)
                  const [ratioW, ratioH] = item.value.split(':').map(Number)
                  const isHorizontal = ratioW > ratioH
                  const isSquare = ratioW === ratioH
                  const active = !activeAsset4KOriginalRatio && activeAsset4KRatio === item.value
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => applyAsset4KRatioPreset(item.value)}
                      className={`flex min-h-[46px] flex-col justify-center rounded-lg border px-2 py-1.5 text-left transition ${
                        active
                          ? 'border-amber-300 bg-amber-50 text-amber-700 shadow-sm dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200'
                          : 'border-gray-200 bg-white/80 text-gray-600 hover:border-gray-300 hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-gray-300 dark:hover:border-white/[0.14] dark:hover:bg-white/[0.07]'
                      }`}
                      title={`改为 ${item.label}，输出 ${size ?? '4K'}、high、PNG、精确尺寸`}
                    >
                      <span className="flex items-center gap-1.5">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          <span
                            className="rounded-[2px] border border-current opacity-70"
                            style={{
                              width: isHorizontal || isSquare ? '100%' : `${(ratioW / ratioH) * 100}%`,
                              height: !isHorizontal || isSquare ? '100%' : `${(ratioH / ratioW) * 100}%`,
                            }}
                          />
                        </span>
                        <span className="text-xs font-semibold">{item.label}</span>
                      </span>
                      <span className="mt-0.5 truncate pl-[22px] text-[9px] leading-tight text-gray-400 dark:text-gray-500">
                        {size}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  const showFavoriteCollectionBatchBar = inCollectionOverview && selectedFavoriteCollectionIds.length > 0
  const showTaskBatchBar = !showFavoriteCollectionBatchBar && selectedTaskIds.length > 0

  return (
    <>
      {/* 全屏拖拽遮罩 */}
      {isDragging && (
        <div className="fixed inset-0 z-[100] bg-white/60 dark:bg-gray-900/60 backdrop-blur-md flex flex-col items-center justify-center pointer-events-none">
          <div className="flex flex-col items-center gap-4 p-8 rounded-3xl">
            <div className={`w-20 h-20 rounded-full border-2 border-dashed flex items-center justify-center ${
              atImageLimit ? 'bg-red-50 dark:bg-red-500/10 border-red-300' : 'bg-blue-50 dark:bg-blue-500/10 border-blue-400'
            }`}>
              {atImageLimit ? (
                <svg className="w-10 h-10 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                </svg>
              ) : (
                <svg className="w-10 h-10 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              )}
            </div>
            <div className="text-center">
              {atImageLimit ? (
                <>
                  <p className="text-lg font-semibold text-red-500">已达上限 {API_MAX_IMAGES} 张</p>
                  <p className="text-sm text-gray-400 mt-1">请先移除部分参考图后再添加</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-semibold text-gray-700 dark:text-gray-200">释放以上传图片</p>
                  <p className="text-sm text-gray-400 mt-1">支持 JPG、PNG、WebP 等格式</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showAddImageUrls && <AddImageUrlsModal inputImageLimit={getInputImageLimit(activeProfile)} onClose={() => setShowAddImageUrls(false)} />}

      {showSizePicker && (
        <Suspense fallback={null}>
          <SizePickerModal
            currentSize={isFalTextToImage && params.size === 'auto' ? DEFAULT_FAL_IMAGE_SIZE : params.size}
            onSelect={(size) => setParams({ size })}
            onClose={() => setShowSizePicker(false)}
            autoDisabledReason={isFalTextToImage ? 'fal.ai 的文生图模式不支持自动尺寸' : undefined}
            codexCli={activeProfile.codexCli && !params.exact_size}
          />
        </Suspense>
      )}

      <div data-input-bar className="fixed bottom-3 left-1/2 z-30 w-full max-w-5xl -translate-x-1/2 px-3 transition-all duration-300 sm:bottom-5 sm:px-4">
        {batchProgress && (
          <div className="mx-auto mb-2 flex max-w-md items-center gap-3 rounded-full border border-gray-200/50 bg-white/90 px-4 py-1.5 shadow-[0_8px_30px_rgb(0,0,0,0.12)] backdrop-blur dark:border-white/10 dark:bg-gray-800/90">
            <span className="shrink-0 text-xs text-gray-600 dark:text-gray-300">
              批量 {batchProgress.finished}/{batchProgress.total}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-200 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-300"
                style={{ width: `${batchProgress.total ? Math.round((batchProgress.finished / batchProgress.total) * 100) : 0}%` }}
              />
            </div>
            <button
              type="button"
              onClick={() => void stopBatchPrompts()}
              className="shrink-0 text-xs text-red-500 hover:text-red-600 dark:text-red-400"
            >
              停止
            </button>
          </div>
        )}
        {showFavoriteCollectionBatchBar && (
          <div className="flex justify-center mb-3">
            <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:shadow-lg rounded-full flex items-center p-1 border border-gray-200/50 dark:border-white/10 pointer-events-auto">
              <BatchActionButton
                onClick={clearFavoriteCollectionSelection}
                className="p-2 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors"
                tooltip="取消选择"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </BatchActionButton>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <BatchActionButton
                onClick={handleSelectAllVisibleFavoriteCollections}
                className="p-2 text-blue-500 dark:text-blue-400 hover:text-blue-600 dark:hover:text-blue-300 transition-colors"
                tooltip="全选收藏夹"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
              </BatchActionButton>
              <BatchActionButton
                onClick={handleInvertVisibleFavoriteCollections}
                className="p-2 text-purple-500 dark:text-purple-400 hover:text-purple-600 dark:hover:text-purple-300 transition-colors"
                tooltip="反选收藏夹"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                  <path strokeDasharray="4 4" d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z" />
                  <path d="M8 12h8M13 9l3 3-3 3" />
                </svg>
              </BatchActionButton>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <BatchActionButton
                onClick={handleDownloadSelectedFavoriteCollections}
                className="p-2 text-green-500 dark:text-green-400 hover:text-green-600 dark:hover:text-green-300 transition-colors"
                tooltip="下载选中"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
              </BatchActionButton>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <BatchActionButton
                onClick={handleDeleteSelectedFavoriteCollections}
                className="p-2 text-red-500 dark:text-red-400 hover:text-red-600 dark:hover:text-red-300 transition-colors"
                tooltip="删除选中"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </BatchActionButton>
            </div>
          </div>
        )}
        {showTaskBatchBar && (
          <div className="flex justify-center mb-3">
            <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur shadow-[0_8px_30px_rgb(0,0,0,0.12)] dark:shadow-lg rounded-full flex items-center p-1 border border-gray-200/50 dark:border-white/10 pointer-events-auto">
              <BatchActionButton
                onClick={clearSelection}
                className="p-2 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors"
                tooltip="取消选择"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </BatchActionButton>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <BatchActionButton
                onClick={handleSelectAllVisibleTasks}
                className="p-2 text-blue-500 dark:text-blue-400 hover:text-blue-600 dark:hover:text-blue-300 transition-colors"
                tooltip="全选任务"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
              </BatchActionButton>
              <BatchActionButton
                onClick={handleInvertVisibleTasks}
                className="p-2 text-purple-500 dark:text-purple-400 hover:text-purple-600 dark:hover:text-purple-300 transition-colors"
                tooltip="反选任务"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                  <path strokeDasharray="4 4" d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z" />
                  <path d="M8 12h8M13 9l3 3-3 3" />
                </svg>
              </BatchActionButton>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <BatchActionButton
                onClick={handleToggleFavorite}
                className="p-2 text-yellow-500 dark:text-yellow-400 hover:text-yellow-600 dark:hover:text-yellow-300 transition-colors"
                tooltip="编辑收藏夹"
              >
                {allSelectedTasksFavorite ? (
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                )}
              </BatchActionButton>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <BatchActionButton
                onClick={handleDownloadSelected}
                className="p-2 text-green-500 dark:text-green-400 hover:text-green-600 dark:hover:text-green-300 transition-colors"
                tooltip="下载选中"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
              </BatchActionButton>
              <div className="w-px h-5 bg-gray-200 dark:bg-white/20 mx-1"></div>
              <BatchActionButton
                onClick={handleDeleteSelected}
                className="p-2 text-red-500 dark:text-red-400 hover:text-red-600 dark:hover:text-red-300 transition-colors"
                tooltip="删除选中"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </BatchActionButton>
            </div>
          </div>
        )}
        <div ref={cardRef} className="rounded-2xl border border-stone-200/80 bg-white/82 p-3 shadow-[0_18px_60px_rgba(40,30,20,0.16)] ring-1 ring-white/80 backdrop-blur-2xl dark:border-white/[0.08] dark:bg-[#16120f]/88 dark:shadow-[0_18px_70px_rgba(0,0,0,0.45)] dark:ring-white/[0.04] sm:p-4">
          {/* 移动端拖动条 */}
          <div
            ref={handleRef}
            className="sm:hidden flex justify-center pt-0.5 pb-2 -mt-1 cursor-pointer touch-none"
            onClick={() => {
              if (Date.now() < suppressHandleClickUntilRef.current) {
                suppressHandleClickUntilRef.current = 0
                return
              }
              setMobileCollapsed((v) => !v)
            }}
          >
            <div className={`w-10 h-1 rounded-full bg-gray-300 dark:bg-white/[0.06] transition-transform duration-200 ${mobileCollapsed ? 'scale-x-75' : ''}`} />
          </div>

          {/* 输入图片行（移动端可折叠） */}
          {inputImages.length > 0 && (
            isMobile ? (
              <>
                <div className={`collapse-section${mobileCollapsed ? ' collapsed' : ''}`}>
                  <div className="collapse-inner">
                    {renderImageThumbs()}
                  </div>
                </div>
                {mobileCollapsed && (
                  <div className="text-xs text-gray-400 dark:text-gray-500 mb-2 ml-1">
                    {maskDraft ? `1 张遮罩主图 · ${referenceImages.length} 张参考图` : `${inputImages.length} 张参考图`}
                  </div>
                )}
              </>
            ) : (
              renderImageThumbs()
            )
          )}

          {/* 输入框 */}
          <div className="relative grid">
            {showAtImageMenu && (
              <div style={{ left: `${menuLeft}px` }} className="absolute bottom-full z-50 mb-2 w-64 overflow-hidden rounded-2xl border border-gray-200/70 bg-white/95 p-1.5 shadow-xl ring-1 ring-black/5 backdrop-blur-xl dark:border-white/[0.08] dark:bg-gray-900/95 dark:ring-white/10">
                <div className="px-2 pb-1 pt-0.5 text-[11px] text-gray-400 dark:text-gray-500">选择图片引用</div>
                <div className="max-h-56 overflow-y-auto custom-scrollbar">
                  {atImageOptions.map((option, optionIndex) => (
                    <button
                      key={option.key}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        selectAtImageOption(option)
                      }}
                      onMouseEnter={() => setAtImageMenuIndex(optionIndex)}
                      className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs transition-colors ${
                        optionIndex === atImageMenuIndex
                          ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300'
                          : 'text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/[0.06]'
                        }`}
                    >
                      <AtImageOptionThumb option={option} />
                      <span className="min-w-0 flex-1 truncate font-medium">{option.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div
              ref={textareaRef}
              contentEditable
              suppressContentEditableWarning
              onInput={(e) => {
                isUserInputRef.current = true
                const el = e.currentTarget
                const range = getContentEditableSelection(el)
                setCursorPos(range.start)
                syncMentionTagSelection(el)
                const text = getContentEditablePlainText(el)
                setPrompt(text)
                setAtImageMenuIndex(0)
                setAtImageMenuDismissed(false)
              }}
              onSelect={(e) => {
                const el = e.currentTarget
                const range = getContentEditableSelection(el)
                setCursorPos(range.start)
                syncMentionTagSelection(el)
                setAtImageMenuIndex(0)
                setAtImageMenuDismissed(false)
              }}
              onKeyDown={handleKeyDown}
              onCompositionStart={() => {
                isComposingRef.current = true
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false
              }}
              onPaste={handlePromptPaste}
              onCopy={handlePromptCopy}
              onClick={(e) => {
                const el = textareaRef.current
                if (!el) return
                const target = e.target as HTMLElement
                if (target.classList.contains('mention-tag')) {
                  const sel = window.getSelection()
                  if (sel) {
                    const range = document.createRange()
                    range.selectNode(target)
                    sel.removeAllRanges()
                    sel.addRange(range)
                    syncMentionTagSelection(el)
                  }
                  return
                }

                syncMentionTagSelection(el)
              }}
              aria-label={promptPlaceholder}
              className="col-start-1 row-start-1 min-h-[42px] w-full overflow-hidden ios-rounded-scroll-fix whitespace-pre-wrap break-words rounded-2xl border border-gray-200/60 bg-white/50 pl-4 pr-10 py-3 text-sm leading-relaxed shadow-sm outline-none transition-[border-color,box-shadow] duration-200 focus:ring-1 focus:ring-blue-300/40 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-gray-100 dark:focus:ring-blue-500/30"
            />
            {prompt.length === 0 && (
              <div className={`prompt-placeholder col-start-1 row-start-1 pointer-events-none pl-4 pr-10 py-3 text-sm leading-relaxed text-gray-400 dark:text-gray-500${
                isMobile && mobileCollapsed ? ' truncate' : ''
              }`}>
                {promptPlaceholder}
              </div>
            )}
            {prompt.length > 0 && (
              <button
                type="button"
                onClick={handleClearPrompt}
                className={`absolute right-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.08] rounded-full p-1 transition-all duration-200 focus:outline-none z-10 flex items-center justify-center ${
                  isSingleLine ? 'top-1/2 -translate-y-1/2' : 'top-3'
                }`}
                title="清空文本"
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 可折叠展开区：4K 策略卡 + 桌面 7 列参数行 */}
          <div className={`mt-3 collapse-section${paramsExpanded ? '' : ' collapsed'}`}>
            <div className="collapse-inner">
              {renderGenerationStrategy()}
              {/* 桌面端参数行 */}
              <div className="hidden sm:block">
                {renderParams('grid-cols-7')}
              </div>
            </div>
          </div>

          {/* 常驻操作行：参数切换钮 + （原桌面布局的）上传与生成按钮 */}
          <div className="mt-3 hidden sm:flex items-center justify-between gap-2">
            {/* 尺寸快接胶囊（高频） + 提示词历史 */}
            <div className="relative flex items-center gap-2" ref={promptHistoryAnchorRef}>
              <button
                type="button"
                onClick={() => { dismissAllTooltips(); setShowSizePicker(true) }}
                className="rounded-xl border border-gray-200/60 bg-white/50 px-3 py-2 font-mono text-xs text-left shadow-sm transition-all duration-200 hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
                title="选择尺寸"
                aria-label="选择尺寸"
              >
                {params.size}
              </button>
              <button
                type="button"
                onClick={() => { dismissAllTooltips(); setShowPromptHistory((prev) => !prev) }}
                className="flex items-center gap-1.5 rounded-xl border border-gray-200/60 bg-white/50 px-3 py-2 text-xs font-medium text-gray-500 shadow-sm transition-all duration-200 hover:bg-white hover:text-gray-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-gray-400 dark:hover:bg-white/[0.06] dark:hover:text-gray-200"
                title="提示词历史：回填最近提交的提示词与参数"
                aria-label="提示词历史"
                aria-expanded={showPromptHistory}
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                历史
              </button>
              {showPromptHistory && (
                <Suspense fallback={null}>
                  <PromptHistoryPopoverLazy
                    anchorRef={promptHistoryAnchorRef}
                    onClose={() => setShowPromptHistory(false)}
                    onPick={(entry) => {
                      setPrompt(entry.prompt)
                      setParams({
                        size: entry.size,
                        quality: entry.quality,
                        output_format: entry.output_format,
                        n: entry.n,
                      })
                      setShowPromptHistory(false)
                    }}
                  />
                </Suspense>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleParamsExpanded}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-all duration-200 shadow-sm ${
                  paramsExpanded
                    ? 'border-blue-300 bg-blue-50 text-blue-600 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300'
                    : 'border-gray-200/60 bg-white/50 text-gray-500 hover:bg-white hover:text-gray-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-gray-400 dark:hover:bg-white/[0.06] dark:hover:text-gray-200'
                }`}
                aria-expanded={paramsExpanded}
                aria-label={paramsExpanded ? '收起参数' : '展开参数'}
                title={paramsExpanded ? '收起参数' : '展开参数'}
              >
                <SlidersHorizontal className={`h-4 w-4 transition-transform duration-200 ${paramsExpanded ? 'rotate-90' : ''}`} />
                <span>参数</span>
              </button>

              <div className="flex gap-2 flex-shrink-0">
              <div
                data-add-image-menu
                className="relative"
                onMouseEnter={() => setAttachHover(true)}
                onMouseLeave={() => setAttachHover(false)}
              >
                <ButtonTooltip visible={attachHover && !showUploadMenu} text={uploadImageTooltipText} />
                <button
                  onClick={() => {
                    if (atImageLimit) return
                    setAttachHover(false)
                    setShowUploadMenu(!showUploadMenu)
                  }}
                  className={`p-2.5 rounded-xl transition-all shadow-sm ${
                    atImageLimit
                      ? 'bg-gray-200 dark:bg-white/[0.04] text-gray-300 dark:text-gray-500 cursor-not-allowed'
                      : 'bg-gray-200 dark:bg-white/[0.06] hover:bg-gray-300 dark:hover:bg-white/[0.1] text-gray-500 dark:text-gray-300 hover:shadow'
                  }`}
                  aria-label={uploadImageTooltipText}
                  aria-expanded={showUploadMenu}
                >
                  <svg className={`w-5 h-5 transition-transform duration-200 ${showUploadMenu ? 'rotate-45' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                </button>
                {showUploadMenu && (
                  <div className="absolute bottom-full right-0 mb-2 w-36 bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-100 dark:border-gray-700 overflow-hidden z-50">
                    {isMobile && (
                      <button
                        type="button"
                        className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2 transition-colors"
                        onClick={() => {
                          setShowUploadMenu(false)
                          cameraInputRef.current?.click()
                        }}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                        拍照
                      </button>
                    )}
                    <button
                      type="button"
                      className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2 transition-colors"
                      onClick={() => {
                        setShowUploadMenu(false)
                        fileInputRef.current?.click()
                      }}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                      </svg>
                      上传图片
                    </button>
                    <button
                      type="button"
                      className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2 transition-colors"
                      onClick={() => {
                        setShowUploadMenu(false)
                        setShowAddImageUrls(true)
                      }}
                    >
                      <LinkIcon className="w-4 h-4" />
                      添加链接
                    </button>
                    <button
                      type="button"
                      className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2 transition-colors"
                      onClick={() => {
                        setShowUploadMenu(false)
                        setSketchBoard({ baseImageSrc: null })
                      }}
                    >
                      <SketchIcon className="w-4 h-4" />
                      画板
                    </button>
                  </div>
                )}
              </div>
              <div
                className="relative"
                onMouseEnter={() => setReverseUploadHover(true)}
                onMouseLeave={() => setReverseUploadHover(false)}
              >
                <ButtonTooltip visible={reverseUploadHover} text="反推提示词（可粘贴图片）" />
                <button
                  onClick={() => setPromptReverseSource({ imageId: null })}
                  className="p-2.5 rounded-xl transition-all shadow-sm bg-gray-200 dark:bg-white/[0.06] hover:bg-gray-300 dark:hover:bg-white/[0.1] text-gray-500 dark:text-gray-300 hover:shadow"
                  aria-label="反推提示词"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <circle cx="11" cy="11" r="7" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 8v6M8 11h6" />
                  </svg>
                </button>
              </div>
              <div
                className="relative"
                onMouseEnter={() => setSubmitHover(true)}
                onMouseLeave={() => setSubmitHover(false)}
              >
                <ButtonTooltip visible={!hasSubmitApiConfig && submitHover} text={submitTooltipText} />
                <button
                  onClick={() => hasSubmitApiConfig ? submitCurrentMode() : setShowSettings(true)}
                  disabled={hasSubmitApiConfig ? (!canSubmit || batchRunning) : false}
                  className={`p-2.5 rounded-xl transition-all shadow-sm hover:shadow ${
                    !hasSubmitApiConfig
                      ? 'bg-gray-300 dark:bg-white/[0.06] text-white cursor-pointer'
                      : 'bg-blue-500 text-white hover:bg-blue-600 disabled:bg-gray-300 dark:disabled:bg-white/[0.04] disabled:opacity-50 disabled:cursor-not-allowed'
                  }`}
                  aria-label={submitButtonAriaLabel}
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                  </svg>
                </button>
              </div>
            </div>
            </div>
          </div>

          {/* 移动端布局 */}
            <div className="sm:hidden flex flex-col gap-2">
              <div className={`collapse-section${mobileCollapsed ? ' collapsed' : ''}`}>
                <div className="collapse-inner">
                  {renderParams('grid-cols-2')}
                  <div className="h-2" />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div
                  className="relative"
                  onMouseEnter={() => setAttachHover(true)}
                  onMouseLeave={() => setAttachHover(false)}
                >
                  <button
                    onClick={() => {
                      if (!atImageLimit) {
                        setShowMobileUploadMenu(!showMobileUploadMenu)
                      }
                    }}
                    className={`p-2.5 rounded-xl transition-all shadow-sm flex-shrink-0 ${
                      atImageLimit
                        ? 'bg-gray-200 dark:bg-white/[0.04] text-gray-300 dark:text-gray-500 cursor-not-allowed'
                        : 'bg-gray-200 dark:bg-white/[0.06] hover:bg-gray-300 dark:hover:bg-white/[0.1] text-gray-500 dark:text-gray-300'
                    }`}
                    aria-label={uploadImageTooltipText}
                  >
                    <svg
                      className={`w-5 h-5 transition-transform duration-200 ${showMobileUploadMenu ? 'rotate-90' : ''}`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                  </button>

                  {/* Mobile Upload Menu */}
                  {showMobileUploadMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setShowMobileUploadMenu(false)}
                      />
                      <div className="absolute bottom-full left-0 mb-2 w-32 bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-100 dark:border-gray-700 overflow-hidden z-50 animate-in fade-in slide-in-from-bottom-2 duration-200">
                        <button
                          className="w-full px-4 py-3 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2 transition-colors"
                          onClick={() => {
                            setShowMobileUploadMenu(false)
                            cameraInputRef.current?.click()
                          }}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                          </svg>
                          拍照
                        </button>
                        <button
                          className="w-full px-4 py-3 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2 transition-colors"
                          onClick={() => {
                            setShowMobileUploadMenu(false)
                            fileInputRef.current?.click()
                          }}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                          </svg>
                          上传图片
                        </button>
                      </div>
                    </>
                  )}
                </div>
                <div
                  className="relative flex-1"
                  onMouseEnter={() => setSubmitHover(true)}
                  onMouseLeave={() => setSubmitHover(false)}
                >
                  <ButtonTooltip visible={!hasSubmitApiConfig && submitHover} text={submitTooltipText} />
                  <button
                    onClick={() => hasSubmitApiConfig ? submitCurrentMode() : setShowSettings(true)}
                    disabled={hasSubmitApiConfig ? (!canSubmit || batchRunning) : false}
                    aria-label={submitButtonAriaLabel}
                    className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium transition-all shadow-sm ${
                      !hasSubmitApiConfig
                        ? 'bg-gray-300 dark:bg-white/[0.06] text-white cursor-pointer'
                        : 'bg-blue-500 text-white hover:bg-blue-600 disabled:bg-gray-300 dark:disabled:bg-white/[0.04] disabled:opacity-50 disabled:cursor-not-allowed'
                    }`}
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                    </svg>
                    {maskDraft ? '遮罩编辑' : batchEnabled ? `批量生成 ${batchPromptCount} 条` : '生成图像'}
                  </button>
                </div>
              </div>
            </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFileUpload}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleFileUpload}
          />
          <input
            ref={replaceFileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleReplaceFileUpload}
          />
        </div>
      </div>
    </>
  )
}
