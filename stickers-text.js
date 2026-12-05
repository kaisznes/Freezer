'use strict'

/**
 * /wy-st — Write Your Sticker
 * Estilo exacto del sticker "67:0" (DejaVu Sans Mono Bold):
 * - Fuente mono bold (el 0 y los números salen como en la referencia)
 * - Texto grande si es corto; se reduce si es largo
 * - Alineado a la izquierda, desde arriba (no centrado)
 * - Desenfoque muy suave
 */

const fs = require('fs')
const { runFfmpeg, tempPath, safeUnlink } = require('./utils/ffmpeg')

const FONT_CANDIDATES = [
  // Prioridad: DejaVu Sans Mono Bold (el que usa el 67:0)
  '/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSansMono-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSansMono-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
  '/system/fonts/DroidSansMono.ttf',
  '/system/fonts/RobotoMono-Bold.ttf',
  '/system/fonts/RobotoMono-Regular.ttf',
  // Fallbacks
  '/data/data/com.termux/files/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/system/fonts/Roboto-Bold.ttf',
  '/system/fonts/Roboto-Black.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf',
  '/system/fonts/NotoSans-Bold.ttf',
  'C:/Windows/Fonts/consolab.ttf',
  'C:/Windows/Fonts/courbd.ttf',
  'C:/Windows/Fonts/arialbd.ttf'
]

const CANVAS = 512
const PAD_X = 24
const PAD_TOP = 16
const LINE_GAP = 6

function findFont() {
  for (const f of FONT_CANDIDATES) {
    try { if (fs.existsSync(f)) return f } catch (_) {}
  }
  return null
}

function escapeDrawtext(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, '\u2019')
    .replace(/%/g, '%%')
}

function charWidth(fontSize) {
  // Mono fonts (DejaVu Sans Mono) son un poco más anchos por carácter
  return fontSize * 0.60
}

function wrapText(text, fontSize) {
  const maxChars = Math.max(3, Math.floor((CANVAS - PAD_X * 2) / charWidth(fontSize)))
  const words = String(text).trim().replace(/\s+/g, ' ').split(' ')
  const lines = []
  let current = ''

  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current)
        current = ''
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars))
      }
      continue
    }
    const next = current ? current + ' ' + word : word
    if (next.length <= maxChars) current = next
    else {
      if (current) lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines
}

function fitFontAndLines(text) {
  const raw = String(text || '').trim().slice(0, 180)
  if (!raw) return { fontSize: 120, lines: [''] }

  // Escala al estilo TikTok del video: grande si poco texto, reduce y ajusta espacios si mucho
  const len = raw.replace(/\s+/g, '').length
  let maxStart = 150
  if (len <= 2) maxStart = 190
  else if (len <= 4) maxStart = 165   // "67:0"
  else if (len <= 6) maxStart = 140
  else if (len <= 10) maxStart = 110
  else if (len <= 16) maxStart = 85
  else if (len <= 28) maxStart = 64
  else maxStart = 48

  for (let size = maxStart; size >= 22; size -= 2) {
    const lines = wrapText(raw, size)
    const lineHeight = size + LINE_GAP
    const maxH = CANVAS - PAD_TOP - 20
    const totalH = lines.length * lineHeight
    if (totalH <= maxH && lines.length <= 10) {
      return { fontSize: size, lines }
    }
  }
  return { fontSize: 22, lines: wrapText(raw, 22).slice(0, 10) }
}

async function createTextSticker(text, opts = {}) {
  const bg = opts.bg || 'white'
  const color = opts.color || 'black'
  const font = findFont()
  const { fontSize, lines } = fitFontAndLines(text)
  const out = tempPath('txtstk', '.webp')
  const fontPart = font ? `fontfile=${font}:` : ''

  const filters = lines.map((line, i) => {
    const y = PAD_TOP + i * (fontSize + LINE_GAP)
    const escaped = escapeDrawtext(line)
    return (
      `drawtext=${fontPart}` +
      `text='${escaped}':` +
      `fontcolor=${color}:fontsize=${fontSize}:` +
      `x=${PAD_X}:y=${y}`
    )
  })

  // Muy suave (el 67:0 original es casi nítido, solo un toque de suavizado)
  const blur = opts.blur != null ? opts.blur : 0.35
  let vf = filters.length ? filters.join(',') : 'null'
  if (blur > 0) vf = `${vf},gblur=sigma=${blur}`

  try {
    await runFfmpeg([
      '-y',
      '-f', 'lavfi',
      '-i', `color=c=${bg}:s=${CANVAS}x${CANVAS}:d=1`,
      '-vf', vf,
      '-frames:v', '1',
      '-vcodec', 'libwebp',
      '-lossless', '0',
      '-compression_level', '4',
      '-q:v', '80',
      out
    ], 30000)

    const buf = fs.readFileSync(out)
    safeUnlink(out)
    if (!buf || buf.length < 50) throw new Error('Sticker de texto vacío')
    return buf
  } catch (e) {
    safeUnlink(out)
    throw e
  }
}

async function createWhiteTextSticker(text) {
  return createTextSticker(text, { bg: 'white', color: 'black' })
}

module.exports = {
  createTextSticker,
  createWhiteTextSticker,
  findFont
}
