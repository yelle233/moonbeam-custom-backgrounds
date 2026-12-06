'use strict'

const surfaces = { shelf: '书架', reader: '阅读页' }
const selectors = { shelf: '.bookshelf', reader: '.reader-stage' }
const modes = {
  cover: { label: '填满', size: 'cover', repeat: 'no-repeat' },
  contain: { label: '完整显示', size: 'contain', repeat: 'no-repeat' },
  stretch: { label: '拉伸铺满', size: '100% 100%', repeat: 'no-repeat' },
  actual: { label: '原图大小', size: 'auto', repeat: 'no-repeat' },
  tile: { label: '平铺', size: 'auto', repeat: 'repeat' }
}
const minZoom = 25
const maxZoom = 300
const maxImageSide = 3200
const maxStoredLength = 4 * 1024 * 1024
const rasterMime = /^image\/(?:png|jpeg|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon|apng)$/i
const rasterData = /^data:image\/(?:png|jpeg|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon|apng);base64,[a-z0-9+/]+={0,2}$/i

function defaults(surface) {
  return { image: '', name: '', opacity: surface === 'reader' ? 25 : 40, zoom: 100, x: 50, y: 50, mode: 'cover' }
}

function percent(value, fallback, min = 0, max = 100) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback
}

function normalizeSurface(value, surface) {
  const fallback = defaults(surface)
  const config = value && typeof value === 'object' ? value : fallback
  return {
    image: typeof config.image === 'string' && config.image.length <= maxStoredLength && rasterData.test(config.image)
      ? config.image
      : '',
    name: typeof config.name === 'string' ? config.name.slice(0, 200) : '',
    opacity: config.enabled === false ? 0 : percent(config.opacity, fallback.opacity),
    zoom: percent(config.zoom, fallback.zoom, minZoom, maxZoom),
    x: percent(config.x, fallback.x),
    y: percent(config.y, fallback.y),
    mode: Object.hasOwn(modes, config.mode) ? config.mode : fallback.mode
  }
}

function imageElement(source) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('无法打开这张图片，请选择 MoonBeam 能识别的图片文件。'))
    image.src = source
  })
}

function fileData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('无法读取图片文件，请重新选择。'))
    reader.readAsDataURL(file)
  })
}

async function importImage(file) {
  if (file.size > 64 * 1024 * 1024) throw new Error('图片文件超过 64 MB，请缩小后再导入。')
  const fileUrl = URL.createObjectURL(file)
  try {
    const image = await imageElement(fileUrl)
    const width = image.naturalWidth
    const height = image.naturalHeight
    if (!width || !height) throw new Error('这张图片没有有效的尺寸。')
    if (file.size <= 3_000_000 && Math.max(width, height) <= maxImageSide && rasterMime.test(file.type)) {
      const original = await fileData(file)
      if (rasterData.test(original)) return original
    }

    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法处理这张图片。')

    let scale = Math.min(1, maxImageSide / Math.max(width, height))
    for (let attempt = 0; attempt < 6; attempt += 1) {
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/webp', 0.87)
      if (data.length <= maxStoredLength && rasterData.test(data)) return data
      scale *= 0.75
    }
    throw new Error('无法保存这张图片，请尝试较小的图像。')
  } finally {
    URL.revokeObjectURL(fileUrl)
  }
}

// Keep large image data out of CSS values that Chromium can reject.
function createImageUrl(data) {
  let decoded
  try {
    decoded = atob(data.slice(data.indexOf(',') + 1))
  } catch {
    return ''
  }
  const bytes = new Uint8Array(decoded.length)
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index)
  }
  const type = data.slice(5, data.indexOf(';'))
  return URL.createObjectURL(new Blob([bytes], { type }))
}

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function button(text, className = 'mbbg-button') {
  const node = element('button', className, text)
  node.type = 'button'
  return node
}

