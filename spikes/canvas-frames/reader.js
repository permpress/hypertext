// Page-side readers for the E12 spike. Loaded first, so the natives it keeps are the clean ones.
;(() => {
  const proto = HTMLCanvasElement.prototype
  const saved = { toDataURL: proto.toDataURL, toBlob: proto.toBlob, getContext: proto.getContext }
  const apply = Reflect.apply

  const attempt = (f) => {
    try {
      return { ok: true, v: f() }
    } catch (e) {
      return { ok: false, err: e?.name ?? String(e) }
    }
  }
  const newCanvas = (w, h) => {
    const k = document.createElement('canvas')
    k.width = w
    k.height = h
    return k
  }
  const toUrl = (blob) =>
    new Promise((res) => {
      const r = new FileReader()
      r.onload = () => res(r.result)
      r.readAsDataURL(blob)
    })
  const loadImage = (url) =>
    new Promise((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error('decode'))
      i.src = url
    })

  // Pixel facts of a canvas the page may read: how many pixels are not transparent, and the middle one.
  function stats(canvas) {
    const { width, height } = canvas
    if (!width || !height) return { width, height, nonTransparent: 0, center: null }
    const g = apply(saved.getContext, canvas, ['2d', { willReadFrequently: true }])
    const d = g.getImageData(0, 0, width, height).data
    let nonTransparent = 0
    for (let i = 3; i < d.length; i += 4) if (d[i]) nonTransparent++
    const c = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4
    return { width, height, nonTransparent, center: [d[c], d[c + 1], d[c + 2], d[c + 3]] }
  }

  async function statsOfUrl(url) {
    const img = await loadImage(url)
    const k = newCanvas(img.naturalWidth, img.naturalHeight)
    apply(saved.getContext, k, ['2d']).drawImage(img, 0, 0)
    return stats(k)
  }

  // What came out of toDataURL or toBlob: did it throw, is it empty, and what pixels does it hold.
  async function describe(res, blankUrl) {
    if (!res) return { outcome: 'skipped' }
    if (!res.ok) return { outcome: 'threw', err: res.err }
    if (res.v === null) return { outcome: 'null' }
    const isBlob = typeof res.v !== 'string'
    const url = isBlob ? await toUrl(res.v) : res.v
    const out = { outcome: 'ok', bytes: isBlob ? res.v.size : url.length }
    if (url === 'data:,') return { ...out, outcome: 'empty-string' }
    out.equalsKnownBlank = blankUrl ? url === blankUrl : null
    try {
      Object.assign(out, await statsOfUrl(url))
    } catch (e) {
      out.decodeError = e.message
    }
    return out
  }

  // Everything that has to happen in the task of the draw happens here, synchronously.
  function capture(el) {
    const raw = {}
    if (el instanceof HTMLVideoElement) {
      raw.state = {
        readyState: el.readyState,
        currentTime: el.currentTime,
        videoWidth: el.videoWidth,
        currentSrcType: el.currentSrc.split('.').pop(),
        poster: el.poster ? 'yes' : 'no',
      }
      const w = el.videoWidth || el.clientWidth
      const h = el.videoHeight || el.clientHeight
      raw.w = w
      raw.h = h
      raw.copy = attempt(() => {
        const k = newCanvas(w, h)
        apply(saved.getContext, k, ['2d']).drawImage(el, 0, 0, w, h)
        return k
      })
      raw.bitmap = attempt(() => createImageBitmap(el))
      raw.url = raw.copy.ok ? attempt(() => apply(saved.toDataURL, raw.copy.v, ['image/png'])) : raw.copy
      raw.blob = new Promise((res) => {
        const t = raw.copy.ok
          ? attempt(() => apply(saved.toBlob, raw.copy.v, [(b) => res({ ok: true, v: b }), 'image/png']))
          : raw.copy
        if (!t.ok) res(t)
      })
      raw.blank = attempt(() => apply(saved.toDataURL, newCanvas(w, h), ['image/png']))
      return raw
    }
    const { width: w, height: h } = el
    raw.w = w
    raw.h = h
    raw.url = attempt(() => apply(saved.toDataURL, el, ['image/png']))
    raw.blob = new Promise((res) => {
      const t = attempt(() => apply(saved.toBlob, el, [(b) => res({ ok: true, v: b }), 'image/png']))
      if (!t.ok) res(t)
    })
    raw.copy = attempt(() => {
      const k = newCanvas(w, h)
      apply(saved.getContext, k, ['2d']).drawImage(el, 0, 0)
      return k
    })
    raw.blank = attempt(() => apply(saved.toDataURL, newCanvas(w, h), ['image/png']))
    return raw
  }

  async function analyse(raw) {
    const blankUrl = raw.blank?.ok ? raw.blank.v : null
    const out = { w: raw.w, h: raw.h }
    if (raw.state) out.state = raw.state
    out.toDataURL = await describe(raw.url, blankUrl)
    out.toBlob = await describe(await raw.blob, blankUrl)
    if (raw.copy.ok) {
      const s = attempt(() => stats(raw.copy.v))
      out.drawImage = s.ok ? { outcome: 'ok', ...s.v } : { outcome: 'copy-unreadable', err: s.err }
      out.drawImageCopyToDataURL = attempt(() => apply(saved.toDataURL, raw.copy.v, ['image/png'])).ok
        ? 'ok'
        : 'threw'
    } else out.drawImage = { outcome: 'threw', err: raw.copy.err }
    if (raw.bitmap) {
      if (!raw.bitmap.ok) out.bitmap = { outcome: 'threw', err: raw.bitmap.err }
      else {
        try {
          const bmp = await raw.bitmap.v
          const k = newCanvas(bmp.width, bmp.height)
          apply(saved.getContext, k, ['2d']).drawImage(bmp, 0, 0)
          out.bitmap = { outcome: 'ok', ...stats(k) }
        } catch (e) {
          out.bitmap = { outcome: 'threw', err: e?.name }
        }
      }
    }
    return out
  }

  // Context attributes the page chose, readable only if a context of that type already exists.
  function probeContext(el) {
    for (const type of ['webgl2', 'webgl']) {
      const g = apply(saved.getContext, el, [type])
      if (g) return { type, preserveDrawingBuffer: g.getContextAttributes().preserveDrawingBuffer }
    }
    return null
  }

  async function readImage(url, crossOrigin) {
    try {
      const i = new Image()
      if (crossOrigin) i.crossOrigin = crossOrigin
      i.src = url
      await i.decode()
      const k = newCanvas(i.naturalWidth, i.naturalHeight)
      apply(saved.getContext, k, ['2d']).drawImage(i, 0, 0)
      const s = attempt(() => stats(k))
      return s.ok ? { outcome: 'ok', ...s.v } : { outcome: 'tainted', err: s.err }
    } catch (e) {
      return { outcome: 'load-failed', err: e?.name }
    }
  }

  window.CF = {
    capture,
    analyse,
    read: (el) => analyse(capture(el)),
    probeContext,
    readImage,
    pngStats: (b64) => statsOfUrl(`data:image/png;base64,${b64}`),
    // Called by a page after it drew: keeps the same-task read and schedules a timer read.
    mark(label, el) {
      ;(window.__same ??= {})[label] = capture(el)
      setTimeout(async () => {
        ;(window.__timer ??= {})[label] = await analyse(capture(el))
      }, 300)
      window.__ready = true
    },
  }
})()