function createPlugin(ctx, initial) {
  const root = document.documentElement
  const app = document.getElementById('root') ?? document.body
  const panels = new Map()
  const targets = {}
  const lastViewports = {}
  let saved = {
    shelf: normalizeSurface(initial?.shelf, 'shelf'),
    reader: normalizeSurface(initial?.reader, 'reader')
  }
  let draft = saved
  let saving = false
  let active = true
  const applied = {}
  const imageUrls = {}
  const imageSizes = {}
  const imageErrors = {}
  let pendingSurface
  let importingSurface

  // The reader remounts its panel as the active document state changes.
  const chooser = element('input')
  chooser.type = 'file'
  chooser.accept = 'image/*,.avif,.apng,.ico,.svg'
  chooser.hidden = true
  chooser.className = 'mbbg-file-picker'
  document.body.append(chooser)
  chooser.addEventListener('cancel', () => { pendingSurface = undefined })
  chooser.addEventListener('change', async () => {
    const file = chooser.files?.[0]
    const surface = pendingSurface
    pendingSurface = undefined
    chooser.value = ''
    if (!file || !surface || importingSurface || !active) return

    importingSurface = surface
    refresh()
    try {
      const data = await importImage(file)
      if (!active) return
      const opacity = draft[surface].opacity || defaults(surface).opacity
      change(surface, { image: data, name: file.name.slice(0, 200), opacity })
    } catch (error) {
      imageErrors[surface] = error.message || '导入图片失败。'
    } finally {
      importingSurface = undefined
      refresh()
    }
  })

  function restoreChooser(event) {
    if (active && chooser.parentElement === event.currentTarget) document.body.append(chooser)
  }

  const surfaceResize = new ResizeObserver(updateViewports)
  surfaceResize.observe(app)

  function applyImageScale(surface, target, width, height) {
    const { mode, zoom } = draft[surface]
    const image = imageSizes[surface]
    let size = ''
    if (zoom !== 100) {
      if (mode === 'stretch') {
        size = zoom + '% ' + zoom + '%'
      } else if (image && (mode === 'actual' || mode === 'tile')) {
        size = image.width * zoom / 100 + 'px auto'
      } else if (image && width > 0 && height > 0) {
        // Cover uses the limiting axis that fills the viewport; contain uses the other.
        const viewportIsWider = width * image.height >= height * image.width
        const scaleByWidth = mode === 'cover' ? viewportIsWider : !viewportIsWider
        size = scaleByWidth ? zoom + '% auto' : 'auto ' + zoom + '%'
      }
    }
    if (size) target.style.setProperty('--mbbg-scaled-size', size)
    else target.style.removeProperty('--mbbg-scaled-size')
  }

  function updateViewports() {
    for (const [key, target] of Object.entries(targets)) {
      if (!target?.isConnected || !target.clientWidth || !target.clientHeight) continue
      lastViewports[key] = {
        width: target.clientWidth,
        height: target.clientHeight,
        windowWidth: app.clientWidth,
        pdf: target.classList.contains('pdf-reader-stage')
      }
      applyImageScale(key, target, target.clientWidth, target.clientHeight)
    }
    for (const { layout } of panels.values()) layout()
  }

  function observeSurfaces() {
    let changed = false
    for (const [key, selector] of Object.entries(selectors)) {
      const previous = targets[key]
      if (previous?.isConnected) continue
      const next = app.querySelector(selector)
      if (previous === next) continue
      if (previous) surfaceResize.unobserve(previous)
      if (next) surfaceResize.observe(next)
      targets[key] = next
      changed = true
    }
    if (changed) updateViewports()
  }

  function viewportFor(key) {
    const last = lastViewports[key]
    if (last && targets[key]?.isConnected && targets[key].clientWidth && targets[key].clientHeight) {
      return last
    }
    const other = key === 'shelf' ? 'reader' : 'shelf'
    const width = app.clientWidth || window.innerWidth
    const height = targets[other]?.clientHeight || app.clientHeight || window.innerHeight
    if (!last) return { width, height, note: '按当前窗口预览' }
    return {
      width: Math.max(1, width - (last.windowWidth - last.width)),
      height,
      pdf: last.pdf,
      note: '按上次布局预览'
    }
  }

  function applyBackgrounds() {
    for (const [key, config] of Object.entries(draft)) {
      const previous = applied[key]
      if (config === previous) continue
      const prefix = '--mbbg-' + key + '-'
      if (config.image !== previous?.image) {
        const previousUrl = imageUrls[key]
        const url = config.image ? createImageUrl(config.image) : ''
        imageUrls[key] = url
        root.style.setProperty(prefix + 'image', url ? 'url("' + url + '")' : 'none')
        if (previousUrl) URL.revokeObjectURL(previousUrl)
        delete imageSizes[key]
        if (url) {
          void imageElement(url).then((image) => {
            if (!active || imageUrls[key] !== url) return
            imageSizes[key] = { width: image.naturalWidth, height: image.naturalHeight }
            updateViewports()
          }, () => {})
        }
      }
      root.style.setProperty(prefix + 'veil', (100 - config.opacity) + '%')
      root.style.setProperty(prefix + 'position', config.x + '% ' + config.y + '%')
      root.style.setProperty(prefix + 'size', modes[config.mode].size)
      root.style.setProperty(prefix + 'repeat', modes[config.mode].repeat)
      root.toggleAttribute('data-mbbg-' + key, Boolean(imageUrls[key]) && config.opacity > 0)
      const target = targets[key]
      if (target?.isConnected) applyImageScale(key, target, target.clientWidth, target.clientHeight)
      applied[key] = config
    }
  }

  function refresh() {
    if (!active) return
    applyBackgrounds()
    for (const render of panels.keys()) render()
  }

  function change(surface, changeSet) {
    if (!active) return
    draft = { ...draft, [surface]: { ...draft[surface], ...changeSet } }
    refresh()
  }

  async function save(notify) {
    if (!active || saving || draft === saved) return
    const next = draft
    saving = true
    refresh()
    try {
      await ctx.storage.set({ ...next, schema: 1 })
      saved = next
      if (active) notify('背景设置已保存。')
    } catch {
      if (active) notify('背景设置保存失败，请重试。')
    } finally {
      saving = false
      refresh()
    }
  }

  function mount(container, host, startingSurface) {
    if (!active) return
    let surface = startingSurface
    let feedback = ''
    const events = new AbortController()
    const { signal } = events
    const panel = element('div', 'mbbg-panel')
    const choices = element('div', 'mbbg-choices')
    choices.setAttribute('role', 'group')
    choices.setAttribute('aria-label', '设置背景的区域')
    const tabs = {}

    for (const [key, label] of Object.entries(surfaces)) {
      const tab = button(label)
      tab.addEventListener('click', () => {
        surface = key
        feedback = ''
        render()
      }, { signal })
      choices.append(tab)
      tabs[key] = tab
    }

    const previewArea = element('div', 'mbbg-preview-area')
    const frame = element('div', 'mbbg-preview-frame')
    frame.setAttribute('role', 'img')
    const preview = element('div', 'mbbg-preview')
    preview.setAttribute('aria-hidden', 'true')
    frame.append(preview)
    const caption = element('div', 'mbbg-preview-caption')
    previewArea.append(frame, caption)

    const choose = button('选择图片')
    choose.addEventListener('click', () => {
      feedback = ''
      delete imageErrors[surface]
      pendingSurface = surface
      const parent = container.closest('dialog[open]') ?? document.body
      if (chooser.parentElement !== parent) parent.append(chooser)
      if (parent instanceof HTMLDialogElement) parent.addEventListener('close', restoreChooser, { once: true })
      refresh()
      chooser.click()
    }, { signal })
    const remove = button('移除图片')
    remove.addEventListener('click', () => {
      feedback = ''
      delete imageErrors[surface]
      change(surface, { image: '', name: '' })
    }, { signal })
    const imageActions = element('div', 'mbbg-actions')
    imageActions.append(choose, remove)
    const fileName = element('div', 'mbbg-filename')

    const mode = element('select')
    for (const [value, definition] of Object.entries(modes)) {
      const option = element('option', '', definition.label)
      option.value = value
      mode.append(option)
    }
    mode.addEventListener('change', () => change(surface, { mode: mode.value }), { signal })
    const modeLabel = element('label', 'mbbg-fit')
    modeLabel.append(element('span', '', '填充方式'), mode)

    const sliders = []
    const adjustments = element('div', 'mbbg-adjustments')
    for (const [key, title, min = 0, max = 100] of [
      ['opacity', '不透明度'],
      ['zoom', '图片缩放', minZoom, maxZoom],
      ['x', '水平位置'],
      ['y', '垂直位置']
    ]) {
      const control = element('input')
      control.type = 'range'
      control.min = String(min)
      control.max = String(max)
      control.setAttribute('aria-label', title)
      const value = element('output', 'mbbg-value')
      const label = element('label', 'mbbg-range')
      label.append(element('span', '', title), value, control)
      control.addEventListener('input', () => change(surface, { [key]: control.valueAsNumber }), { signal })
      adjustments.append(label)
      sliders.push({ key, control, value })
    }

    const message = element('div', 'mbbg-status')
    message.setAttribute('role', 'status')
    const state = element('span', 'mbbg-state')
    const revert = button('撤销未保存更改')
    const saveButton = button('保存', 'mbbg-button mbbg-primary')
    const footer = element('div', 'mbbg-actions mbbg-footer')
    footer.append(saveButton, revert, state)
    revert.addEventListener('click', () => {
      draft = saved
      feedback = ''
      refresh()
    }, { signal })
    saveButton.addEventListener('click', () => {
      feedback = ''
      void save((text) => {
        feedback = text
        if (text === '背景设置已保存。') host.showToast(text)
      })
    }, { signal })

    function layout() {
      const viewport = viewportFor(surface)
      const available = previewArea.clientWidth
      if (!available || !viewport.width || !viewport.height) return

      // Paint at the host's native dimensions before scaling the preview.
      const maxHeight = Math.min(260, window.innerHeight * 0.32)
      const scale = Math.min(1, available / viewport.width, maxHeight / viewport.height)
      frame.style.width = viewport.width * scale + 'px'
      frame.style.height = viewport.height * scale + 'px'
      preview.style.width = viewport.width + 'px'
      preview.style.height = viewport.height + 'px'
      preview.style.transform = 'scale(' + scale + ')'
      applyImageScale(surface, preview, viewport.width, viewport.height)
      preview.toggleAttribute('data-mbbg-pdf', Boolean(viewport.pdf))
      const note = viewport.note ?? ''
      if (caption.textContent !== note) caption.textContent = note
    }

    function render() {
      const config = draft[surface]
      for (const [key, tab] of Object.entries(tabs)) {
        tab.setAttribute('aria-pressed', String(key === surface))
      }
      preview.dataset.surface = surface
      preview.toggleAttribute('data-mbbg-show-image', Boolean(imageUrls[surface]) && config.opacity > 0)
      frame.setAttribute('aria-label', surfaces[surface] + '背景预览')
      layout()
      fileName.textContent = config.image ? config.name || '已选择图片' : '尚未选择图片'
      fileName.title = config.name
      choose.disabled = Boolean(importingSurface)
      remove.disabled = importingSurface === surface || !config.image
      message.textContent = importingSurface === surface ? '正在读取图片…' : (imageErrors[surface] || feedback)
      mode.value = config.mode
      for (const { key, control, value } of sliders) {
        control.valueAsNumber = config[key]
        value.textContent = config[key] + '%'
      }
      saveButton.disabled = Boolean(importingSurface) || saving || draft === saved
      revert.disabled = saveButton.disabled
      state.textContent = saving ? '正在保存…' : draft !== saved ? '有未保存更改' : ''
    }

    panel.append(choices, previewArea, imageActions, fileName, modeLabel, adjustments, footer, message)
    container.append(panel)
    const previewResize = new ResizeObserver(layout)
    previewResize.observe(previewArea)
    const cleanup = () => {
      previewResize.disconnect()
      events.abort()
      panels.delete(render)
      panel.remove()
    }
    panels.set(render, { layout, cleanup })
    render()
    return cleanup
  }

  let dialog
  let closePanel
  function closeDialog() {
    closePanel?.()
    closePanel = undefined
    if (chooser.parentElement === dialog) document.body.append(chooser)
    dialog?.remove()
    dialog = undefined
  }

  function openDialog() {
    if (dialog) return
    dialog = element('dialog', 'mbbg-dialog')
    dialog.setAttribute('aria-labelledby', 'mbbg-dialog-title')
    const heading = element('div', 'mbbg-dialog-heading')
    const title = element('h2', '', '自定义背景图片')
    title.id = 'mbbg-dialog-title'
    const close = button('关闭')
    close.addEventListener('click', () => dialog?.close())
    heading.append(title, close)
    dialog.append(heading)
    closePanel = mount(dialog, ctx.ui, 'shelf')
    dialog.addEventListener('close', closeDialog, { once: true })
    document.body.append(dialog)
    dialog.showModal()
  }

  const shortcut = button('背景图片', 'mbbg-button mbbg-shortcut')
  shortcut.addEventListener('click', openDialog)
  function attachShortcut() {
    const toolbar = document.querySelector('.bookshelf .shelf-toolbar-actions')
    if (toolbar && shortcut.parentElement !== toolbar) toolbar.prepend(shortcut)
  }

  ctx.registerPanel({
    id: 'background-settings',
    title: '背景图片',
    placement: 'settings',
    render: (container, host) => mount(container, host, 'shelf')
  })
  ctx.registerPanel({
    id: 'background-reader',
    title: '背景图片',
    placement: 'right-drawer',
    render: (container, host) => mount(container, host, 'reader')
  })

  refresh()
  attachShortcut()
  observeSurfaces()
  const observer = new MutationObserver(() => {
    if (!shortcut.isConnected) attachShortcut()
    observeSurfaces()
  })
  observer.observe(app, { childList: true, subtree: true })

  return () => {
    active = false
    observer.disconnect()
    surfaceResize.disconnect()
    shortcut.remove()
    closeDialog()
    chooser.remove()
    for (const key of Object.keys(surfaces)) {
      for (const property of ['image', 'veil', 'position', 'size', 'repeat']) {
        root.style.removeProperty('--mbbg-' + key + '-' + property)
      }
      root.removeAttribute('data-mbbg-' + key)
      targets[key]?.style.removeProperty('--mbbg-scaled-size')
      if (imageUrls[key]) URL.revokeObjectURL(imageUrls[key])
    }
    for (const { cleanup } of panels.values()) cleanup()
  }
}

let dispose
module.exports = {
  async onload(ctx) {
    let config = {}
    try {
      config = await ctx.storage.get()
    } catch {
      ctx.ui.showToast('无法读取背景配置，请检查后重新保存。')
    }
    dispose = createPlugin(ctx, config)
  },
  onunload() {
    dispose?.()
    dispose = undefined
  }
}
