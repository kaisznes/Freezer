'use strict'

/**
 * Frezzer Bot — v3.0.0
 * Modular: stickers, juegos, relaciones, grupos, moderación, cooldown, ayuda, VIP, developer
 * Menú reestructurado: /menu (categorías) + /menuglobal (completo con imagen Freezer)
 */

const http = require('http')
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')
const { exec } = require('child_process')
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadMediaMessage,
  downloadContentFromMessage,
  getContentType,
  proto
} = require('@whiskeysockets/baileys')
const pino = require('pino')
const webpmux = require('node-webpmux')

const config = require('./config')
const msgUtils = require('./utils/messages')
// --- soundSticker: auto-crea utils/soundSticker.js si falta ---
;(function ensureSoundStickerFile() {
  try {
    const target = path.join(__dirname, 'utils', 'soundSticker.js')
    if (!fs.existsSync(target)) {
      fs.mkdirSync(path.join(__dirname, 'utils'), { recursive: true })
      fs.writeFileSync(target, "'use strict';\n\nconst fs = require('fs');\nconst path = require('path');\nconst { Image } = require('node-webpmux');\nconst baileys = require('@whiskeysockets/baileys');\nconst { unwrapMessage } = require('./messages');\n\nasync function loadBaileys() {\n  // El bot Frezzer ya carga Baileys por CJS; devolvemos el mismo m\u00f3dulo.\n  return baileys;\n}\n\nconst SOUND_STICKER_FIELD = 134;\nconst FUTURE_PROOF_MESSAGE_FIELD = 1;\nconst STICKER_FIELD = 26;\nconst STICKER_AUDIO_FIELD = 26;\nconst STICKER_PREMIUM_FIELD = 24;\nconst CONTEXT_INFO_FIELD = 17;\nconst MEDIA_DOMAIN_INFO_FIELD = 74;\nconst MEDIA_KEY_DOMAIN_E2EE_CHAT = 1;\n\nconst NON_CONTENT_KEYS = new Set(['messageContextInfo', 'senderKeyDistributionMessage']);\n\nfunction readVarint(buf, pos) {\n  let value = 0;\n  let mult = 1;\n  for (let i = 0; i < 10; i++) {\n    if (pos >= buf.length) throw new RangeError('varint truncado');\n    const b = buf[pos++];\n    value += (b & 0x7f) * mult;\n    if (b < 0x80) return [value, pos];\n    mult *= 128;\n  }\n  throw new RangeError('varint demasiado largo');\n}\n\nfunction findField(buf, field) {\n  let pos = 0;\n  while (pos < buf.length) {\n    let tag;\n    [tag, pos] = readVarint(buf, pos);\n    const num = Math.floor(tag / 8);\n    const wire = tag & 7;\n    if (wire === 0) {\n      [, pos] = readVarint(buf, pos);\n    } else if (wire === 1) {\n      pos += 8;\n    } else if (wire === 5) {\n      pos += 4;\n    } else if (wire === 2) {\n      let len;\n      [len, pos] = readVarint(buf, pos);\n      if (pos + len > buf.length) throw new RangeError('campo truncado');\n      if (num === field) return buf.subarray(pos, pos + len);\n      pos += len;\n    } else {\n      return null;\n    }\n  }\n  return null;\n}\n\nfunction isEmpty(msg) {\n  for (const k of Object.keys(msg)) {\n    if (!NON_CONTENT_KEYS.has(k) && msg[k] != null) return false;\n  }\n  return true;\n}\n\nlet installed = false;\n\nfunction installSoundStickerSupport(proto, logger) {\n  if (installed || !proto?.Message?.decode) return;\n  installed = true;\n\n  const Message = proto.Message;\n  const AudioMessage = proto.Message.AudioMessage;\n  const originalDecode = Message.decode.bind(Message);\n\n  Message.decode = function decode(reader, length) {\n    let raw;\n    if (reader instanceof Uint8Array) {\n      raw = reader;\n    } else if (reader && reader.buf) {\n      const end = length === undefined ? reader.len : reader.pos + length;\n      raw = reader.buf.subarray(reader.pos, end);\n    }\n\n    const msg = originalDecode(reader, length);\n    if (!raw || !isEmpty(msg)) return msg;\n\n    try {\n      const wrapper = findField(raw, SOUND_STICKER_FIELD);\n      if (!wrapper) return msg;\n      const innerBytes = findField(wrapper, FUTURE_PROOF_MESSAGE_FIELD);\n      if (!innerBytes) return msg;\n\n      const inner = originalDecode(innerBytes);\n      if (inner.stickerMessage) {\n        const stickerBytes = findField(innerBytes, STICKER_FIELD);\n        const audioBytes = stickerBytes && findField(stickerBytes, STICKER_AUDIO_FIELD);\n        if (audioBytes) inner.stickerMessage.audioMessage = AudioMessage.decode(audioBytes);\n      }\n\n      for (const k of Object.keys(inner)) {\n        if (inner[k] != null && msg[k] == null) msg[k] = inner[k];\n      }\n    } catch (e) {\n      logger?.warn?.(`[soundSticker] No se pudo leer el sticker con sonido: ${e.message}`);\n    }\n    return msg;\n  };\n\n  const StickerMessage = proto.Message.StickerMessage;\n  const originalStickerDecode = StickerMessage.decode.bind(StickerMessage);\n  StickerMessage.decode = function decode(reader, length, ...rest) {\n    let raw;\n    if (reader instanceof Uint8Array) {\n      raw = reader;\n    } else if (reader && reader.buf) {\n      const end = length === undefined ? reader.len : reader.pos + length;\n      raw = reader.buf.subarray(reader.pos, end);\n    }\n\n    const sticker = originalStickerDecode(reader, length, ...rest);\n    if (!raw || sticker.audioMessage) return sticker;\n    try {\n      const audioBytes = findField(raw, STICKER_AUDIO_FIELD);\n      if (audioBytes) sticker.audioMessage = AudioMessage.decode(audioBytes);\n    } catch (e) {\n      logger?.warn?.(`[soundSticker] No se pudo leer el audio del sticker: ${e.message}`);\n    }\n    return sticker;\n  };\n\n  installEncode(proto);\n}\n\nconst hasOwn = (o, k) => o != null && o[k] != null && Object.prototype.hasOwnProperty.call(o, k);\n\nfunction installEncode(proto) {\n  const { Message } = proto;\n  const { StickerMessage, AudioMessage, FutureProofMessage } = Message;\n\n  if (!('audioMessage' in StickerMessage.prototype)) {\n    const encodeSticker = StickerMessage.encode.bind(StickerMessage);\n    StickerMessage.encode = function encode(m, w) {\n      w = encodeSticker(m, w);\n\n      if (hasOwn(m, 'premium')) w.uint32(STICKER_PREMIUM_FIELD * 8 + 0).int32(m.premium);\n      if (hasOwn(m, 'audioMessage')) {\n        const audio = m.audioMessage;\n        AudioMessage.encode(audio, w.uint32(STICKER_AUDIO_FIELD * 8 + 2).fork());\n\n        if (audio.mediaKey && !hasOwn(audio, 'contextInfo')) {\n          w.uint32(CONTEXT_INFO_FIELD * 8 + 2).fork()\n            .uint32(MEDIA_DOMAIN_INFO_FIELD * 8 + 2).fork()\n            .uint32(1 * 8 + 0).int32(MEDIA_KEY_DOMAIN_E2EE_CHAT)\n            .uint32(2 * 8 + 2).bytes(audio.mediaKey)\n            .ldelim()\n            .ldelim();\n        }\n        w.ldelim();\n      }\n      return w;\n    };\n  }\n\n  if (!('audioStickerMessage' in Message.prototype)) {\n    const encodeMessage = Message.encode.bind(Message);\n    Message.encode = function encode(m, w) {\n      w = encodeMessage(m, w);\n      if (hasOwn(m, 'audioStickerMessage')) {\n        const field = w.uint32(SOUND_STICKER_FIELD * 8 + 2);\n\n        if (m.audioStickerMessage instanceof Uint8Array) field.bytes(m.audioStickerMessage);\n        else FutureProofMessage.encode(m.audioStickerMessage, field.fork()).ldelim();\n      }\n      return w;\n    };\n  }\n}\n\nasync function sendSoundSticker(sock, jid, { sticker, audio, seconds, waveform }, options = {}) {\n  const { generateWAMessageContent, generateWAMessageFromContent, prepareWAMessageMedia } = await loadBaileys();\n  const upload = sock.waUploadToServer;\n  const image = new Image();\n  await image.load(sticker);\n\n  const [stickerContent, { audioMessage }] = await Promise.all([\n    generateWAMessageContent({ sticker, width: image.width, height: image.height, isAnimated: image.hasAnim }, { upload }),\n    prepareWAMessageMedia({ audio, mimetype: 'audio/ogg; codecs=opus' }, { upload }),\n  ]);\n  if (seconds) audioMessage.seconds = Math.round(seconds);\n  if (waveform) audioMessage.waveform = waveform;\n\n  const built = generateWAMessageFromContent(jid, stickerContent, {\n    userJid: sock.user?.id,\n    quoted: options.quoted,\n  });\n  const { stickerMessage, messageContextInfo } = built.message;\n  stickerMessage.audioMessage = audioMessage;\n\n  stickerMessage.stickerSentTs = Date.now();\n  stickerMessage.isAvatar = false;\n  stickerMessage.isAiSticker = false;\n  stickerMessage.isLottie = false;\n  stickerMessage.premium = 0;\n\n  const content = Object.create({ stickerMessage });\n  content.audioStickerMessage = { message: { stickerMessage } };\n  if (messageContextInfo) content.messageContextInfo = messageContextInfo;\n\n  await sock.relayMessage(jid, content, { messageId: built.key.id });\n  built.message = { stickerMessage };\n  rememberAudio(built.key.id, audioMessage);\n  return built;\n}\n\nconst MAX_REMEMBERED = 300;\nconst AUDIO_FILE = path.join(__dirname, '..', 'soundStickers.json');\nconst BINARY_FIELDS = ['mediaKey', 'fileSha256', 'fileEncSha256', 'waveform'];\nconst NUMBER_FIELDS = ['fileLength', 'seconds', 'mediaKeyTimestamp'];\nconst TEXT_FIELDS = ['url', 'directPath', 'mimetype'];\nconst rememberedAudio = new Map();\nlet saveTimer = null;\n\nconst toNumber = (v) => Number(typeof v?.toNumber === 'function' ? v.toNumber() : v) || undefined;\n\nfunction packAudio(audio) {\n  const out = {};\n  for (const k of TEXT_FIELDS) if (audio[k]) out[k] = String(audio[k]);\n  for (const k of NUMBER_FIELDS) if (audio[k] != null) out[k] = toNumber(audio[k]);\n  for (const k of BINARY_FIELDS) if (audio[k]?.length) out[k] = Buffer.from(audio[k]).toString('base64');\n  return out;\n}\n\nfunction unpackAudio(data) {\n  const out = { ...data };\n  for (const k of BINARY_FIELDS) if (typeof data[k] === 'string') out[k] = Buffer.from(data[k], 'base64');\n  return out;\n}\n\nfunction loadRemembered() {\n  try {\n    const saved = JSON.parse(fs.readFileSync(AUDIO_FILE, 'utf8'));\n    for (const [id, data] of Object.entries(saved || {})) {\n      if (data?.mediaKey) rememberedAudio.set(id, unpackAudio(data));\n    }\n  } catch {}\n}\n\nfunction saveRemembered() {\n  if (saveTimer) return;\n  saveTimer = setTimeout(() => {\n    saveTimer = null;\n    const data = {};\n    for (const [id, audio] of rememberedAudio) data[id] = packAudio(audio);\n    fs.promises.writeFile(AUDIO_FILE, JSON.stringify(data)).catch(() => {});\n  }, 2000);\n  saveTimer.unref?.();\n}\n\nloadRemembered();\n\nfunction rememberAudio(id, audioMessage) {\n  if (!id || !audioMessage?.mediaKey) return;\n  rememberedAudio.delete(id);\n  rememberedAudio.set(id, audioMessage);\n  if (rememberedAudio.size > MAX_REMEMBERED) rememberedAudio.delete(rememberedAudio.keys().next().value);\n  saveRemembered();\n}\n\nfunction rememberSoundSticker(message) {\n  const sticker = unwrapMessage(message?.message)?.stickerMessage;\n  if (sticker?.audioMessage) rememberAudio(message.key?.id, sticker.audioMessage);\n}\n\nconst findSoundStickerAudio = (id) => (id && rememberedAudio.get(id)) || null;\n\nmodule.exports = { installSoundStickerSupport, sendSoundSticker, rememberSoundSticker, findSoundStickerAudio };\n")
      console.log('[soundSticker] Creado utils/soundSticker.js automáticamente')
    }
  } catch (e) {
    console.warn('[soundSticker] No se pudo escribir archivo:', e.message)
  }
})()

let installSoundStickerSupport, sendSoundStickerNative, rememberSoundSticker
try {
  const ss = require('./utils/soundSticker')
  installSoundStickerSupport = ss.installSoundStickerSupport
  sendSoundStickerNative = ss.sendSoundSticker
  rememberSoundSticker = ss.rememberSoundSticker
} catch (e) {
  console.warn('[soundSticker] Módulo no disponible:', e.message)
  installSoundStickerSupport = () => {}
  sendSoundStickerNative = async (sock, jid, { sticker }, options) => sock.sendMessage(jid, { sticker }, options)
  rememberSoundSticker = () => {}
}

// Parche del proto de Baileys para stickers con audio (campo 134 / audioStickerMessage)
try {
  installSoundStickerSupport(proto, console)
} catch (e) {
  console.warn('[soundSticker] No se pudo instalar soporte:', e.message)
}
const {
  extractText, extractMediaTarget, checkLimit, react, isOwner, unwrapMessage
} = msgUtils
const isViewOncePayload = typeof msgUtils.isViewOncePayload === 'function'
  ? msgUtils.isViewOncePayload
  : null

function senderJid(msg) {
  if (typeof msgUtils.senderJid === 'function') return msgUtils.senderJid(msg)
  return msg.key.participant || msg.key.remoteJid
}
function checkCooldown(user, type) {
  if (typeof msgUtils.checkCooldown === 'function') return msgUtils.checkCooldown(user, type)
  return { ok: true }
}
function markCooldown(user, type) {
  if (typeof msgUtils.markCooldown === 'function') return msgUtils.markCooldown(user, type)
}
function beginProcess(user) {
  if (typeof msgUtils.beginProcess === 'function') return msgUtils.beginProcess(user)
}
function endProcess(user) {
  if (typeof msgUtils.endProcess === 'function') return msgUtils.endProcess(user)
}
const { runFfmpeg, tempPath, safeUnlink } = require('./utils/ffmpeg')
const { handleGames } = require('./games')
const { handleRelationships } = require('./relationships')
const { handleDeveloper } = require('./developer')
const { handleVip } = require('./vip')
const { handleGroups } = require('./groups')
const { handleHelp } = require('./help')
const { handleFun } = require('./fun')
const { createWhiteTextSticker } = require('./stickers-text')
const { processModeration, handleModerationCommands } = require('./moderation')
const { normalizeCmd, fuzzyCommands } = msgUtils

const { spawn } = require('child_process')

// Los menús de texto se generan en Python; JS conserva el envío por Baileys.
function runPythonTask(payload) {
  return new Promise((resolve, reject) => {
    const python = process.env.PYTHON || 'python3'
    const script = path.join(__dirname, 'python', 'main.py')
    const child = spawn(python, [script], { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => {
      if (code !== 0) return reject(new Error(stderr.trim() || 'No se pudo ejecutar Python.'))
      try {
        const result = JSON.parse(stdout)
        if (!result.ok) return reject(new Error(result.error || 'Error del módulo Python.'))
        resolve(result.result)
      } catch (_) { reject(new Error('Respuesta inválida del módulo Python.')) }
    })
    child.stdin.end(JSON.stringify(payload))
  })
}

async function pythonMenu(kind, category = '') {
  return runPythonTask({ command: 'menu', kind, category })
}

let isStarting = false
let pairingRequested = false
let wasConnected = false
const soundStickerAudios = new Map()
/** URLs de /pin y /b-img ya enviadas (evitar repetir en la misma sesión) */
const recentImageUrls = new Map() // url -> timestamp
const RECENT_IMG_TTL_MS = 30 * 60 * 1000

// ---- Trabajos cancelables (/cancel) ----
/** jobId (id del mensaje de progreso o del mensaje original) → job */
const activeJobs = new Map()

class CancelError extends Error {
  constructor(msg = 'Operación cancelada') {
    super(msg)
    this.name = 'CancelError'
    this.cancelled = true
  }
}

function registerJob(ids, meta) {
  const job = {
    user: meta.user,
    jid: meta.jid,
    label: meta.label || 'Operación',
    cancelled: false,
    createdAt: Date.now()
  }
  for (const id of ids) {
    if (id) activeJobs.set(id, job)
  }
  // Limpieza de jobs viejos
  if (activeJobs.size > 80) {
    const now = Date.now()
    for (const [k, j] of activeJobs) {
      if (now - j.createdAt > 10 * 60 * 1000) activeJobs.delete(k)
    }
  }
  return job
}

function unregisterJob(ids) {
  for (const id of ids || []) {
    if (id) activeJobs.delete(id)
  }
}

function cancelJobsForUser(user, jid) {
  let n = 0
  for (const [, job] of activeJobs) {
    if (job.user === user && (!jid || job.jid === jid) && !job.cancelled) {
      job.cancelled = true
      n++
    }
  }
  return n
}

function findJobByMessageId(id) {
  if (!id) return null
  return activeJobs.get(id) || null
}

function markImageUrlSent(u) {
  recentImageUrls.set(u, Date.now())
  if (recentImageUrls.size > 400) {
    const now = Date.now()
    for (const [k, t] of recentImageUrls) {
      if (now - t > RECENT_IMG_TTL_MS) recentImageUrls.delete(k)
    }
    while (recentImageUrls.size > 300) {
      recentImageUrls.delete(recentImageUrls.keys().next().value)
    }
  }
}
function wasImageUrlSent(u) {
  const t = recentImageUrls.get(u)
  if (!t) return false
  if (Date.now() - t > RECENT_IMG_TTL_MS) {
    recentImageUrls.delete(u)
    return false
  }
  return true
}
function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}
/** Caché por id + último medio por chat (fallback para /s al responder) */
const mediaMsgCache = new Map()
const lastMediaByChat = new Map()
const MEDIA_CACHE_MAX = 300
const MEDIA_CACHE_TTL_MS = 45 * 60 * 1000

/** Límites de /pin y /b-img */
const IMG_DAILY_USER = 30
const IMG_DAILY_OWNER = 50
const IMG_PER_MSG_USER = 3
const IMG_PER_MSG_OWNER = 5
const imgDailyUsage = new Map() // userKey -> { day, count, resetAt }
/** Interruptores NSFW: viven en config (settings.json) */

function todayKey() {
  const d = new Date()
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0')
}

function nextUtcMidnightMs() {
  const d = new Date()
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)
}

function hoursUntilReset() {
  const ms = Math.max(0, nextUtcMidnightMs() - Date.now())
  const h = Math.ceil(ms / (60 * 60 * 1000))
  return Math.max(1, h)
}

function imgUsageKey(msg, jid) {
  try {
    const s = (msg.key?.participant || msg.key?.remoteJid || jid || '').split('@')[0]
    return s || jid || 'unknown'
  } catch (_) {
    return jid || 'unknown'
  }
}

function getImgDaily(userKey) {
  const day = todayKey()
  let data = imgDailyUsage.get(userKey)
  if (!data || data.day !== day) {
    data = { day, count: 0, resetAt: nextUtcMidnightMs() }
    imgDailyUsage.set(userKey, data)
  }
  return data
}

function imgLimitsFor(isOwnerUser) {
  return {
    daily: isOwnerUser ? IMG_DAILY_OWNER : IMG_DAILY_USER,
    perMsg: isOwnerUser ? IMG_PER_MSG_OWNER : IMG_PER_MSG_USER
  }
}

function reserveImgQuota(userKey, want, isOwnerUser) {
  const lim = imgLimitsFor(isOwnerUser)
  const data = getImgDaily(userKey)
  const left = Math.max(0, lim.daily - data.count)
  if (left <= 0) {
    return { ok: false, allowed: 0, left: 0, used: data.count, daily: lim.daily, hours: hoursUntilReset() }
  }
  const allowed = Math.min(want, left, lim.perMsg)
  return { ok: true, allowed, left, used: data.count, daily: lim.daily, hours: hoursUntilReset() }
}

function commitImgQuota(userKey, n) {
  if (!n) return
  const data = getImgDaily(userKey)
  data.count += n
}

/** Ajusta la query según modo sexo / sufijos +18|porno */
function buildImageQuery(rawQuery) {
  let q = String(rawQuery || '').trim()
  q = q.replace(/\s\+18\s*$/i, '').replace(/\sporno\s*$/i, '').trim()

  if (config.SEXO_MODE) {
    // Explícito: reforzar query para que no caiga en stock foto
    const hard = (q + ' porn xxx nsfw').trim()
    return { query: hard.slice(0, 200), mode: 'sexo' }
  }
  if (config.PLUS18_MODE) {
    const soft = (q + ' nude naked bare topless -clothes -dressed').trim()
    return { query: soft.slice(0, 200), mode: 'plus18' }
  }
  const safe = (q + ' -nude -naked -nsfw -porn -xxx -sex -erotic').trim()
  return { query: safe.slice(0, 200), mode: 'safe' }
}

function ownerOnlyDeny() {
  return '⛔ Este comando es solo para el *dueño* del bot.'
}

function buildNsfwMenu() {
  return `⬛🟧 *Porn* 🟧⬛
_Solo dueño · no aparece en menús públicos_

╭─ *INTERRUPTORES*
│ \`/ph_loc_sex on|off\`   — actos sexuales
│ \`/ph_loc_+18 on|off\`  — desnudos/posando (si sex off)
│ Estado: sex *${config.SEXO_MODE ? 'ON' : 'OFF'}* · +18 *${config.PLUS18_MODE ? 'ON' : 'OFF'}*
╰────────────────

╭─ *BÚSQUEDA*
│ \`/ph-loc <texto> [n]\`   — imágenes
│ \`/v-ph-loc <texto> [n]\` — videos (miniatura + link)
│ Máx ${IMG_PER_MSG_OWNER}/msg · ${IMG_DAILY_OWNER}/día
╰────────────────

_Escribe frases completas para mejores resultados._
Ej: \`/ph-loc chica rubia posando de espalda 3\``
}

function cacheMediaMessage(msg) {
  try {
    if (!msg?.key?.id || !msg?.message) return
    const jid = msg.key.remoteJid
    const inner = unwrapMessage(msg.message) || msg.message
    const has =
      inner?.imageMessage || inner?.videoMessage || inner?.stickerMessage ||
      inner?.audioMessage || inner?.documentMessage ||
      inner?.documentWithCaptionMessage ||
      msg.message?.viewOnceMessage ||
      msg.message?.viewOnceMessageV2 ||
      msg.message?.viewOnceMessageV2Extension ||
      msg.message?.documentMessage ||
      msg.message?.documentWithCaptionMessage
    if (!has) return

    // Guardar el mensaje COMPLETO (necesario para re-descargar al responder)
    mediaMsgCache.set(`${jid}|${msg.key.id}`, { msg, at: Date.now() })
    mediaMsgCache.set(`id|${msg.key.id}`, { msg, at: Date.now() })

    // Último medio del chat: imprescindible para responder en chat "Tú"
    // donde contextInfo.quotedMessage a menudo llega vacío.
    lastMediaByChat.set(jid, { msg, at: Date.now() })

    while (mediaMsgCache.size > MEDIA_CACHE_MAX) {
      mediaMsgCache.delete(mediaMsgCache.keys().next().value)
    }
  } catch (_) {}
}

function getCachedMedia(jid, id) {
  if (!id) return null
  for (const key of [`${jid}|${id}`, `id|${id}`]) {
    const entry = mediaMsgCache.get(key)
    if (!entry) continue
    if (Date.now() - entry.at > MEDIA_CACHE_TTL_MS) {
      mediaMsgCache.delete(key)
      continue
    }
    return entry.msg
  }
  return null
}

function getLastMedia(jid) {
  const entry = lastMediaByChat.get(jid)
  if (!entry) return null
  if (Date.now() - entry.at > MEDIA_CACHE_TTL_MS) {
    lastMediaByChat.delete(jid)
    return null
  }
  return entry.msg
}

function getReplyContext(msg) {
  if (!msg?.message) return null

  const roots = [msg.message]
  try {
    const unwrapped = unwrapMessage(msg.message)
    if (unwrapped && unwrapped !== msg.message) roots.push(unwrapped)
  } catch (_) {}

  for (const m of roots) {
    const direct =
      m.extendedTextMessage?.contextInfo ||
      m.imageMessage?.contextInfo ||
      m.videoMessage?.contextInfo ||
      m.documentMessage?.contextInfo ||
      m.stickerMessage?.contextInfo ||
      m.audioMessage?.contextInfo ||
      m.buttonsResponseMessage?.contextInfo ||
      m.templateButtonReplyMessage?.contextInfo ||
      m.listResponseMessage?.contextInfo ||
      null
    // Cualquier contextInfo no vacío = gesto Responder
    if (direct && typeof direct === 'object' && Object.keys(direct).length > 0) return direct
  }

  const queue = [...roots]
  const seen = new Set()
  while (queue.length) {
    const cur = queue.shift()
    if (!cur || typeof cur !== 'object' || seen.has(cur)) continue
    seen.add(cur)
    if (cur.contextInfo && typeof cur.contextInfo === 'object' && Object.keys(cur.contextInfo).length > 0) {
      return cur.contextInfo
    }
    for (const k of Object.keys(cur)) {
      const v = cur[k]
      if (v && typeof v === 'object') queue.push(v)
    }
  }
  return null
}

function findStanzaIdDeep(msg) {
  try {
    const s = JSON.stringify(msg?.message || {})
    const m = s.match(/"stanzaId"\s*:\s*"([^"]+)"/)
    if (m) return m[1]
  } catch (_) {}
  return null
}

/**
 * /s suelto  → false (no contextInfo en el JSON del mensaje)
 * Responder → true  (WhatsApp siempre incluye "contextInfo" al responder)
 */
function isReplyMessage(msg) {
  try {
    const s = JSON.stringify(msg?.message || {})
    // Discriminador principal: el gesto "Responder" de WhatsApp
    // siempre adjunta contextInfo; escribir /s solo, no.
    if (s.includes('"contextInfo"')) return true
    if (s.includes('"stanzaId"')) return true
  } catch (_) {}

  const ctx = getReplyContext(msg)
  if (ctx && (ctx.stanzaId || ctx.quotedMessage)) return true

  const m = unwrapMessage(msg?.message) || msg?.message
  const candidates = [
    m?.extendedTextMessage?.contextInfo,
    msg?.message?.extendedTextMessage?.contextInfo,
    m?.imageMessage?.contextInfo,
    m?.videoMessage?.contextInfo,
    m?.documentMessage?.contextInfo
  ]
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'object') continue
    if (Object.keys(raw).length > 0) return true
  }
  return false
}

/** Resuelve media citado: contextInfo + caché por stanzaId + último medio SOLO si hay respuesta */
function resolveQuotedMedia(msg, jid) {
  let extracted = extractMediaTarget(msg)
  let target = extracted.target
  let quotedInner = extracted.quotedInner
  const ctx = getReplyContext(msg) || extracted.ctx || null
  const sid = ctx?.stanzaId || extracted.stanzaId || findStanzaIdDeep(msg) || null
  const replied = isReplyMessage(msg) || Boolean(sid) || Boolean(ctx?.quotedMessage)

  // 1) Caché por stanzaId
  if ((!target || !quotedInner) && sid) {
    const cached = getCachedMedia(jid, sid)
    if (cached) {
      quotedInner = unwrapMessage(cached.message) || cached.message
      target = cached
    }
  }

  // 2) quotedMessage crudo
  if ((!target || !quotedInner) && ctx?.quotedMessage) {
    let qi = unwrapMessage(ctx.quotedMessage) || ctx.quotedMessage
    for (let i = 0; i < 6; i++) {
      if (qi?.viewOnceMessage?.message) qi = qi.viewOnceMessage.message
      else if (qi?.viewOnceMessageV2?.message) qi = qi.viewOnceMessageV2.message
      else if (qi?.viewOnceMessageV2Extension?.message) qi = qi.viewOnceMessageV2Extension.message
      else if (qi?.ephemeralMessage?.message) qi = qi.ephemeralMessage.message
      else if (qi?.documentWithCaptionMessage?.message) qi = qi.documentWithCaptionMessage.message
      else break
    }
    if (qi && (qi.imageMessage || qi.videoMessage || qi.stickerMessage ||
               qi.audioMessage || qi.documentMessage)) {
      quotedInner = qi
      target = {
        key: {
          remoteJid: jid,
          id: sid || msg.key.id,
          fromMe: msg.key.fromMe,
          participant: ctx.participant
        },
        message: qi
      }
      if (sid) {
        const cached = getCachedMedia(jid, sid)
        if (cached) {
          target = cached
          quotedInner = unwrapMessage(cached.message) || cached.message || qi
        }
      }
    }
  }

  // 3) Fallback último medio del chat (reply o comando suelto)
  if ((!target || !quotedInner)) {
    if (sid) {
      const cached = getCachedMedia(jid, sid)
      if (cached) {
        target = cached
        quotedInner = unwrapMessage(cached.message) || cached.message
      }
    }
    if ((!target || !quotedInner)) {
      const last = getLastMedia(jid)
      if (last) {
        const li = unwrapMessage(last.message) || last.message
        if (li && (li.imageMessage || li.videoMessage || li.stickerMessage ||
                   li.audioMessage || li.documentMessage || li.documentWithCaptionMessage)) {
          target = last
          quotedInner = li
        }
      }
    }
  }

  return { target, quotedInner, ctx, sid, replied }
}

function isDocVideo(doc) {
  if (!doc) return false
  const blob = `${doc.mimetype || ''} ${doc.fileName || ''} ${doc.title || ''}`
  return /video|mp4|webm|mkv|mov|3gp|m4v|gif/i.test(blob)
}
function isDocImage(doc) {
  if (!doc) return false
  const blob = `${doc.mimetype || ''} ${doc.fileName || ''} ${doc.title || ''}`
  return /image|jpg|jpeg|png|webp|bmp|heic/i.test(blob)
}


const port = process.env.PORT || 10000
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end('Bot activo')
}).listen(port, '0.0.0.0', () => console.log(`==> Servidor en puerto ${port}`))

// ================== STICKER / MEDIA HELPERS ==================

/**
 * Descarga robusta de medio (mensaje propio, citado o desde caché).
 */
async function downloadMediaSafe(sock, target, quotedInner) {
  const opts = {
    logger: pino({ level: 'silent' }),
    reuploadRequest: sock.updateMediaMessage
  }

  // 0) Si hay id, intentar el mensaje completo de la caché (mejor para view-once)
  const cacheId = target?.key?.id
  const cacheJid = target?.key?.remoteJid
  if (cacheId && cacheJid) {
    const cached = getCachedMedia(cacheJid, cacheId)
    if (cached) {
      try {
        const buf = await downloadMediaMessage(cached, 'buffer', {}, opts)
        if (buf && buf.length > 50) return buf
      } catch (_) {}
      try {
        const cInner = unwrapMessage(cached.message) || cached.message
        const node =
          cInner?.imageMessage || cInner?.videoMessage ||
          cInner?.stickerMessage || cInner?.audioMessage
        if (node) {
          let type = 'image'
          if (cInner.videoMessage) type = 'video'
          else if (cInner.stickerMessage) type = 'sticker'
          else if (cInner.audioMessage) type = 'audio'
          const stream = await downloadContentFromMessage(node, type)
          const chunks = []
          for await (const chunk of stream) chunks.push(chunk)
          const buf = Buffer.concat(chunks)
          if (buf && buf.length > 50) return buf
        }
      } catch (_) {}
    }
  }

  // 1) downloadMediaMessage con el target reconstruido
  try {
    const buf = await downloadMediaMessage(target, 'buffer', {}, opts)
    if (buf && buf.length > 50) return buf
  } catch (_) {}

  // 2) downloadContentFromMessage sobre el nodo
  const mediaNode =
    quotedInner?.imageMessage ||
    quotedInner?.videoMessage ||
    quotedInner?.stickerMessage ||
    quotedInner?.audioMessage ||
    quotedInner?.documentMessage ||
    null

  if (mediaNode) {
    try {
      let type = 'image'
      if (quotedInner.videoMessage) type = 'video'
      else if (quotedInner.stickerMessage) type = 'sticker'
      else if (quotedInner.audioMessage) type = 'audio'
      else if (quotedInner.documentMessage) type = 'document'

      const stream = await downloadContentFromMessage(mediaNode, type)
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      const buf = Buffer.concat(chunks)
      if (buf && buf.length > 50) return buf
    } catch (_) {}
  }

  throw new Error(
    'No se pudo descargar el medio.\n' +
    '• Para stickers: envía la imagen con /s en el *caption*, o responde a una imagen *recién enviada*.\n' +
    '• Para una sola vista: responde con /revelar *sin abrir* la foto antes (el bot debe haberla recibido).'
  )
}

function limpiarEncabezadoWebp(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return buffer
  const idx = buffer.indexOf('RIFF')
  if (idx > 0 && buffer.slice(idx + 8, idx + 12).toString() === 'WEBP') return buffer.slice(idx)
  return buffer
}

const EXIF_HEADER = Buffer.from([
  0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
  0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00
])

let _webpmuxReady = null
async function getWebpmuxImage(buffer) {
  if (!_webpmuxReady) _webpmuxReady = webpmux.Image.initLib()
  await _webpmuxReady
  const img = new webpmux.Image()
  await img.load(buffer)
  return img
}

async function agregarExif(webpBuffer, isSound = false) {
  try {
    const img = await getWebpmuxImage(limpiarEncabezadoWebp(webpBuffer))
    const json = Buffer.from(JSON.stringify({
      'sticker-pack-id': isSound ? 'freezer-sound' : 'freezer-sticker',
      'sticker-pack-name': config.packName,
      'sticker-pack-publisher': config.packAuthor,
      emojis: isSound ? ['🔊'] : ['🎭']
    }), 'utf8')
    const exif = Buffer.concat([EXIF_HEADER, json])
    exif.writeUInt32LE(json.length, 14)
    img.exif = exif
    return await img.save(null)
  } catch (_) {
    return webpBuffer
  }
}

/** EXIF para /wy-st: pack-id único (evita auto-guardar) + marca Freezer */
async function agregarExifText(webpBuffer) {
  try {
    const img = await getWebpmuxImage(limpiarEncabezadoWebp(webpBuffer))
    const uid = Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
    const json = Buffer.from(JSON.stringify({
      'sticker-pack-id': 'freezer-text-' + uid,
      'sticker-pack-name': config.packName || '𝙁𝙧𝙚𝙚𝙯𝙚𝙧',
      'sticker-pack-publisher': config.packAuthor || 'Freezer Bot',
      emojis: ['✏️']
    }), 'utf8')
    const exif = Buffer.concat([EXIF_HEADER, json])
    exif.writeUInt32LE(json.length, 14)
    img.exif = exif
    return await img.save(null)
  } catch (_) {
    return webpBuffer
  }
}

/**
 * Crea un sticker WebP respetando el límite de ~1 MB de WhatsApp.
 * Si el archivo supera MAX_STICKER_BYTES, reduce calidad y/o resolución
 * de forma automática (varias pasadas) hasta quedar por debajo del límite.
 */
const MAX_STICKER_BYTES = 950 * 1024 // ~950 KB para dejar margen bajo 1 MB

function crearSticker(buffer, isAnimated = false) {
  return new Promise(async (resolve, reject) => {
    const entrada = tempPath('in', isAnimated ? '.mp4' : '.img')
    const salida = tempPath('out', '.webp')
    try {
      fs.writeFileSync(entrada, buffer)

      // Pasadas: [size, quality, fps]
      // Se va bajando calidad y resolución hasta quedar bajo el límite.
      const passes = isAnimated
        ? [
            { size: 512, q: 45, fps: 10 },
            { size: 512, q: 35, fps: 10 },
            { size: 480, q: 30, fps: 8 },
            { size: 400, q: 25, fps: 8 },
            { size: 360, q: 20, fps: 7 },
            { size: 320, q: 18, fps: 6 },
            { size: 280, q: 15, fps: 6 }
          ]
        : [
            { size: 512, q: 75 },
            { size: 512, q: 60 },
            { size: 480, q: 50 },
            { size: 400, q: 40 },
            { size: 360, q: 30 },
            { size: 320, q: 25 },
            { size: 280, q: 20 }
          ]

      let lastBuffer = null
      let lastError = null

      for (const pass of passes) {
        const filtro =
          `scale=${pass.size}:${pass.size}:force_original_aspect_ratio=decrease,` +
          `pad=${pass.size}:${pass.size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba`

        const args = isAnimated
          ? [
              '-y', '-i', entrada,
              '-t', String(config.STICKER_DURATION),
              '-vf', `fps=${pass.fps},${filtro}`,
              '-vcodec', 'libwebp',
              '-lossless', '0',
              '-compression_level', '6',
              '-q:v', String(pass.q),
              '-loop', '0',
              '-an',
              '-vsync', '0',
              salida
            ]
          : [
              '-y', '-i', entrada,
              '-vf', filtro,
              '-vcodec', 'libwebp',
              '-lossless', '0',
              '-compression_level', '6',
              '-q:v', String(pass.q),
              '-an',
              salida
            ]

        try {
          await runFfmpeg(args)
          if (!fs.existsSync(salida) || fs.statSync(salida).size < 80) {
            lastError = new Error('WebP vacío')
            continue
          }
          lastBuffer = fs.readFileSync(salida)
          // Si ya está bajo el límite, listo
          if (lastBuffer.length <= MAX_STICKER_BYTES) {
            safeUnlink(entrada, salida)
            return resolve(lastBuffer)
          }
          // Sigue intentando con menor calidad/resolución
        } catch (e) {
          lastError = e
        }
      }

      safeUnlink(entrada, salida)

      // Si ninguna pasada quedó bajo el límite, devolver el más pequeño que se generó
      if (lastBuffer && lastBuffer.length >= 80) {
        console.warn(
          `[sticker] No se pudo bajar de ${MAX_STICKER_BYTES} bytes ` +
          `(quedó en ${(lastBuffer.length / 1024).toFixed(1)} KB). Se envía de todos modos.`
        )
        return resolve(lastBuffer)
      }

      reject(lastError || new Error('WebP vacío o no se pudo comprimir el sticker'))
    } catch (e) {
      safeUnlink(entrada, salida)
      reject(e)
    }
  })
}

async function recortarCuadrado(buffer, isVideo) {
  const entrada = tempPath('cut', isVideo ? '.mp4' : '.img')
  const salida = tempPath('cutout', isVideo ? '.mp4' : '.jpg')
  fs.writeFileSync(entrada, buffer)
  const vf = 'crop=min(iw\\,ih):min(iw\\,ih)'
  try {
    if (isVideo) {
      // Conservar audio al recortar
      try {
        await runFfmpeg([
          '-y', '-i', entrada,
          '-t', String(config.STICKER_DURATION),
          '-vf', vf,
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k',
          '-movflags', '+faststart',
          salida
        ], 90000)
      } catch (_) {
        // Sin pista de audio: solo video
        await runFfmpeg([
          '-y', '-i', entrada,
          '-t', String(config.STICKER_DURATION),
          '-vf', vf,
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          '-an',
          '-movflags', '+faststart',
          salida
        ], 90000)
      }
    } else {
      await runFfmpeg(['-y', '-i', entrada, '-vf', vf, '-frames:v', '1', salida])
    }
    const out = fs.readFileSync(salida)
    safeUnlink(entrada, salida)
    return out
  } catch (e) {
    safeUnlink(entrada, salida)
    throw e
  }
}

async function stickerToImage(webpBuffer) {
  const { execFile } = require('child_process')
  const entrada = tempPath('sti', '.webp')
  const salida = tempPath('sto', '.png')
  const clean = limpiarEncabezadoWebp(webpBuffer)
  fs.writeFileSync(entrada, clean)
  const tryRead = () => {
    if (fs.existsSync(salida) && fs.statSync(salida).size > 40) {
      const out = fs.readFileSync(salida)
      safeUnlink(entrada, salida)
      return out
    }
    return null
  }
  // 1) dwebp (mejor para stickers WA)
  try {
    await new Promise((resolve, reject) => {
      execFile('dwebp', [entrada, '-o', salida], { timeout: 20000 }, (err) => err ? reject(err) : resolve())
    })
    const o = tryRead()
    if (o) return o
  } catch (_) {}
  // 2) ffmpeg
  try {
    await runFfmpeg(['-y', '-i', entrada, '-frames:v', '1', '-update', '1', salida], 25000)
    const o = tryRead()
    if (o) return o
  } catch (_) {}
  safeUnlink(entrada, salida)
  throw new Error('No se pudo convertir el sticker a imagen (¿WebP inválido o falta dwebp/ffmpeg?)')
}

async function stickerToMp4(webpBuffer, audioBuffer) {
  const { execFile } = require('child_process')
  const runBin = (bin, args, timeout = 60000) => new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message || 'Error ejecutando ' + bin).slice(0, 220)))
      resolve(stdout)
    })
  })

  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  const entrada = tempPath(`stmp4_${id}`, '.webp')
  const salida = tempPath(`stmp4_${id}`, '.mp4')
  const audioPath = audioBuffer ? tempPath(`stmp4_audio_${id}`, '.ogg') : null
  const pngPath = tempPath(`stmp4_frame_${id}`, '.png')
  const clean = limpiarEncabezadoWebp(webpBuffer)
  if (!clean || clean.length < 20 || clean.subarray(0, 4).toString() !== 'RIFF') {
    throw new Error('El sticker descargado no es un WebP válido. Prueba responder directamente al sticker original.')
  }
  fs.writeFileSync(entrada, clean)
  if (audioPath) fs.writeFileSync(audioPath, audioBuffer)

  const cleanup = () => safeUnlink(entrada, salida, audioPath, pngPath)
  const validOutput = () => fs.existsSync(salida) && fs.statSync(salida).size > 500
  const readOutput = () => {
    if (!validOutput()) throw new Error('FFmpeg no generó un MP4 válido.')
    const result = fs.readFileSync(salida)
    cleanup()
    return result
  }
  let lastError = ''

  try {
    // Primero: FFmpeg procesa el WebP animado directamente, conservando sus frames.
    try {
      const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', entrada]
      if (audioPath) args.push('-i', audioPath)
      args.push('-map', '0:v:0')
      if (audioPath) args.push('-map', '1:a:0?')
      else args.push('-an')
      args.push(
        '-t', '6', '-vf', 'fps=15,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'
      )
      if (audioPath) args.push('-c:a', 'aac', '-b:a', '96k', '-shortest')
      args.push('-movflags', '+faststart', salida)
      await runFfmpeg(args, 90000)
      if (validOutput()) return readOutput()
    } catch (e) {
      lastError = e.message || String(e)
      safeUnlink(salida)
    }

    // Segundo: si el WebP animado no es compatible con FFmpeg, genera un MP4
    // estático a partir del primer frame. Es un fallback, no simula animación.
    try {
      await runBin('dwebp', [entrada, '-o', pngPath], 30000)
      if (!fs.existsSync(pngPath) || fs.statSync(pngPath).size < 40) {
        throw new Error('No se pudo extraer el primer frame del sticker.')
      }
      const args = ['-y', '-hide_banner', '-loglevel', 'error', '-loop', '1', '-i', pngPath]
      if (audioPath) args.push('-i', audioPath)
      args.push('-map', '0:v:0')
      if (audioPath) args.push('-map', '1:a:0?')
      else args.push('-an')
      args.push(
        '-t', audioPath ? '6' : '2',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
        '-r', '8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'
      )
      if (audioPath) args.push('-c:a', 'aac', '-b:a', '96k', '-shortest')
      args.push('-movflags', '+faststart', salida)
      await runFfmpeg(args, 60000)
      if (validOutput()) return readOutput()
    } catch (e) {
      lastError = e.message || String(e)
      safeUnlink(salida)
    }

    throw new Error(
      'No se pudo convertir el sticker a MP4. ' +
      (lastError ? `Detalle: ${lastError.slice(0, 150)}. ` : '') +
      'Comprueba que FFmpeg y libwebp estén instalados en Termux.'
    )
  } catch (e) {
    cleanup()
    throw e
  }
}

/** Extrae audio de un video → ogg/opus (para stickers con sonido) */
async function extractAudioFromVideo(videoBuffer, maxSeconds) {
  const entrada = tempPath('saud_in', '.mp4')
  const salida = tempPath('saud_out', '.ogg')
  fs.writeFileSync(entrada, videoBuffer)
  const t = Math.max(1, Math.min(Number(maxSeconds) || config.STICKER_DURATION, 15))
  try {
    await runFfmpeg([
      '-y', '-i', entrada,
      '-vn', '-map', '0:a:0?',
      '-t', String(t),
      '-c:a', 'libopus', '-b:a', '48k',
      '-ac', '1', '-ar', '48000',
      '-application', 'audio',
      '-map_metadata', '-1',
      salida
    ], 60000)
    if (!fs.existsSync(salida)) return null
    const audio = fs.readFileSync(salida)
    safeUnlink(entrada, salida)
    if (!audio || audio.length < 512) return null
    return { audio, seconds: t }
  } catch (e) {
    safeUnlink(entrada, salida)
    // Sin pista de audio u otro fallo
    return null
  }
}

/** Convierte video → mp3 */
async function videoToMp3(videoBuffer) {
  const entrada = tempPath('vmp3_in', '.mp4')
  const salida = tempPath('vmp3_out', '.mp3')
  fs.writeFileSync(entrada, videoBuffer)
  try {
    await runFfmpeg([
      '-y', '-i', entrada,
      '-vn', '-map', '0:a:0?',
      '-c:a', 'libmp3lame', '-b:a', '192k',
      '-ar', '44100', '-ac', '2',
      salida
    ], 120000)
    if (!fs.existsSync(salida)) throw new Error('No se generó el MP3 (¿el video tiene audio?)')
    const out = fs.readFileSync(salida)
    safeUnlink(entrada, salida)
    if (!out || out.length < 256) throw new Error('MP3 vacío')
    return out
  } catch (e) {
    safeUnlink(entrada, salida)
    throw e
  }
}

// ================== TTS / CLIMA HELPERS ==================

/**
 * Texto a voz (Google TTS no oficial, sin API key).
 * Devuelve buffer de audio MPEG.
 */
/**
 * Texto a voz → OGG/Opus (compatible con notas de voz de WhatsApp).
 */
async function textToSpeech(text, lang = 'es') {
  const q = String(text || '').trim().slice(0, 200)
  if (!q) throw new Error('Texto vacío')
  const url =
    'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&q=' +
    encodeURIComponent(q) +
    '&tl=' + encodeURIComponent(lang)
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Referer': 'https://translate.google.com/'
    },
    signal: AbortSignal.timeout(20000)
  })
  if (!res.ok) throw new Error('No se pudo generar el audio (TTS).')
  const mp3 = Buffer.from(await res.arrayBuffer())
  if (!mp3 || mp3.length < 500) throw new Error('Audio vacío o bloqueado.')

  // Convertir a OGG/Opus para que WhatsApp lo reproduzca como nota de voz
  const entrada = tempPath('tts_in', '.mp3')
  const salida = tempPath('tts_out', '.ogg')
  try {
    fs.writeFileSync(entrada, mp3)
    await runFfmpeg([
      '-y', '-i', entrada,
      '-c:a', 'libopus',
      '-b:a', '48k',
      '-ac', '1',
      '-ar', '48000',
      '-application', 'voip',
      '-vbr', 'on',
      salida
    ], 30000)
    if (!fs.existsSync(salida) || fs.statSync(salida).size < 200) {
      // Fallback: devolver mp3 si la conversión falla
      safeUnlink(entrada, salida)
      return { buffer: mp3, mimetype: 'audio/mpeg', ptt: false }
    }
    const ogg = fs.readFileSync(salida)
    safeUnlink(entrada, salida)
    return { buffer: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true }
  } catch (_) {
    safeUnlink(entrada, salida)
    return { buffer: mp3, mimetype: 'audio/mpeg', ptt: false }
  }
}

/**
 * Clima actual con Open-Meteo (sin API key).
 */
async function getWeather(cityQuery) {
  const q = String(cityQuery || '').trim()
  if (!q) throw new Error('Indica una ciudad.\nEjemplo: /clima Caracas')

  const geoUrl =
    'https://geocoding-api.open-meteo.com/v1/search?name=' +
    encodeURIComponent(q) +
    '&count=1&language=es&format=json'
  const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(12000) })
  if (!geoRes.ok) throw new Error('No se pudo buscar la ciudad.')
  const geo = await geoRes.json()
  const place = geo?.results?.[0]
  if (!place) throw new Error(`No encontré la ciudad: *${q}*`)

  const { latitude, longitude, name, country, admin1 } = place
  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m' +
    '&timezone=auto'

  const wRes = await fetch(weatherUrl, { signal: AbortSignal.timeout(12000) })
  if (!wRes.ok) throw new Error('No se pudo obtener el clima.')
  const w = await wRes.json()
  const cur = w?.current
  if (!cur) throw new Error('Datos de clima incompletos.')

  const codes = {
    0: 'Despejado', 1: 'Principalmente despejado', 2: 'Parcialmente nublado', 3: 'Nublado',
    45: 'Niebla', 48: 'Niebla con escarcha',
    51: 'Llovizna ligera', 53: 'Llovizna', 55: 'Llovizna intensa',
    61: 'Lluvia ligera', 63: 'Lluvia', 65: 'Lluvia intensa',
    71: 'Nieve ligera', 73: 'Nieve', 75: 'Nieve intensa',
    80: 'Chubascos ligeros', 81: 'Chubascos', 82: 'Chubascos fuertes',
    95: 'Tormenta', 96: 'Tormenta con granizo', 99: 'Tormenta fuerte con granizo'
  }
  const desc = codes[cur.weather_code] || `Código ${cur.weather_code}`
  const loc = [name, admin1, country].filter(Boolean).join(', ')

  return (
    `🌤️ *Clima en ${loc}*\n` +
    `━━━━━━━━━━━━━━━━\n` +
    `🌡️ Temperatura: *${cur.temperature_2m}°C*\n` +
    `🤚 Sensación: *${cur.apparent_temperature}°C*\n` +
    `💧 Humedad: *${cur.relative_humidity_2m}%*\n` +
    `💨 Viento: *${cur.wind_speed_10m} km/h*\n` +
    `☁️ Condición: *${desc}*`
  )
}


/**
 * Sticker con audio nativo (mismo enfoque que BotStickers / audioStickerMessage).
 * Un solo mensaje: sticker + audio embebido vía parche del proto.
 */
async function sendSoundSticker(sock, jid, { sticker, audio, seconds, waveform }, options = {}) {
  if (!audio) {
    return sock.sendMessage(jid, { sticker }, options)
  }
  try {
    const built = await sendSoundStickerNative(sock, jid, {
      sticker,
      audio,
      seconds,
      waveform
    }, options)
    const id = built?.key?.id
    if (id) {
      soundStickerAudios.set(id, { buffer: audio, seconds: seconds || 1, at: Date.now() })
      if (soundStickerAudios.size > 80) {
        const first = soundStickerAudios.keys().next().value
        soundStickerAudios.delete(first)
      }
    }
    return built
  } catch (e) {
    console.error('[sendSoundSticker] nativo falló, fallback sticker+audio:', e.message || e)
    // Fallback: sticker + nota de voz por separado
    const stickerMsg = await sock.sendMessage(jid, { sticker }, options)
    try {
      await sock.sendMessage(jid, {
        audio,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: true,
        seconds: Math.max(1, Math.round(seconds || 1))
      }, options)
    } catch (_) {}
    return stickerMsg
  }
}


/** Busca URLs de imágenes relacionadas (Pinterest HTML + fallbacks). */
async function searchPinImages(query, limit = 5) {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
  }
  const found = []
  const seen = new Set()

  const push = (u, score = 50) => {
    if (!u || typeof u !== 'string') return
    let x = String(u).replace(/\\u002F/g, '/').replace(/\\\//g, '/').trim()
    if (x.startsWith('//')) x = 'https:' + x
    x = x.split('?')[0]
    if (!/^https?:\/\//i.test(x)) return
    x = x.replace(/\/(75x|170x|236x|474x|564x)\//i, '/1200x/')
    x = x.replace(/\/736x\//i, '/1200x/')
    if (seen.has(x)) return
    if (/\.svg(\?|$)/i.test(x)) return
    if (/favicon|sprite|1x1|pixel\.|logo\.png/i.test(x)) return
    // evitar data-uris y tracking
    if (x.length > 500) return
    seen.add(x)
    found.push({ u: x, score })
  }

  // ---- 1) Bing Images (estable y relevante) ----
  try {
    const bingUrl = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1&tsc=ImageHoverTitle`
    const res = await fetch(bingUrl, {
      headers: { ...headers, Referer: 'https://www.xvideos.com/' },
      signal: AbortSignal.timeout(14000)
    })
    const html = await res.text()
    // murl = URL original de la imagen
    const reMurl = /"?murl"?\s*:\s*"([^"]+)"/gi
    let m
    while ((m = reMurl.exec(html)) !== null) {
      try { push(decodeURIComponent(m[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/')), 92) } catch (_) { push(m[1], 90) }
    }
    const reImgurl = /"?imgurl"?\s*:\s*"([^"]+)"/gi
    while ((m = reImgurl.exec(html)) !== null) {
      try { push(m[1].replace(/\\\//g, '/'), 88) } catch (_) {}
    }
    // mediaurl en atributos
    const reMedia = /mediaurl&quot;:&quot;([^&]+)&quot;/gi
    while ((m = reMedia.exec(html)) !== null) {
      try { push(decodeURIComponent(m[1]), 85) } catch (_) {}
    }
  } catch (_) {}

  // ---- 2) DuckDuckGo Images ----
  if (found.length < limit) {
    try {
      const page = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
        headers,
        signal: AbortSignal.timeout(10000)
      })
      const html = await page.text()
      let vqd = null
      const m1 = html.match(/vqd=["']([^"']+)["']/) || html.match(/vqd=([\d-]+)/)
      vqd = m1 && m1[1]
      if (vqd) {
        const api =
          `https://duckduckgo.com/i.js?l=wt-wt&o=json&q=${encodeURIComponent(query)}` +
          `&vqd=${encodeURIComponent(vqd)}&f=,,,,,&p=1`
        const res = await fetch(api, {
          headers: {
            ...headers,
            Accept: 'application/json, text/javascript, */*; q=0.01',
            Referer: 'https://duckduckgo.com/'
          },
          signal: AbortSignal.timeout(10000)
        })
        const data = await res.json()
        for (const r of data?.results || []) {
          if (r.image) push(r.image, 87)
          else if (r.thumbnail) push(r.thumbnail, 60)
        }
      }
    } catch (_) {}
  }

  // ---- 3) Pinterest ----
  if (found.length < limit) {
    try {
      const url = `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(query)}&rs=typed`
      const res = await fetch(url, {
        headers: { ...headers, Referer: 'https://www.pinterest.com/' },
        signal: AbortSignal.timeout(12000)
      })
      const html = await res.text()
      const re = /https:\/\/i\.pinimg\.com\/[^"'\s<>\\]+/gi
      let m
      while ((m = re.exec(html)) !== null) push(m[0], 80)
      const re2 = /"url":"(https:\\\/\\\/i\.pinimg\.com[^"]+)"/g
      while ((m = re2.exec(html)) !== null) push(m[1], 82)
    } catch (_) {}
  }

  // Pinterest resource API
  if (found.length < limit) {
    try {
      const url =
        `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=` +
        encodeURIComponent(`/search/pins/?q=${query}`) +
        `&data=` +
        encodeURIComponent(JSON.stringify({
          options: { query, scope: 'pins', page_size: Math.max(limit, 15) },
          context: {}
        }))
      const res = await fetch(url, {
        headers: {
          ...headers,
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json, text/javascript, */*',
          Referer: 'https://www.pinterest.com/'
        },
        signal: AbortSignal.timeout(10000)
      })
      const body = await res.text()
      const re = /https:\/\/i\.pinimg\.com\/[^"'\s<>\\]+/gi
      let m
      while ((m = re.exec(body)) !== null) push(m[0], 78)
    } catch (_) {}
  }

  // ---- 4) Wikimedia (último recurso) ----
  if (found.length < 2) {
    try {
      const api =
        `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}` +
        `&gsrlimit=${Math.max(limit, 8)}&gsrnamespace=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=1280&format=json`
      const res = await fetch(api, { headers, signal: AbortSignal.timeout(10000) })
      const data = await res.json()
      for (const pg of Object.values(data?.query?.pages || {})) {
        const info = pg?.imageinfo?.[0]
        if (info?.mime && !/^image\//.test(info.mime)) continue
        if (info?.url) push(info.url, 35)
      }
    } catch (_) {}
  }

  found.sort((a, b) => b.score - a.score)
  let list = found.map(x => x.u)
  const fresh = list.filter(u => !wasImageUrlSent(u))
  if (fresh.length >= limit) list = fresh
  shuffleInPlace(list)
  return list.slice(0, Math.max(limit * 3, 15))
}

async function searchGoogleImages(query, limit = 5) {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
  }
  const found = []
  const seen = new Set()
  const need = Math.max(limit * 5, 20)

  const push = (u) => {
    if (!u || typeof u !== 'string') return
    let x = String(u)
      .replace(/\\u003d/g, '=')
      .replace(/\\u0026/g, '&')
      .replace(/\\u002F/g, '/')
      .replace(/\\\//g, '/')
      .replace(/&amp;/g, '&')
    if (x.startsWith('//')) x = 'https:' + x
    if (!/^https?:\/\//i.test(x)) return
    if (seen.has(x)) return
    if (/\.svg(\?|$)/i.test(x)) return
    if (/gstatic\.com\/images\?q=tbn/i.test(x)) return
    if (/encrypted-tbn\d*\.gstatic/i.test(x)) return
    if (/favicon|sprite|1x1|pixel\.gif/i.test(x)) return
    if (x.length > 900) return
    seen.add(x)
    found.push(x)
  }

  // 1) Bing sin filtro adulto (adlt=off) — varias páginas para variedad
  const bingOffsets = [1, 1 + Math.floor(Math.random() * 15), 1 + Math.floor(Math.random() * 35)]
  for (const first of bingOffsets) {
    if (found.length >= need) break
    try {
      const bingUrl =
        `https://www.bing.com/images/search?q=${encodeURIComponent(query)}` +
        `&form=HDRSC2&first=${first}&adlt=off&qft=+filterui:aspect-tall`
      const res = await fetch(bingUrl, {
        headers: { ...headers, Referer: 'https://www.xvideos.com/' },
        signal: AbortSignal.timeout(12000)
      })
      const html = await res.text()
      let m
      const reMurl = /"?murl"?\s*:\s*"([^"]+)"/gi
      while ((m = reMurl.exec(html)) !== null) {
        try { push(m[1].replace(/\\\//g, '/')) } catch (_) {}
      }
      const reTurl = /"?turl"?\s*:\s*"([^"]+)"/gi
      while ((m = reTurl.exec(html)) !== null) {
        try { push(m[1].replace(/\\\//g, '/')) } catch (_) {}
      }
    } catch (_) {}
  }

  // Bing sin aspect filter
  if (found.length < need) {
    try {
      const bingUrl =
        `https://www.bing.com/images/search?q=${encodeURIComponent(query)}` +
        `&form=HDRSC2&first=${1 + Math.floor(Math.random() * 20)}&adlt=off`
      const res = await fetch(bingUrl, {
        headers: { ...headers, Referer: 'https://www.xvideos.com/' },
        signal: AbortSignal.timeout(12000)
      })
      const html = await res.text()
      const reMurl = /"?murl"?\s*:\s*"([^"]+)"/gi
      let m
      while ((m = reMurl.exec(html)) !== null) {
        try { push(m[1].replace(/\\\//g, '/')) } catch (_) {}
      }
    } catch (_) {}
  }

  // 2) DuckDuckGo sin filtro (p=-1)
  if (found.length < need) {
    try {
      const page = await fetch(
        `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images&kp=-2`,
        { headers, signal: AbortSignal.timeout(10000) }
      )
      const html = await page.text()
      const m1 = html.match(/vqd=["']([^"']+)["']/) || html.match(/vqd=([\d-]+)/)
      const vqd = m1 && m1[1]
      if (vqd) {
        const api =
          `https://duckduckgo.com/i.js?l=wt-wt&o=json&q=${encodeURIComponent(query)}` +
          `&vqd=${encodeURIComponent(vqd)}&f=,,,,,&p=-1&s=${Math.floor(Math.random() * 50)}`
        const res = await fetch(api, {
          headers: {
            ...headers,
            Accept: 'application/json, text/javascript, */*; q=0.01',
            Referer: 'https://duckduckgo.com/'
          },
          signal: AbortSignal.timeout(10000)
        })
        const data = await res.json()
        for (const r of data?.results || []) {
          if (r.image) push(r.image)
          if (r.thumbnail && r.image !== r.thumbnail) push(r.image || r.thumbnail)
        }
      }
    } catch (_) {}
  }

  // 3) Google Images safe=off (a menudo sigue filtrando; es respaldo)
  try {
    const url =
      `https://www.google.com/search?q=${encodeURIComponent(query)}` +
      `&tbm=isch&hl=es&safe=off&tbs=itp:photo&start=${Math.floor(Math.random() * 20)}`
    const res = await fetch(url, {
      headers: {
        ...headers,
        Cookie: 'CONSENT=YES+; SOCS=CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVzIAEaBgiA_LWmBg',
        Referer: 'https://www.google.com/',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate'
      },
      signal: AbortSignal.timeout(14000)
    })
    const html = await res.text()
    let m
    const reOu3 = /"ou"\s*:\s*"(https?:\/\/[^"]+)"/g
    while ((m = reOu3.exec(html)) !== null) push(m[1])
    const reOu2 = /"ou"\s*:\s*"(https?:\\\/\\\/[^"]+)"/g
    while ((m = reOu2.exec(html)) !== null) push(m[1])
    const reImgurl = /(?:imgurl)=([^&"']+)/gi
    while ((m = reImgurl.exec(html)) !== null) {
      try { push(decodeURIComponent(m[1])) } catch (_) { push(m[1]) }
    }
    const reDirect = /https?:\/\/[^"'\s<>\\]+?\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>\\]*)?/gi
    while ((m = reDirect.exec(html)) !== null) {
      if (!/gstatic\.com/i.test(m[0])) push(m[0])
    }
  } catch (_) {}

  // Si casi no hay resultados, reintentar con query simplificada (sin operadores -)
  if (found.length < Math.max(3, limit) && /\s-/.test(query)) {
    try {
      const simple = query.replace(/\s-[\w]+/g, '').trim()
      if (simple && simple !== query) {
        const bingUrl =
          `https://www.bing.com/images/search?q=${encodeURIComponent(simple)}` +
          `&form=HDRSC2&first=1&adlt=off`
        const res = await fetch(bingUrl, {
          headers: { ...headers, Referer: 'https://www.xvideos.com/' },
          signal: AbortSignal.timeout(12000)
        })
        const html = await res.text()
        const reMurl = /"?murl"?\s*:\s*"([^"]+)"/gi
        let m
        while ((m = reMurl.exec(html)) !== null) {
          try { push(m[1].replace(/\\\//g, '/')) } catch (_) {}
        }
      }
    } catch (_) {}
  }

  const fresh = found.filter(u => !wasImageUrlSent(u))
  const pool = fresh.length >= limit ? fresh : found
  shuffleInPlace(pool)
  return pool.slice(0, Math.max(limit * 3, 15))
}

async function searchVideoResults(query, limit = 3) {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
  }
  const out = []
  const seen = new Set()
  const qEnc = encodeURIComponent(query)

  const push = (url, title, thumb) => {
    if (!url || typeof url !== 'string') return
    let u = url.replace(/&amp;/g, '&').replace(/\\\//g, '/').trim()
    if (u.startsWith('//')) u = 'https:' + u
    if (!/^https?:\/\//i.test(u)) return
    // NUNCA YouTube / Vimeo / etc.
    if (/youtube\.com|youtu\.be|vimeo\.com|dailymotion|tiktok\.com|instagram\.com/i.test(u)) return
    if (!/(pornhub\.com|xvideos\.com|xnxx\.com|rule34video\.com)/i.test(u)) return
    u = u.split('#')[0].replace(/\/$/, '')
    // normalizar pornhub
    const vk = u.match(/viewkey=([a-zA-Z0-9]+)/i)
    if (vk) u = 'https://www.pornhub.com/view_video.php?viewkey=' + vk[1]
    if (seen.has(u)) return
    seen.add(u)
    out.push({ url: u, title: String(title || '').slice(0, 90), thumb: thumb || '' })
  }

  const scrape = (html) => {
    if (!html || html.length < 500) return
    let m
    // Pornhub
    while ((m = /viewkey=([a-zA-Z0-9]+)/gi.exec(html)) !== null) {
      push('https://www.pornhub.com/view_video.php?viewkey=' + m[1], 'pornhub', '')
    }
    // XVideos
    while ((m = /(?:https?:)?\/\/(?:www\.)?xvideos\.com\/video(\d+)\/([a-zA-Z0-9_\-]+)/gi.exec(html)) !== null) {
      push(`https://www.xvideos.com/video${m[1]}/${m[2]}`, 'xvideos', '')
    }
    while ((m = /href=["'](\/video\d+\/[a-zA-Z0-9_\-]+)["']/gi.exec(html)) !== null) {
      push('https://www.xvideos.com' + m[1], 'xvideos', '')
    }
    // XNXX
    while ((m = /(?:https?:)?\/\/(?:www\.)?xnxx\.com\/(video-[a-zA-Z0-9\-]+\/[^\s"'<>]+)/gi.exec(html)) !== null) {
      push('https://www.xnxx.com/' + m[1].replace(/["'].*$/, ''), 'xnxx', '')
    }
    while ((m = /href=["'](\/video-[a-zA-Z0-9\-]+\/[^"']+)["']/gi.exec(html)) !== null) {
      push('https://www.xnxx.com' + m[1], 'xnxx', '')
    }
    // Rule34video
    while ((m = /(?:https?:)?\/\/(?:www\.)?rule34video\.com\/videos\/(\d+)\/([a-zA-Z0-9_\-]+)/gi.exec(html)) !== null) {
      push(`https://rule34video.com/videos/${m[1]}/${m[2]}`, 'rule34video', '')
    }
    while ((m = /href=["'](\/videos\/\d+\/[a-zA-Z0-9_\-]+\/?)["']/gi.exec(html)) !== null) {
      push('https://rule34video.com' + m[1], 'rule34video', '')
    }
    // thumbs
    const thumbs = []
    const thRe = /(?:data-src|data-thumb_url|src)=["'](https?:\/\/[^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/gi
    while ((m = thRe.exec(html)) !== null && thumbs.length < 30) {
      if (!/avatar|logo|icon|sprite|flag/i.test(m[1])) thumbs.push(m[1])
    }
    let ti = 0
    for (const item of out) {
      if (!item.thumb && ti < thumbs.length) item.thumb = thumbs[ti++]
    }
  }

  const sources = [
    { url: `https://www.pornhub.com/video/search?search=${qEnc}`, ref: 'https://www.pornhub.com/' },
    { url: `https://www.xvideos.com/?k=${qEnc}`, ref: 'https://www.xvideos.com/' },
    { url: `https://www.xnxx.com/search/${qEnc}`, ref: 'https://www.xnxx.com/' },
    { url: `https://rule34video.com/search/${qEnc}/`, ref: 'https://rule34video.com/' }
  ]
  shuffleInPlace(sources)

  for (const src of sources) {
    if (out.length >= limit * 5) break
    try {
      const res = await fetch(src.url, {
        headers: {
          ...headers,
          Referer: src.ref,
          Cookie: 'platform=pc; age_verified=1; accessAgeDisclaimerPH=1; age_check=1'
        },
        signal: AbortSignal.timeout(15000),
        redirect: 'follow'
      })
      scrape(await res.text())
    } catch (_) {}
  }

  // Si aún vacío, intentar páginas de tendencias de cada sitio (sin query)
  if (out.length < limit) {
    const fallbacks = [
      'https://www.xvideos.com/',
      'https://www.xnxx.com/',
      'https://www.pornhub.com/video?o=tr',
      'https://rule34video.com/'
    ]
    for (const u of fallbacks) {
      if (out.length >= limit) break
      try {
        const res = await fetch(u, {
          headers: { ...headers, Referer: u },
          signal: AbortSignal.timeout(12000)
        })
        scrape(await res.text())
      } catch (_) {}
    }
  }

  shuffleInPlace(out)
  return out.slice(0, Math.max(limit, 3))
}

function downloadFromUrl(url) {
  return new Promise((resolve, reject) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const outTemplate = path.join(os.tmpdir(), `dl_${id}.%(ext)s`)

    const attempts = [
      // Pinterest / genérico flexible
      `yt-dlp --no-playlist -o "${outTemplate}" --no-warnings -f "b/bv*+ba/best" --merge-output-format mp4 "${url}"`,
      `yt-dlp --no-playlist -o "${outTemplate}" --no-warnings -f "best" "${url}"`,
      // Sin selector de formato (deja que yt-dlp elija)
      `yt-dlp --no-playlist -o "${outTemplate}" --no-warnings "${url}"`,
      // Solo imagen / thumb
      `yt-dlp --no-playlist -o "${outTemplate}" --no-warnings --write-thumbnail --skip-download --convert-thumbnails jpg "${url}"`
    ]

    function runAttempt(i) {
      if (i >= attempts.length) {
        return reject(new Error(
          'Error de descarga: no hay formato disponible.\n' +
          'Prueba otro enlace o actualiza yt-dlp:\n' +
          'pkg install yt-dlp  o  pip install -U yt-dlp'
        ))
      }
      exec(attempts[i], { timeout: 180000, maxBuffer: 40 * 1024 * 1024 }, (error, _o, stderr) => {
        if (error) {
          const msg = (stderr || error.message || '').toString()
          if (/yt-dlp.*not found|command not found/i.test(msg)) {
            return reject(new Error('yt-dlp no está instalado.\nEn Termux: pkg install yt-dlp'))
          }
          // Intento thumb: a veces deja .jpg en tmp
          const files = fs.readdirSync(os.tmpdir()).filter(f => f.startsWith(`dl_${id}`))
          if (files.length) return finish(files)
          return runAttempt(i + 1)
        }
        const files = fs.readdirSync(os.tmpdir()).filter(f => f.startsWith(`dl_${id}`))
        if (!files.length) return runAttempt(i + 1)
        finish(files)
      })
    }

    function finish(files) {
      const videoFile = files.find(f => /\.(mp4|webm|mkv|mov|m4v)$/i.test(f))
      const imageFile = files.find(f => /\.(jpg|jpeg|png|webp|gif)$/i.test(f))
      const chosen = videoFile || imageFile || files[0]
      const filePath = path.join(os.tmpdir(), chosen)
      try {
        const buf = fs.readFileSync(filePath)
        for (const f of files) {
          try { fs.unlinkSync(path.join(os.tmpdir(), f)) } catch (_) {}
        }
        // también limpiar thumbs sueltos
        try {
          for (const f of fs.readdirSync(os.tmpdir()).filter(x => x.startsWith(`dl_${id}`))) {
            fs.unlinkSync(path.join(os.tmpdir(), f))
          }
        } catch (_) {}
        resolve({
          buffer: buf,
          isVideo: /\.(mp4|webm|mkv|mov|m4v)$/i.test(chosen),
          isImage: /\.(jpg|jpeg|png|webp|gif)$/i.test(chosen),
          filename: chosen
        })
      } catch (e) {
        reject(e)
      }
    }

    runAttempt(0)
  })
}

async function announce(sock, text) {
  const jid = config.ANNOUNCE_JID
  if (!jid) return
  try {
    await sock.sendMessage(jid, { text })
  } catch (e) {
    console.error('Announce falló:', e.message)
  }
}

// ================== PROGRESO ==================
function makeBar(pct) {
  const total = 10
  const filled = Math.max(0, Math.min(total, Math.round(pct / 10)))
  return '█'.repeat(filled) + '░'.repeat(total - filled)
}

/**
 * Barra de progreso adaptativa + etapas reales.
 * workFn recibe setProgress(pct) para sincronizar con el trabajo real
 * (descarga, ffmpeg, exif…). Si no se llama, avanza por tiempo estimado.
 */
async function withProgress(sock, jid, msg, label, workFn, estimatedMs = 5000) {
  const start = Date.now()
  const initial = `${label}\n\n[${makeBar(0)}] 0%\n\n_Responde a este mensaje con /cancel para cancelar_`
  let sent
  try {
    sent = await sock.sendMessage(jid, { text: initial }, { quoted: msg })
  } catch (_) {
    return workFn(() => {}, () => false)
  }

  const user = senderJid(msg)
  const jobIds = [sent?.key?.id, msg?.key?.id].filter(Boolean)
  const job = registerJob(jobIds, { user, jid, label })

  let pct = 0
  let stopped = false
  const tickMs = 450
  let lastEdit = 0

  const isCancelled = () => !!(job && job.cancelled)

  const pushEdit = async (p, force = false) => {
    if (stopped) return
    const now = Date.now()
    if (!force && now - lastEdit < 320) return
    lastEdit = now
    const text = `${label}\n\n[${makeBar(p)}] ${p}%\n\n_Responde con /cancel para cancelar_`
    try {
      await sock.sendMessage(jid, { text, edit: sent.key })
    } catch (_) {}
  }

  const setProgress = (p) => {
    if (isCancelled()) throw new CancelError()
    const n = Math.max(0, Math.min(95, Math.round(p)))
    if (n > pct) {
      pct = n
      pushEdit(pct)
    }
  }

  const interval = setInterval(async () => {
    if (stopped) return
    if (isCancelled()) return
    const elapsed = Date.now() - start
    const timePct = Math.min(90, Math.floor((elapsed / estimatedMs) * 90))
    if (timePct > pct) {
      pct = timePct
      await pushEdit(pct)
    }
  }, tickMs)

  try {
    // workFn(setProgress, isCancelled)
    const result = await workFn(setProgress, isCancelled)
    if (isCancelled()) throw new CancelError()
    stopped = true
    clearInterval(interval)
    unregisterJob(jobIds)

    const finish = async () => {
      const steps = [Math.min(98, pct + 6), 100]
      for (const p of steps) {
        try {
          await sock.sendMessage(jid, {
            text: `${label}\n\n[${makeBar(p)}] ${p}%${p === 100 ? ' ✅' : ''}`,
            edit: sent.key
          })
        } catch (_) {}
        if (p < 100) await new Promise(r => setTimeout(r, 160))
      }
    }
    await finish()
    return result
  } catch (e) {
    stopped = true
    clearInterval(interval)
    unregisterJob(jobIds)
    const cancelled = e?.cancelled || e?.name === 'CancelError' || isCancelled()
    try {
      if (cancelled) {
        await sock.sendMessage(jid, {
          text: `${label}\n\n🛑 *Cancelado*`,
          edit: sent.key
        })
      } else {
        const why = (e && e.message) ? String(e.message).slice(0, 220) : 'Error al procesar'
        await sock.sendMessage(jid, {
          text: `${label}\n\n❌ ${why}`,
          edit: sent.key
        })
      }
    } catch (_) {}
    if (cancelled) return null
    throw e
  }
}

// ================== MENÚ (reestructurado) ==================
// Imagen Freezer embebida (base64)
const FREEZER_BUFFER = Buffer.from(
  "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" +
  "V72z1pzjaLZTdZfC3lOX30XNLnszLRGU9Dy9rx/T6L0zPAMoEJDkLrEX/ZfDKemHh72VTLLC7i5lK4MB583CQ9rOj5FqNoNneapp" +
  "hxmHmDzWWCTPhLhkHtZ138XLM5/ZWaPDIpDVs4BwkShO2CdAhW0tLQ5KiU+YiTKcLFIdk7bfdA3dJ1RKXR0RSnkXKo9naOioylPI" +
  "uVaCGLAMRRU9PhwirKCmWmOLnzyNwQKwhp1Ip6Mj8KtoaEYuKUlrMWGWRqjt/iUyWeCiDmVVdtpaa2QliQ9TfRYZrpd9pa3o1tiM" +
  "sn0z06mTyzmKccbkvr5tUIcIlkXYzMl7N7GXLaWYamuygpO3r6nJanZP8Maa341d1+PU9uj9bMtfdL5Q2SHHhyFuqMdFwc3Vfp04" +
  "cejtDQW/Zy2DFAIxRg3W/e7rG7RbVlVmUFNwx+bd6p7vtDV3gyyLGHuBlVaLzM+W5OrHDXsDMj5kIiwMSSXTkA5ms57afC6AuAS9" +
  "SQbox5BTT8Z4rt9ueptFDvTWnpRwVTQw7oBUquruhUuXiLqBvN12YY9s25c7upckvS62OAeUOs1o6UMAWRsNJcsyIqYsjfXV+pbG" +
  "moqv+aQiscsoek6NOMkhTY8xZJ9gFZbNWyx4KO6siHNQZYsF0YZNYZdkTsluiW21kaLG7XONPerXV5Y45D+62brHbfRCdvp5R8Ej" +
  "f9Fly/jVSbToa2KXlJSWJY2IpafEh5SZlc0dy3oY+JeZ3KuK5Y0bz4KvciSSdPadLB67DxJkq4lWT1UFOGUsoj7us9X7Y0NPkMRb" +
  "wvojapjttWrU8FX+pcui2wq6jIooix9kC2uuEX8oi+ynuP6VdZjryDxKXHcvUuPw7fYfPgJW1Nt1bz5iKP3VdxXjv6dTCrE1IYhN" +
  "YW37QU1X8qcS+6vae4fqVTJncWgAlIGVVcFZnzKWxelXtnYnMSVqoQyp4ZU9p0eKMTUOagil5hFS2JGzp6g8xmqzZemqPDiX0VBV" +
  "7JSh8ol0R0goxNRcYuZ1yee01dPzRF9mUJxIOYcV16Wiil8Iqtqdnaao5hWdwazkc5jlVjSXAqc1b1WyOHFASqai0VNP4S/ZLVh7" +
  "laq3XiKoDEiVoWJ/qF1zmKSWnPxLS2u7Z4iRKpkm4/pD2j2bGUCnph4u12XHtpNnyAyqYBxmDtbzXooSGUP0usbtVs+J5VMQ++iq" +
  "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",
  "base64"
)

const FREEZER_IMG_CANDIDATES = [
  path.join(__dirname, 'freezer.jpg'),
  path.join(process.cwd(), 'freezer.jpg'),
  path.join(process.cwd(), 'Bot', 'freezer.jpg'),
  path.join(__dirname, '..', 'freezer.jpg')
]

function resolveFreezerImage() {
  // 1) Preferir imagen embebida en el código
  if (FREEZER_BUFFER && Buffer.isBuffer(FREEZER_BUFFER) && FREEZER_BUFFER.length > 1000) {
    return { type: 'buffer', data: FREEZER_BUFFER }
  }
  // 2) Buscar archivo en disco
  for (const p of FREEZER_IMG_CANDIDATES) {
    try {
      if (fs.existsSync(p)) return { type: 'file', data: p }
    } catch (_) {}
  }
  return null
}

function buildAdminMenu() {
  const cd = config.getCooldownConfig()
  return `✦ *Frezzer Bot* · ADMIN
_Solo el dueño_
━━━━━━━━━━━━━━━━━━

*CONTROL*
/cooldown 1|2|3|4
/cdsticker <seg>  /cdmsg <seg>
/botoff  /boton  /grupos
/privado on|off

*STICKERS*
/duracion  /cmb-dur <s>
/limite on|off
/setpack <nombre>  /setaviso <jid>

*MOD*
/mod  /filtro  /spam  /banear  /estado

*DEV / VIP*
/m-list /m-set /m-reset /m-dump
/vip /ping /uptime /botinfo
/say /hidetag /calc /owner

*PRIVADO*
/NSFW

━━━━━━━━━━━━━━━━━━
Cooldown: *${cd.label}*
Duración: *${config.STICKER_DURATION}s*
Límite stk: *${config.LIMIT_ENABLED ? 'ON' : 'OFF'}*
Privado DM: *${config.PRIVATE_COMMANDS ? 'ON' : 'OFF'}*`
}

function buildStatusMenu(jid) {
  const cd = config.getCooldownConfig()
  let filtro = 'OFF', spam = 'OFF', banear = 'OFF'
  try {
    const { getSettings } = require('./moderation')
    if (jid && jid.endsWith('@g.us')) {
      const s = getSettings(jid)
      filtro = s.filter ? 'ON' : 'OFF'
      spam = s.spam ? 'ON' : 'OFF'
      banear = s.ban ? 'ON' : 'OFF'
    }
  } catch (_) {}
  return `📊 *Estado del bot*
Cooldown: *${cd.label}*
Stickers: *${config.STICKER_DURATION}s*
Límite: *${config.LIMIT_ENABLED ? 'ON' : 'OFF'}*
Privado: *${config.PRIVATE_COMMANDS ? 'ON' : 'OFF'}*
Filtro: *${filtro}* · Spam: *${spam}* · Ban: *${banear}*
Grupo bot: *${jid.endsWith('@g.us') ? (config.enabledGroups.has(jid) ? 'ON' : 'OFF') : 'DM'}*`
}



// ================== BOT ==================

const readline = require('readline')

function askTermux(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise(resolve => {
    rl.question(question, (ans) => {
      rl.close()
      resolve(String(ans || '').trim())
    })
  })
}

/** Pide números en Termux si no están en settings.json */
async function ensurePhoneConfig() {
  let phone = (config.PHONE_NUMBER || '').replace(/\D/g, '')
  let owners = (config.OWNERS || []).map(o => String(o).replace(/\D/g, '')).filter(Boolean)

  if (!phone || !owners.length) {
    console.log('')
    console.log('========================================')
    console.log('  Frezzer Bot · configuración inicial')
    console.log('========================================')
    console.log('Los números se guardan en settings.json')
    console.log('(código país + número, sin + ni espacios)')
    console.log('Ejemplo: 584141908969')
    console.log('')
  }

  if (!phone) {
    phone = (await askTermux('Número del BOT (WhatsApp del bot): ')).replace(/\D/g, '')
    if (!phone || phone.length < 8) {
      console.error('Número de bot inválido.')
      process.exit(1)
    }
    config.PHONE_NUMBER = phone
  }

  if (!owners.length) {
    const same = (await askTermux('¿El dueño es el mismo número? (s/n): ')).toLowerCase()
    if (same === 's' || same === 'si' || same === 'y' || same === 'yes' || same === '') {
      owners = [phone]
    } else {
      const ow = (await askTermux('Número del DUEÑO: ')).replace(/\D/g, '')
      if (!ow || ow.length < 8) {
        console.error('Número de dueño inválido.')
        process.exit(1)
      }
      owners = [ow]
    }
    config.OWNERS = owners
  }

  config.saveSettings()
  console.log('==> Bot:', config.PHONE_NUMBER)
  console.log('==> Dueño(s):', config.OWNERS.join(', '))
}


async function startBot() {
  if (isStarting) return
  isStarting = true
  pairingRequested = false

  const { state, saveCreds } = await useMultiFileAuthState('auth_info')
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    auth: state,
    browser: ['Mac OS', 'Chrome', '124.0.0'],
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000
  })

  sock.ev.on('creds.update', saveCreds)

  // Mensaje cuando alguien sale del grupo
  sock.ev.on('group-participants.update', async (update) => {
    try {
      if (!update || update.action !== 'remove') return
      const groupJid = update.id
      if (!groupJid || !groupJid.endsWith('@g.us')) return
      // Solo si el bot está activado en ese grupo
      if (!config.enabledGroups.has(groupJid)) return
      const left = update.participants || []
      for (const p of left) {
        // No anunciar si el que sale es el propio bot
        if (p === sock.user?.id || (sock.user?.id && p.startsWith(sock.user.id.split(':')[0]))) continue
        await sock.sendMessage(groupJid, {
          text: 'Un gay se ha ido por tener 0 iq 🥀'
        })
      }
    } catch (e) {
      console.error('group-participants.update:', e?.message || e)
    }
  })

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update

    if ((qr || connection === 'connecting') && !sock.authState.creds.registered && !pairingRequested) {
      pairingRequested = true
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(config.PHONE_NUMBER)
          console.log(`==> CODIGO DE VINCULACION: ${code}`)
        } catch (err) {
          console.error('Error pidiendo código:', err?.message || err)
        }
      }, 8000)
    }

    if (connection === 'close') {
      isStarting = false
      pairingRequested = false
      const statusCode = lastDisconnect?.error?.output?.statusCode
      console.log(`==> Conexión cerrada | código: ${statusCode || 'desconocido'}`)

      // Intento de aviso offline (puede fallar si ya no hay sesión)
      if (wasConnected && config.ANNOUNCE_OFFLINE && config.ANNOUNCE_JID) {
        try {
          await announce(sock, '🔴 *Bot desconectado / apagado*\nEl bot no está disponible por ahora.')
        } catch (_) {}
      }
      wasConnected = false

      if (statusCode === DisconnectReason.loggedOut || statusCode === 401) return
      setTimeout(startBot, 12000)
    } else if (connection === 'open') {
      isStarting = false
      console.log('==> Conectado a WhatsApp')
      if (config.ANNOUNCE_ONLINE && config.ANNOUNCE_JID) {
        const msg = wasConnected
          ? '🟢 *Bot de nuevo en línea*'
          : '🟢 *Bot conectado y listo*'
        setTimeout(() => announce(sock, msg), 1500)
      }
      wasConnected = true
    }
  })

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    try {
      // Cachear TODOS los mensajes con media del lote
      for (const m of messages || []) {
        if (m?.message && m?.key?.remoteJid) cacheMediaMessage(m)
      }

      const msg = messages?.[0]
      if (!msg?.message || !msg.key?.remoteJid) return

      const jid = msg.key.remoteJid
      const texto = extractText(msg.message)
      const args = texto.trim().split(/\s+/)
      const rawCmd = args[0] || ''
      // Tildes / mayúsculas → forma canónica (/casarse, /menu…)
      const cmd = rawCmd.startsWith('/')
        ? '/' + normalizeCmd(rawCmd.slice(1))
        : normalizeCmd(rawCmd)
      const user = senderJid(msg)

      const ownerHere = isOwner(msg, config.isOwnerNumber)

      // Privado desactivado
      if (!jid.endsWith('@g.us') && !config.PRIVATE_COMMANDS && !ownerHere) {
        if (cmd.startsWith('/')) {
          await sock.sendMessage(jid, { text: config.t('private_off') }, { quoted: msg })
        }
        return
      }

      // Grupos: por defecto APAGADO. Solo responde si está en enabledGroups.
      // El dueño siempre puede usar comandos (p. ej. /boton).
      // Nadie más recibe ni siquiera un aviso — silencio total.
      if (jid.endsWith('@g.us') && !config.enabledGroups.has(jid) && !ownerHere) {
        return
      }

      // Moderación (filtro + anti-spam) — antes de comandos
      if (jid.endsWith('@g.us') && !ownerHere) {
        const consumed = await processModeration(msg, sock, jid)
        if (consumed) return
      }

      // Comandos de moderación
      if (await handleModerationCommands(cmd, msg, sock, jid, args)) return

      // Cooldown comandos normales (no afecta owner en admin tools)
      const isStickerCmd = ['/s', '/sticker', '/vrit', '/s-a'].includes(cmd)
      if (cmd.startsWith('/') && !ownerHere) {
        const cd = checkCooldown(user, isStickerCmd ? 'sticker' : 'msg')
        if (!cd.ok) {
          await sock.sendMessage(jid, {
            text: config.t('cooldown_wait', { left: cd.left, tipo: cd.tipo })
          }, { quoted: msg })
          return
        }
      }

      // ---- Menús reestructurados ----
      if (cmd === '/menu' || cmd === '/help' || cmd === '/comandos' || cmd === '/menú') {
        await sock.sendMessage(jid, { text: await pythonMenu('main') }, { quoted: msg })
        return
      }

      if (cmd === '/menuglobal' || cmd === '/menu-global' || cmd === '/menúglobal' || cmd === '/globalmenu' || cmd === '/menug') {
        await sock.sendMessage(jid, { text: await pythonMenu('global') }, { quoted: msg })
        return
      }

      // Categorías (nombres legibles + alias antiguos)
      if (cmd === '/stickers' || cmd === '/m-stickers' || cmd === '/m-sticker' || cmd === '/m-media') {
        await sock.sendMessage(jid, { text: await pythonMenu('category', 'stickers') }, { quoted: msg })
        return
      }
      if (cmd === '/utilidad' || cmd === '/m-utilidad' || cmd === '/m-util' || cmd === '/m-ayuda') {
        await sock.sendMessage(jid, { text: await pythonMenu('category', 'utilidad') }, { quoted: msg })
        return
      }
      if (cmd === '/relaciones' || cmd === '/m-relaciones' || cmd === '/m-relacion' || cmd === '/m-pareja') {
        await sock.sendMessage(jid, { text: await pythonMenu('category', 'relaciones') }, { quoted: msg })
        return
      }
      if (cmd === '/juegos' || cmd === '/m-juegos' || cmd === '/m-juego' || cmd === '/m-games') {
        await sock.sendMessage(jid, { text: await pythonMenu('category', 'juegos') }, { quoted: msg })
        return
      }
      if (cmd === '/grupo' || cmd === '/m-grupos' || cmd === '/m-grupo' || cmd === '/m-group') {
        await sock.sendMessage(jid, { text: await pythonMenu('category', 'grupos') }, { quoted: msg })
        return
      }
      if (cmd === '/moderacion' || cmd === '/m-mod' || cmd === '/m-moderacion' || cmd === '/m-moderation') {
        await sock.sendMessage(jid, { text: await pythonMenu('category', 'mod') }, { quoted: msg })
        return
      }

      if (cmd === '/menuadmin' || cmd === '/menu-admin' || cmd === '/menúadmin' || cmd === '/adminmenu' || cmd === '/menua') {
        if (!isOwner(msg, config.isOwnerNumber)) {
          await sock.sendMessage(jid, { text: config.t('vip_only') }, { quoted: msg })
          return
        }
        await sock.sendMessage(jid, { text: buildAdminMenu() }, { quoted: msg })
        return
      }

      if (cmd === '/estado' || cmd === '/status' || cmd === '/onoff') {
        // Estado lo puede ver cualquiera (info pública del grupo)
        await sock.sendMessage(jid, { text: buildStatusMenu(jid) }, { quoted: msg })
        return
      }

      if (cmd === '/hola') {
        await sock.sendMessage(jid, {
          text: '¡Hola! 👋\nUsa */menu* para ver categorías o */menuglobal* para la lista completa de comandos.'
        }, { quoted: msg })
        return
      }

      // Easter egg
      if (cmd === '/grok' || texto.toLowerCase() === 'gracias grok') {
        await sock.sendMessage(jid, {
          text: '✨ *Grok was here*\nConstruido con ayuda de Grok (xAI).\nSigue creando, cracks. 🚀'
        }, { quoted: msg })
        return
      }

      if (cmd === '/creador') {
        await sock.sendMessage(jid, {
          text: `👑 *Creador del bot*\nNúmero configurado: *${config.OWNERS[0]}*\nPack: ${config.packName}\nAutor pack: ${config.packAuthor}\n\nBot Frezzer · v3.0.0`
        }, { quoted: msg })
        return
      }

      if (cmd === '/version' || cmd === '/ver' || cmd === '/changelog') {
        await sock.sendMessage(jid, {
          text: `📦 *Frezzer Bot · v3.0.0*

*v2.7.6*
• \`/s\`: detección de respuesta por stanzaId profundo (chat "Tú")
• \`/cut\` en video *conserva el audio*
• \`/pin\` y \`/stmp4\` marcados como _(beta)_

*v2.7.5*
• \`/s\` distingue respuesta vs comando suelto
• \`/pin\` Bing + DDG + Pinterest

*v2.7.4*
• \`/s\` suelto no usa última imagen · \`/stmp4\` fallback estático

*v2.7.3*
• Documentos en \`/s\` \`/s-a\` \`/cut\` · \`/stmp4\` reforzado

*v2.7.2*
• \`/stmp4\` reconstruido · documentos en \`/s\` y \`/s-a\`

*v2.7.0*
• \`/s-a <link>\` · \`/pin\` · menú · barras de progreso

*v2.3–v2.6 (resumen)*
• Cooldown por niveles · botoff/boton/grupos
• Traductor · ayuda · fun/insultos · modular

Usa \`/menu\` o \`/menuglobal\` para la lista completa.`
        }, { quoted: msg })
        return
      }

      // Mini bot de ayuda
      if (await handleHelp(cmd, msg, sock, jid, args, texto)) return
      if (await handleFun(cmd, msg, sock, jid, args, texto)) return

      // ---- Traductor ----
      if (cmd === '/traducir' || cmd === '/tr') {
        const from = (args[1] || '').toLowerCase()
        const to = (args[2] || '').toLowerCase()
        const phrase = args.slice(3).join(' ').trim()
        if (!from || !to || !phrase) {
          await sock.sendMessage(jid, {
            text: 'Uso: /traducir <de> <a> <texto>\nEj: /traducir es en hola mundo\nEj: /tr en es hello'
          }, { quoted: msg })
          return
        }
        await react(sock, msg, '⏳')
        try {
          const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(phrase)}&langpair=${from}|${to}`
          const res = await fetch(url)
          const data = await res.json()
          const out = data?.responseData?.translatedText
          if (!out) throw new Error('Sin respuesta')
          await sock.sendMessage(jid, {
            text: `🌐 *${from} → ${to}*\n${phrase}\n\n→ *${out}*`
          }, { quoted: msg })
          await react(sock, msg, '✅')
        } catch (e) {
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, { text: 'No pude traducir. Revisa códigos (es, en, pt, fr…).' }, { quoted: msg })
        }
        markCooldown(user, 'msg')
        return
      }

      // ---- Cooldown admin ----
      if (cmd === '/cooldown') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: 'Solo el dueño.' }, { quoted: msg })
          return
        }
        const n = parseInt(args[1], 10)
        if (![1, 2, 3, 4].includes(n)) {
          const cd = config.getCooldownConfig()
          await sock.sendMessage(jid, {
            text: `*Cooldown actual:* ${cd.label}\n\nNiveles:\n1 · Rápido (casi sin espera)\n2 · Normal\n3 · Estricto (1 en 1)\n4 · Máximo (tiempos altos, configurables)\n\nUso: /cooldown 1|2|3|4\nEn modo 4: /cdsticker 25  /cdmsg 7`
          }, { quoted: msg })
          return
        }
        config.COOLDOWN_MODE = n
          config.saveSettings()
        const cd = config.getCooldownConfig()
        await sock.sendMessage(jid, { text: `Cooldown → *${cd.label}*` }, { quoted: msg })
        return
      }

      if (cmd === '/cdsticker') {
        if (!ownerHere) return
        const s = parseInt(args[1], 10)
        if (!s || s < 5 || s > 120) {
          await sock.sendMessage(jid, { text: `Actual: ${config.CD_STICKER_SEC}s\nUso: /cdsticker <5-120>` }, { quoted: msg })
          return
        }
        config.CD_STICKER_SEC = s
        config.COOLDOWN_MODE = 4
          config.saveSettings()
        await sock.sendMessage(jid, { text: `Cooldown stickers: *${s}s* (modo 4)` }, { quoted: msg })
        return
      }

      if (cmd === '/cdmsg') {
        if (!ownerHere) return
        const s = parseInt(args[1], 10)
        if (!s || s < 2 || s > 60) {
          await sock.sendMessage(jid, { text: `Actual: ${config.CD_MSG_SEC}s\nUso: /cdmsg <2-60>` }, { quoted: msg })
          return
        }
        config.CD_MSG_SEC = s
        config.COOLDOWN_MODE = 4
          config.saveSettings()
        await sock.sendMessage(jid, { text: `Cooldown mensajes: *${s}s* (modo 4)` }, { quoted: msg })
        return
      }

      if (cmd === '/botoff') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: 'Solo el dueño.' }, { quoted: msg })
          return
        }
        if (!jid.endsWith('@g.us')) {
          await sock.sendMessage(jid, { text: 'Usa este comando *dentro del grupo* a desactivar.' }, { quoted: msg })
          return
        }
        config.enabledGroups.delete(jid)
        config.saveSettings()
        await sock.sendMessage(jid, { text: '🔴 Bot *desactivado* en este grupo.\n(/boton para reactivar)' }, { quoted: msg })
        return
      }

      if (cmd === '/boton') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: 'Solo el dueño.' }, { quoted: msg })
          return
        }
        if (!jid.endsWith('@g.us')) {
          await sock.sendMessage(jid, { text: 'Usa /boton dentro del grupo.' }, { quoted: msg })
          return
        }
        config.enabledGroups.add(jid)
        config.saveSettings()
        await sock.sendMessage(jid, { text: '🟢 Bot *activado* en este grupo.\n_En grupos nuevos el bot viene apagado por defecto._' }, { quoted: msg })
        return
      }

      if (cmd === '/grupos') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: 'Solo el dueño.' }, { quoted: msg })
          return
        }
        const list = [...config.enabledGroups]
        if (!list.length) {
          await sock.sendMessage(jid, {
            text: '📭 No hay grupos *activados*.\nEl bot está apagado en todos por defecto.\nEntra a un grupo y usa */boton*.'
          }, { quoted: msg })
          return
        }
        const lines = []
        for (let i = 0; i < list.length; i++) {
          const g = list[i]
          let name = g
          try {
            const meta = await sock.groupMetadata(g)
            name = meta?.subject || g
          } catch (_) {}
          lines.push(`${i + 1}. *${name}*`)
        }
        await sock.sendMessage(jid, {
          text: `*Grupos con bot ON (${list.length})*\n` + lines.join('\n')
        }, { quoted: msg })
        return
      }

      // ---- /NSFW + interruptores + /ph-loc + /v-ph-loc (solo dueño) ----
      if (cmd === '/nsfw') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: ownerOnlyDeny() }, { quoted: msg })
          return
        }
        await sock.sendMessage(jid, { text: buildNsfwMenu() }, { quoted: msg })
        return
      }

      if (cmd === '/ph_loc_sex' || cmd === '/ph-loc-sex' || cmd === '/sexo') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: ownerOnlyDeny() }, { quoted: msg })
          return
        }
        const arg = (args[1] || '').toLowerCase()
        if (arg === 'on' || arg === 'activar' || arg === '1') {
          config.SEXO_MODE = true
          config.saveSettings()
          await sock.sendMessage(jid, { text: '🔥 *ph_loc_sex ON*\nActos sexuales permitidos en /ph-loc y /v-ph-loc.' }, { quoted: msg })
          return
        }
        if (arg === 'off' || arg === 'desactivar' || arg === '0') {
          config.SEXO_MODE = false
          config.saveSettings()
          await sock.sendMessage(jid, { text: '🛡️ *ph_loc_sex OFF*\nSin actos sexuales. Si ph_loc_+18 está ON, solo desnudos/posando.' }, { quoted: msg })
          return
        }
        await sock.sendMessage(jid, {
          text: `ph_loc_sex: *${config.SEXO_MODE ? 'ON' : 'OFF'}*\nUso: /ph_loc_sex on | /ph_loc_sex off`
        }, { quoted: msg })
        return
      }

      if (cmd === '/ph_loc_+18' || cmd === '/ph_loc_18' || cmd === '/ph-loc-+18' || cmd === '/+18') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: ownerOnlyDeny() }, { quoted: msg })
          return
        }
        const arg = (args[1] || '').toLowerCase()
        if (arg === 'on' || arg === 'activar' || arg === '1') {
          config.PLUS18_MODE = true
          config.saveSettings()
          await sock.sendMessage(jid, {
            text: '🟧 *ph_loc_+18 ON*\nCon ph_loc_sex OFF: desnudos/posando permitidos.\nCon ph_loc_sex ON: búsqueda libre.'
          }, { quoted: msg })
          return
        }
        if (arg === 'off' || arg === 'desactivar' || arg === '0') {
          config.PLUS18_MODE = false
          config.saveSettings()
          await sock.sendMessage(jid, { text: '⬜ *ph_loc_+18 OFF*\nModo seguro si ph_loc_sex también está OFF.' }, { quoted: msg })
          return
        }
        await sock.sendMessage(jid, {
          text: `ph_loc_+18: *${config.PLUS18_MODE ? 'ON' : 'OFF'}*\nUso: /ph_loc_+18 on | /ph_loc_+18 off`
        }, { quoted: msg })
        return
      }

      if (cmd === '/privado') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: 'Solo el dueño.' }, { quoted: msg })
          return
        }
        const modo = (args[1] || '').toLowerCase()
        if (modo === 'on') {
          config.PRIVATE_COMMANDS = true
          config.saveSettings()
          await sock.sendMessage(jid, { text: 'Privado: *ON* (comandos permitidos)' }, { quoted: msg })
        } else if (modo === 'off') {
          config.PRIVATE_COMMANDS = false
          config.saveSettings()
          await sock.sendMessage(jid, { text: 'Privado: *OFF* (solo el dueño en DM)' }, { quoted: msg })
        } else {
          await sock.sendMessage(jid, {
            text: `Privado ahora: *${config.PRIVATE_COMMANDS ? 'ON' : 'OFF'}*\nUso: /privado on|off`
          }, { quoted: msg })
        }
        return
      }

      // Módulos
      if (await handleDeveloper(cmd, msg, sock, jid, args, texto)) return
      if (await handleVip(cmd, msg, sock, jid, args, texto)) return
      if (await handleGroups(cmd, msg, sock, jid, args)) return
      if (await handleRelationships(cmd, msg, sock, jid)) return
      if (await handleGames(cmd, msg, sock, jid, args, texto)) return

      // ---- Admin ----
      if (cmd === '/setpack') {
        const resto = texto.slice(8).trim()
        if (!resto) {
          await sock.sendMessage(jid, {
            text: `Pack: *${config.packName}*\nAutor: *${config.packAuthor}*\n\nUso: /setpack Nombre | Autor`
          }, { quoted: msg })
          return
        }
        const partes = resto.split('|').map(p => p.trim())
        if (partes[0]) config.packName = partes[0].slice(0, 32)
        if (partes[1]) config.packAuthor = partes[1].slice(0, 32)
        config.saveSettings()
        await sock.sendMessage(jid, {
          text: `Pack actualizado\n*${config.packName}* · ${config.packAuthor}`
        }, { quoted: msg })
        return
      }

      if (cmd === '/duracion') {
        await sock.sendMessage(jid, {
          text: `Duración actual: *${config.STICKER_DURATION}s* (máx ${config.STICKER_DURATION_MAX})`
        }, { quoted: msg })
        return
      }

      if (cmd === '/cmb-dur') {
        if (!isOwner(msg, config.isOwnerNumber)) {
          await sock.sendMessage(jid, { text: 'Solo admin.' }, { quoted: msg })
          return
        }
        const seg = parseFloat(args[1])
        if (isNaN(seg) || seg < 1 || seg > config.STICKER_DURATION_MAX) {
          await sock.sendMessage(jid, {
            text: `Uso: /cmb-dur <segundos>\nRango: 1–${config.STICKER_DURATION_MAX}`
          }, { quoted: msg })
          return
        }
        config.STICKER_DURATION = Math.min(config.STICKER_DURATION_MAX, Math.max(1, seg))
        config.saveSettings()
        await sock.sendMessage(jid, { text: `Duración: *${config.STICKER_DURATION}s*` }, { quoted: msg })
        return
      }

      if (cmd === '/limite') {
        if (!isOwner(msg, config.isOwnerNumber)) {
          await sock.sendMessage(jid, { text: 'Solo admin.' }, { quoted: msg })
          return
        }
        const modo = (args[1] || '').toLowerCase()
        if (modo === 'on') {
          config.LIMIT_ENABLED = true
          config.saveSettings()
          await sock.sendMessage(jid, { text: 'Límite *activado*.' }, { quoted: msg })
        } else if (modo === 'off') {
          config.LIMIT_ENABLED = false
          config.saveSettings()
          await sock.sendMessage(jid, { text: 'Límite *desactivado*.' }, { quoted: msg })
        } else {
          await sock.sendMessage(jid, {
            text: `Límite: *${config.LIMIT_ENABLED ? 'ON' : 'OFF'}*\nUso: /limite on | off`
          }, { quoted: msg })
        }
        return
      }

      if (cmd === '/setaviso') {
        if (!isOwner(msg, config.isOwnerNumber)) {
          await sock.sendMessage(jid, { text: 'Solo el dueño.' }, { quoted: msg })
          return
        }
        const dest = (args[1] || '').trim()
        if (!dest) {
          await sock.sendMessage(jid, {
            text: `Aviso actual: *${config.ANNOUNCE_JID || '(desactivado)'}*\n\nUso:\n/setaviso ${jid}\n/setaviso off`
          }, { quoted: msg })
          return
        }
        if (dest === 'off' || dest === '0') {
          config.ANNOUNCE_JID = ''
          config.saveSettings()
          await sock.sendMessage(jid, { text: 'Avisos desactivados.' }, { quoted: msg })
        } else {
          config.ANNOUNCE_JID = dest.includes('@') ? dest : `${dest}@s.whatsapp.net`
          config.saveSettings()
          await sock.sendMessage(jid, {
            text: `Avisos activados en:\n*${config.ANNOUNCE_JID}*\n\nTip: en este chat use:\n/setaviso ${jid}`
          }, { quoted: msg })
        }
        return
      }

      // ---- Stickers de texto: /wy-st (Write Your Sticker) ----
      if (cmd === '/vrit' || cmd === '/texto') {
        const content = args.slice(1).join(' ').trim()
        if (!content) {
          await sock.sendMessage(jid, {
            text: 'Escribe el texto después del comando.\nEjemplo: */vrit Hola mundo*\n\nFondo blanco · texto negro (estilo 67:0 / DejaVu Mono).'
          }, { quoted: msg })
          return
        }
        try {
          await withProgress(sock, jid, msg, '⏳ Creando sticker…', async (setProgress, isCancelled) => {
            setProgress(20)
            const raw = await createWhiteTextSticker(content)
            if (isCancelled()) throw new CancelError()
            setProgress(70)
            // Pack-id único para que no se auto-agregue tan fácil al paquete de stickers
            const sticker = await agregarExifText(raw)
            if (isCancelled()) throw new CancelError()
            setProgress(90)
            await sock.sendMessage(jid, { sticker }, { quoted: msg })
          }, 2500)
          await react(sock, msg, '✅')
        } catch (e) {
          if (e?.cancelled || e?.name === 'CancelError') {
            await react(sock, msg, '🛑')
            return
          }
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, { text: 'Error sticker texto: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }

      // ---- /qr — código QR útil (WiFi, enlaces, texto) ----
      if (cmd === '/qr') {
        const content = args.slice(1).join(' ').trim()
        if (!content) {
          await sock.sendMessage(jid, {
            text: 'Uso: */qr <texto o enlace>*\n\nEjemplos:\n• /qr https://wa.me/\n• /qr WIFI:S:MiRed;T:WPA;P:clave123;;\n• /qr Hola, soy un QR'
          }, { quoted: msg })
          return
        }
        try {
          await withProgress(sock, jid, msg, '⏳ Generando QR…', async (setProgress) => {
            setProgress(15)
            const encoded = encodeURIComponent(content.slice(0, 800))
            const url = `https://api.qrserver.com/v1/create-qr-code/?size=512x512&margin=12&data=${encoded}`
            setProgress(35)
            const res = await new Promise((resolve, reject) => {
              const https = require('https')
              https.get(url, (r) => {
                const chunks = []
                r.on('data', c => chunks.push(c))
                r.on('end', () => resolve(Buffer.concat(chunks)))
                r.on('error', reject)
              }).on('error', reject)
            })
            if (!res || res.length < 100) throw new Error('No se pudo generar el QR')
            setProgress(60)
            const stickerBuffer = await crearSticker(res, false)
            setProgress(85)
            const finalSticker = await agregarExif(stickerBuffer, false)
            setProgress(95)
            await sock.sendMessage(jid, { sticker: finalSticker }, { quoted: msg })
            markCooldown(user, 'sticker')
          }, 4000)
          await react(sock, msg, '✅')
        } catch (e) {
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, { text: 'Error /qr: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }

      // ---- /revelar — abrir imagen/audio de una sola vista ----
      if (cmd === '/revelar' || cmd === '/reveal' || cmd === '/ver') {
        await react(sock, msg, '⏳')
        try {
          const checkViewOnce = (raw) => {
            if (!raw) return false
            const m = raw.message || raw
            return !!(
              m.viewOnceMessage ||
              m.viewOnceMessageV2 ||
              m.viewOnceMessageV2Extension ||
              m.ephemeralMessage?.message?.viewOnceMessage ||
              m.ephemeralMessage?.message?.viewOnceMessageV2
            )
          }

          const peel = (raw) => {
            let curr = raw
            for (let i = 0; i < 10 && curr; i++) {
              if (curr.ephemeralMessage?.message) curr = curr.ephemeralMessage.message
              else if (curr.viewOnceMessage?.message) curr = curr.viewOnceMessage.message
              else if (curr.viewOnceMessageV2?.message) curr = curr.viewOnceMessageV2.message
              else if (curr.viewOnceMessageV2Extension?.message) curr = curr.viewOnceMessageV2Extension.message
              else if (curr.documentWithCaptionMessage?.message) curr = curr.documentWithCaptionMessage.message
              else break
            }
            return curr
          }

          const ctx =
            msg.message?.extendedTextMessage?.contextInfo ||
            msg.message?.imageMessage?.contextInfo ||
            msg.message?.videoMessage?.contextInfo ||
            null

          let quotedRaw = ctx?.quotedMessage || null
          let quotedInner = null
          let target = null
          let wasViewOnce = false

          if (quotedRaw) {
            wasViewOnce = checkViewOnce(quotedRaw)
            quotedInner = peel(quotedRaw)
            target = {
              key: {
                remoteJid: msg.key.remoteJid,
                id: ctx.stanzaId,
                fromMe: false,
                participant: ctx.participant || msg.key.participant
              },
              message: quotedInner
            }
          } else {
            const extracted = extractMediaTarget(msg)
            if (extracted.target && extracted.quotedInner) {
              target = extracted.target
              quotedInner = extracted.quotedInner
              wasViewOnce = true
            }
          }

          // Preferir el mensaje original de la caché (tiene mediaKey completo)
          const sid = ctx?.stanzaId || target?.key?.id
          if (sid) {
            const cached = getCachedMedia(jid, sid)
            if (cached) {
              wasViewOnce = wasViewOnce || checkViewOnce(cached.message)
              quotedInner = peel(cached.message) || unwrapMessage(cached.message) || cached.message
              target = cached
            }
          }

          if (!target || !quotedInner) {
            await react(sock, msg, '❌')
            await sock.sendMessage(jid, {
              text: 'Responde a una *imagen, video o audio de una sola vista* con /revelar\n(El bot debe haber recibido ese mensaje; no abras la foto antes de responder.)'
            }, { quoted: msg })
            return
          }

          const isImage = Boolean(quotedInner.imageMessage)
          const isVideo = Boolean(quotedInner.videoMessage)
          const isAudio = Boolean(quotedInner.audioMessage)

          if (!isImage && !isVideo && !isAudio) {
            await react(sock, msg, '❌')
            await sock.sendMessage(jid, {
              text: 'El mensaje citado no es imagen, video ni audio.\nResponde a uno de *una sola vista* con /revelar'
            }, { quoted: msg })
            return
          }

          const buffer = await downloadMediaSafe(sock, target, quotedInner)
          if (!buffer || buffer.length < 50) {
            throw new Error('No se pudo descargar el contenido (puede haber expirado).')
          }

          if (isImage) {
            await sock.sendMessage(jid, {
              image: buffer,
              caption: wasViewOnce ? '🔓 Imagen de una sola vista revelada' : 'Imagen revelada'
            }, { quoted: msg })
          } else if (isVideo) {
            await sock.sendMessage(jid, {
              video: buffer,
              caption: wasViewOnce ? '🔓 Video de una sola vista revelado' : 'Video revelado'
            }, { quoted: msg })
          } else if (isAudio) {
            await sock.sendMessage(jid, {
              audio: buffer,
              mimetype: quotedInner.audioMessage?.mimetype || 'audio/ogg; codecs=opus',
              ptt: Boolean(quotedInner.audioMessage?.ptt)
            }, { quoted: msg })
            await sock.sendMessage(jid, {
              text: wasViewOnce ? '🔓 Audio de una sola vista revelado' : 'Audio revelado'
            }, { quoted: msg })
          }

          markCooldown(user, 'msg')
          await react(sock, msg, '✅')
        } catch (e) {
          console.error('Error /revelar:', e)
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, {
            text: 'No pude revelar ese mensaje.\n' + (e.message || '') +
              '\nAsegúrate de *responder* al mensaje de una sola vista antes de que expire.'
          }, { quoted: msg })
        }
        return
      }

      // ---- /cut ---- 
      if (cmd === '/cut') {
        try {
          let { target, quotedInner } = resolveQuotedMedia(msg, jid)
          if (!target || !quotedInner) {
            await react(sock, msg, '❌')
            await sock.sendMessage(jid, {
              text: 'Responde a una *imagen*, *video* o *archivo* (documento) con /cut\n' +
                    'También puedes enviar el media con `/cut` en el caption.'
            }, { quoted: msg })
            return
          }

          const doc = quotedInner.documentMessage
          const isVideo = Boolean(
            quotedInner.videoMessage ||
            isDocVideo(doc)
          )
          const isImage = Boolean(
            quotedInner.imageMessage ||
            quotedInner.stickerMessage ||
            isDocImage(doc)
          )
          if (!isVideo && !isImage) {
            await react(sock, msg, '❌')
            await sock.sendMessage(jid, {
              text: 'Ese archivo no parece imagen o video.\nUsa una imagen, video o documento de imagen/video.'
            }, { quoted: msg })
            return
          }

          await withProgress(sock, jid, msg, '⏳ Creando recorte 1:1…', async (setProgress) => {
            setProgress(20)
            const buffer = await downloadMediaSafe(sock, target, quotedInner)
            setProgress(50)

            const out = await recortarCuadrado(buffer, isVideo)
            setProgress(85)

            if (isVideo) {
              await sock.sendMessage(jid, { video: out, caption: 'Recorte 1:1' }, { quoted: msg })
            } else {
              await sock.sendMessage(jid, { image: out, caption: 'Recorte 1:1' }, { quoted: msg })
            }
          }, isVideo ? 7000 : 3500)

          markCooldown(user, 'msg')
          await react(sock, msg, '✅')
        } catch (e) {
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, { text: 'Error /cut: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }


      // ---- /stimg ----
      if (cmd === '/stimg') {
        await react(sock, msg, '⏳')
        try {
          let { target, quotedInner } = resolveQuotedMedia(msg, jid)
          if (!target || !quotedInner?.stickerMessage) {
            await react(sock, msg, '❌')
            await sock.sendMessage(jid, { text: 'Responde a un *sticker* con /stimg' }, { quoted: msg })
            return
          }
          const buffer = await downloadMediaSafe(sock, target, quotedInner)
          const png = await stickerToImage(buffer)
          await sock.sendMessage(jid, { image: png, caption: 'Sticker → imagen' }, { quoted: msg })
          await react(sock, msg, '✅')
        } catch (e) {
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, { text: 'Error /stimg: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }

      // ---- /stmp4 ----
      if (cmd === '/stmp4') {
        try {
          let { target, quotedInner } = resolveQuotedMedia(msg, jid)
          if (!target || !quotedInner?.stickerMessage) {
            await sock.sendMessage(jid, {
              text: 'Responde a un *sticker* con /stmp4 _(beta)_\n' +
                    '(No convierte la última imagen del chat si no respondes a un sticker.)'
            }, { quoted: msg })
            return
          }
          await withProgress(sock, jid, msg, 'Convirtiendo sticker → MP4… (beta)', async (setProgress) => {
            setProgress(12)
            const buffer = await downloadMediaSafe(sock, target, quotedInner)
            if (!buffer || buffer.length < 50) throw new Error('No se pudo descargar el sticker.')
            setProgress(30)
            let audioBuffer = null
            const msgId = target.key?.id
            if (msgId && soundStickerAudios.has(msgId)) {
              audioBuffer = soundStickerAudios.get(msgId).buffer
            }
            setProgress(45)
            let mp4 = null
            let usedFallback = false
            try {
              mp4 = await stickerToMp4(buffer, audioBuffer)
            } catch (e1) {
              // Fallback: PNG estático → video corto
              usedFallback = true
              setProgress(55)
              const png = await stickerToImage(buffer)
              const entrada = tempPath('stf', '.png')
              const salida = tempPath('stfo', '.mp4')
              fs.writeFileSync(entrada, png)
              try {
                const args = [
                  '-y', '-loop', '1', '-i', entrada, '-t', '2',
                  '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
                  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
                  '-r', '8', '-an', '-movflags', '+faststart', salida
                ]
                await runFfmpeg(args, 30000)
                if (!fs.existsSync(salida) || fs.statSync(salida).size < 500) {
                  throw e1
                }
                mp4 = fs.readFileSync(salida)
              } finally {
                safeUnlink(entrada, salida)
              }
            }
            setProgress(90)
            await sock.sendMessage(jid, {
              video: mp4,
              caption: audioBuffer
                ? 'Sticker → MP4 (con audio)'
                : (usedFallback ? 'Sticker → MP4 (frame estático)' : 'Sticker → MP4')
            }, { quoted: msg })
            setProgress(100)
          }, 15000)
        } catch (e) {
          await sock.sendMessage(jid, { text: '❌ Error /stmp4: ' + (e.message || 'No se pudo convertir el sticker.') + '\n\nComprueba en Termux: ffmpeg -version' }, { quoted: msg })
        }
        return
      }

      // ---- /vd ----
      if (cmd === '/vd') {
        const urlMatch = texto.match(/https?:\/\/[^\s]+/i)
        if (!urlMatch) {
          await sock.sendMessage(jid, {
            text: 'Uso: /vd <link>\nYouTube, TikTok, X, Instagram, Pinterest…'
          }, { quoted: msg })
          return
        }
        try {
          await withProgress(sock, jid, msg, 'Descargando…', async (setProgress) => {
            setProgress(10)
            const dl = await downloadFromUrl(urlMatch[0])
            setProgress(75)
            if (dl.buffer.length > 16 * 1024 * 1024) {
              throw new Error('Archivo >16MB.')
            }
            if (dl.isVideo) {
              await sock.sendMessage(jid, { video: dl.buffer, caption: config.t('vd_ok') }, { quoted: msg })
            } else {
              await sock.sendMessage(jid, { image: dl.buffer, caption: config.t('vd_ok') }, { quoted: msg })
            }
            setProgress(100)
          }, 20000)
        } catch (e) {
          await sock.sendMessage(jid, { text: e.message || config.t('vd_fail') }, { quoted: msg })
        }
        return
      }

      // ---- /s ----
      if (cmd === '/s' || cmd === '/sticker') {
        const urlMatch = texto.match(/https?:\/\/[^\s]+/i)
        const limit = checkLimit(jid)
        if (!limit.ok) {
          await sock.sendMessage(jid, { text: config.t('limit_reached', { left: limit.left }) }, { quoted: msg })
          return
        }
        try {
          let estimatedMs = 4500
          if (urlMatch) {
            estimatedMs = 14000
          } else {
            const { target, quotedInner } = extractMediaTarget(msg)
            if (target && quotedInner) {
              estimatedMs = quotedInner.videoMessage ? 11000 : 3000
            }
          }

          await withProgress(sock, jid, msg, '⏳ Creando sticker…', async (setProgress, isCancelled) => {
            let buffer, isAnimated = false
            setProgress(8)
            if (urlMatch) {
              setProgress(15)
              const dl = await downloadFromUrl(urlMatch[0])
              if (isCancelled()) throw new CancelError()
              buffer = dl.buffer
              isAnimated = dl.isVideo
              setProgress(40)
            } else {
              let { target, quotedInner, replied, sid } = resolveQuotedMedia(msg, jid)

              // Si no hay media en el mensaje/respuesta, usar el último medio del chat
              if (!target || !quotedInner) {
                const last = getLastMedia(jid)
                if (last) {
                  target = last
                  quotedInner = unwrapMessage(last.message) || last.message
                }
              }

              if (!target || !quotedInner) {
                try {
                  console.error('[ /s ] sin medio. keys=', Object.keys(msg.message || {}))
                  console.error('[ /s ] replied=', replied, 'sid=', sid)
                } catch (_) {}
                throw new Error(
                  'No hay imagen/video.\n' +
                  '• *Responde* a una imagen/video con `/s`\n' +
                  '• O envía el media con `/s` en el caption\n' +
                  '• O usa `/s <link>`'
                )
              }
              const doc = quotedInner.documentMessage
              const docIsVideo = isDocVideo(doc)
              const docIsImage = isDocImage(doc)
              isAnimated = Boolean(
                quotedInner.videoMessage ||
                quotedInner.gifPlayback ||
                docIsVideo
              )
              if (!quotedInner.imageMessage && !quotedInner.videoMessage &&
                  !quotedInner.stickerMessage && !docIsVideo && !docIsImage) {
                throw new Error(
                  'Ese archivo no parece imagen o video.\n' +
                  'Envía un archivo de imagen/video o usa /s <link>.'
                )
              }
              setProgress(18)
              buffer = await downloadMediaSafe(sock, target, quotedInner)
              if (isCancelled()) throw new CancelError()
              setProgress(42)
            }
            if (!buffer || buffer.length < 100) {
              throw new Error('Archivo vacío o no se pudo descargar el medio.')
            }
            setProgress(55)
            const stickerBuffer = await crearSticker(buffer, isAnimated)
            if (isCancelled()) throw new CancelError()
            setProgress(82)
            const finalSticker = await agregarExif(stickerBuffer, false)
            if (isCancelled()) throw new CancelError()
            setProgress(92)
            await sock.sendMessage(jid, { sticker: finalSticker }, { quoted: msg })
            markCooldown(user, 'sticker')
          }, estimatedMs)
          await react(sock, msg, '✅')
        } catch (e) {
          if (e?.cancelled || e?.name === 'CancelError') {
            await react(sock, msg, '🛑')
            return
          }
          console.error('Error /s:', e)
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, {
            text: config.t('sticker_fail') + '\n' + (e.message || '')
          }, { quoted: msg })
        }
        return
      }

      // ---- /toimg ----
      if (cmd === '/toimg') {
        await react(sock, msg, '⏳')
        try {
          const { target, quotedInner } = extractMediaTarget(msg)
          if (!target || !quotedInner) {
            await react(sock, msg, '❌')
            await sock.sendMessage(jid, { text: 'Responde a un sticker o imagen con /toimg' }, { quoted: msg })
            return
          }
          const buffer = await downloadMediaSafe(sock, target, quotedInner)
          let out = buffer
          if (quotedInner.stickerMessage) out = await stickerToImage(buffer)
          await sock.sendMessage(jid, { image: out, caption: '→ imagen' }, { quoted: msg })
          markCooldown(user, 'msg')
          await react(sock, msg, '✅')
        } catch (e) {
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, { text: 'Error /toimg: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }

      // ---- /tovideo ----
      if (cmd === '/tovideo') {
        await react(sock, msg, '⏳')
        try {
          let { target, quotedInner } = resolveQuotedMedia(msg, jid)
          if (!target || !quotedInner?.stickerMessage) {
            await react(sock, msg, '❌')
            await sock.sendMessage(jid, { text: 'Responde a un *sticker animado* con /tovideo' }, { quoted: msg })
            return
          }
          const buffer = await downloadMediaSafe(sock, target, quotedInner)
          const mp4 = await stickerToMp4(buffer, null)
          await sock.sendMessage(jid, { video: mp4, caption: 'Sticker → video' }, { quoted: msg })
          markCooldown(user, 'msg')
          await react(sock, msg, '✅')
        } catch (e) {
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, { text: 'Error /tovideo: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }



      // ---- /pin  búsqueda de imágenes ----
      if (cmd === '/pin') {
        const lim = imgLimitsFor(ownerHere)
        const qParts = args.slice(1)
        let num = Math.min(3, lim.perMsg)
        if (qParts.length && /^\d+$/.test(qParts[qParts.length - 1])) {
          num = Math.max(1, Math.min(lim.perMsg, parseInt(qParts.pop(), 10)))
        }
        const rawQuery = qParts.join(' ').trim()
        if (!rawQuery) {
          await sock.sendMessage(jid, {
            text: 'Uso: /pin <texto> [cantidad] _(beta)_\nEj: /pin gatos 3\nMáx ' + lim.perMsg + ' por mensaje.\nLímite diario: ' + lim.daily + ' (/pin + /ph-loc).'
          }, { quoted: msg })
          return
        }
        // /pin público: siempre modo seguro (sin NSFW)
        const query = (rawQuery).trim().slice(0, 180)
        const ukey = imgUsageKey(msg, jid)
        const quota = reserveImgQuota(ukey, num, ownerHere)
        if (!quota.ok) {
          await sock.sendMessage(jid, {
            text: '⛔ Se ha alcanzado el límite, inténtalo después de: *' + quota.hours + ' hora(s)*.\nLímite diario: ' + quota.daily + ' imágenes (/pin + /ph-loc).'
          }, { quoted: msg })
          return
        }
        if (quota.allowed < num) {
          num = quota.allowed
          await sock.sendMessage(jid, {
            text: '⚠️ Cupo diario restante: *' + quota.left + '*. Enviaré ' + num + ' imagen(es).'
          }, { quoted: msg })
        }
        let sent = 0
        try {
          await withProgress(sock, jid, msg, `Buscando "${query}"… (beta)`, async (setProgress) => {
            setProgress(10)
            const urls = await searchPinImages(query, num)
            setProgress(35)
            if (!urls.length) {
              throw new Error(`No encontré imágenes para *${query}*.\nPrueba otra palabra o más general.`)
            }
            let i = 0
            const maxTry = Math.min(num, urls.length)
            for (const u of urls.slice(0, maxTry + 4)) {
              if (sent >= num) break
              i++
              try {
                const res = await fetch(u, {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                    Referer: 'https://commons.wikimedia.org/'
                  },
                  signal: AbortSignal.timeout(18000),
                  redirect: 'follow'
                })
                if (!res.ok) continue
                const ct = (res.headers.get('content-type') || '').toLowerCase()
                if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) continue
                const ab = await res.arrayBuffer()
                const buf = Buffer.from(ab)
                if (buf.length < 800) continue
                // Evitar HTML de error disfrazado de imagen
                const head = buf.slice(0, 20).toString('utf8')
                if (/<!DOCTYPE|<html/i.test(head)) continue
                sent++
                markImageUrlSent(u)
                await sock.sendMessage(jid, {
                  image: buf,
                  caption: `📌 ${query} (${sent}/${num})`
                }, { quoted: msg })
              } catch (_) {}
              setProgress(35 + Math.round(60 * Math.min(sent, num) / num))
            }
            setProgress(100)
            if (sent === 0) {
              throw new Error(
                `Encontré enlaces pero no pude descargar ninguna imagen para *${query}*.\n` +
                'Prueba otra palabra o más genérica (ej: gato, paisaje, anime).'
              )
            }
          }, 35000)
          if (sent > 0) commitImgQuota(ukey, sent)
        } catch (e) {
          if (sent > 0) commitImgQuota(ukey, sent)
          await sock.sendMessage(jid, {
            text: e.message || `No encontré resultados para *${query}*.`
          }, { quoted: msg })
        }
        return
      }


      // ---- /ph-loc  búsqueda imágenes (solo dueño, respeta /sexo y /+18) ----
      if (cmd === '/ph-loc' || cmd === '/phloc') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: ownerOnlyDeny() }, { quoted: msg })
          return
        }
        const lim = imgLimitsFor(true)
        const qParts = args.slice(1)
        let num = IMG_PER_MSG_OWNER // dueño: 5 por defecto
        if (qParts.length && /^\d+$/.test(qParts[qParts.length - 1])) {
          num = Math.max(1, Math.min(IMG_PER_MSG_OWNER, parseInt(qParts.pop(), 10)))
        }
        const rawQuery = qParts.join(' ').trim()
        if (!rawQuery) {
          await sock.sendMessage(jid, {
            text: 'Uso: /ph-loc <texto largo> [cantidad]\nEj: /ph-loc chica rubia posando de espalda 5\nMáx ' + IMG_PER_MSG_OWNER + '/msg · ' + lim.daily + '/día'
          }, { quoted: msg })
          return
        }
        if (rawQuery.split(/\s+/).length < 2 && rawQuery.length < 8) {
          await sock.sendMessage(jid, {
            text: 'Usa una frase más completa (mín. 2 palabras).\nEj: /ph-loc chicas desnudas posando playa'
          }, { quoted: msg })
          return
        }
        const { query, mode } = buildImageQuery(rawQuery)
        const ukey = imgUsageKey(msg, jid)
        const quota = reserveImgQuota(ukey, num, true)
        if (!quota.ok) {
          await sock.sendMessage(jid, {
            text: '⛔ Se ha alcanzado el límite, inténtalo después de: *' + quota.hours + ' hora(s)*.'
          }, { quoted: msg })
          return
        }
        if (quota.allowed < num) num = quota.allowed
        let sent = 0
        try {
          await withProgress(sock, jid, msg, `ph-loc [${mode}]…`, async (setProgress) => {
            setProgress(10)
            // Preferir Google+Bing stack (searchGoogleImages) para ph-loc
            let urls = await searchGoogleImages(query, num)
            if (!urls.length) urls = await searchPinImages(query, num)
            setProgress(30)
            if (!urls.length) {
              throw new Error('Sin resultados. Prueba una frase más larga o distinta.')
            }
            for (const u of urls) {
              if (sent >= num) break
              try {
                const res = await fetch(u, {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                    Referer: 'https://www.xvideos.com/'
                  },
                  signal: AbortSignal.timeout(20000),
                  redirect: 'follow'
                })
                if (!res.ok) continue
                const ct = (res.headers.get('content-type') || '').toLowerCase()
                if (ct && ct.includes('text/html')) continue
                const ab = await res.arrayBuffer()
                const buf = Buffer.from(ab)
                if (buf.length < 500) continue
                const head = buf.slice(0, 24).toString('utf8')
                if (/<!DOCTYPE|<html|<head/i.test(head)) continue
                const isImg =
                  (buf[0] === 0xff && buf[1] === 0xd8) ||
                  (buf[0] === 0x89 && buf[1] === 0x50) ||
                  (buf[0] === 0x47 && buf[1] === 0x49) ||
                  (buf.toString('utf8', 0, 4) === 'RIFF' && buf.toString('utf8', 8, 12) === 'WEBP')
                if (!isImg && buf.length < 2000) continue
                sent++
                markImageUrlSent(u)
                await sock.sendMessage(jid, {
                  image: buf,
                  caption: `🟧 ${rawQuery} (${sent}/${num})`
                }, { quoted: msg })
              } catch (_) {}
              setProgress(30 + Math.round(65 * Math.min(sent, num) / num))
            }
            setProgress(100)
            if (sent === 0) {
              throw new Error('Encontré enlaces pero no pude descargar imágenes. Repite con otra frase.')
            }
          }, 45000)
          if (sent > 0) commitImgQuota(ukey, sent)
        } catch (e) {
          if (sent > 0) commitImgQuota(ukey, sent)
          await sock.sendMessage(jid, { text: e.message || 'Error en /ph-loc' }, { quoted: msg })
        }
        return
      }

      // ---- /v-ph-loc  videos (miniatura + link, solo dueño) ----
      if (cmd === '/v-ph-loc' || cmd === '/vphloc') {
        if (!ownerHere) {
          await sock.sendMessage(jid, { text: ownerOnlyDeny() }, { quoted: msg })
          return
        }
        const lim = imgLimitsFor(true)
        const qParts = args.slice(1)
        let num = IMG_PER_MSG_OWNER
        if (qParts.length && /^\d+$/.test(qParts[qParts.length - 1])) {
          num = Math.max(1, Math.min(IMG_PER_MSG_OWNER, parseInt(qParts.pop(), 10)))
        }
        const rawQuery = qParts.join(' ').trim()
        if (!rawQuery) {
          await sock.sendMessage(jid, {
            text: 'Uso: /v-ph-loc <texto> [cantidad]\nEj: /v-ph-loc amateur couple 2\nEnvía miniatura + link. Descarga con /vd <link> si quieres.'
          }, { quoted: msg })
          return
        }
        if (rawQuery.split(/\s+/).length < 2 && rawQuery.length < 8) {
          await sock.sendMessage(jid, {
            text: 'Usa una frase más completa (mín. 2 palabras).'
          }, { quoted: msg })
          return
        }
        const { query, mode } = buildImageQuery(rawQuery)
        const ukey = imgUsageKey(msg, jid)
        const quota = reserveImgQuota(ukey, num, true)
        if (!quota.ok) {
          await sock.sendMessage(jid, {
            text: '⛔ Se ha alcanzado el límite, inténtalo después de: *' + quota.hours + ' hora(s)*.'
          }, { quoted: msg })
          return
        }
        if (quota.allowed < num) num = quota.allowed
        let sent = 0
        try {
          await withProgress(sock, jid, msg, `v-ph-loc [${mode}]…`, async (setProgress) => {
            setProgress(12)
            // Búsqueda puede tardar: ir subiendo progreso mientras corre
            let tick = 12
            const prog = setInterval(() => {
              tick = Math.min(55, tick + 4)
              try { setProgress(tick) } catch (_) {}
            }, 900)
            let vids = []
            try {
              vids = await searchVideoResults(query, num)
            } finally {
              clearInterval(prog)
            }
            setProgress(60)
            if (!vids.length) {
              throw new Error('Sin videos. Prueba otra frase más larga.')
            }
            for (const v of vids) {
              if (sent >= num) break
              try {
                let thumbBuf = null
                if (v.thumb) {
                  try {
                    const tr = await fetch(v.thumb, {
                      headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                        Referer: 'https://www.xvideos.com/'
                      },
                      signal: AbortSignal.timeout(12000)
                    })
                    if (tr.ok) {
                      const tb = Buffer.from(await tr.arrayBuffer())
                      if (tb.length > 500 && !/<html/i.test(tb.slice(0, 20).toString('utf8'))) {
                        thumbBuf = tb
                      }
                    }
                  } catch (_) {}
                }
                const caption =
                  `🎬 ${v.title || rawQuery}\n` +
                  `${v.url}\n` +
                  `_Si quieres descargarlo: /vd ${v.url}_`
                if (thumbBuf) {
                  await sock.sendMessage(jid, { image: thumbBuf, caption }, { quoted: msg })
                } else {
                  await sock.sendMessage(jid, { text: caption }, { quoted: msg })
                }
                sent++
                markImageUrlSent(v.url)
              } catch (_) {}
              setProgress(40 + Math.round(55 * Math.min(sent, num) / num))
            }
            setProgress(100)
            if (sent === 0) throw new Error('No pude enviar resultados de video.')
          }, 45000)
          if (sent > 0) commitImgQuota(ukey, sent)
        } catch (e) {
          if (sent > 0) commitImgQuota(ukey, sent)
          await sock.sendMessage(jid, { text: e.message || 'Error en /v-ph-loc' }, { quoted: msg })
        }
        return
      }

      // ---- /s-a  sticker animado CON audio (video o link) ----
      if (cmd === '/s-a') {
        const limit = checkLimit(jid)
        if (!limit.ok) {
          await sock.sendMessage(jid, { text: config.t('limit_reached', { left: limit.left }) }, { quoted: msg })
          return
        }
        const urlMatch = texto.match(/https?:\/\/[^\s]+/i)
        try {
          await withProgress(sock, jid, msg, 'Creando sticker con audio…', async (setProgress, isCancelled) => {
            setProgress(8)
            let buffer = null

            if (urlMatch) {
              setProgress(15)
              const dl = await downloadFromUrl(urlMatch[0])
              if (isCancelled()) throw new CancelError()
              if (!dl.isVideo && !dl.isImage) {
                // intentar como video de todos modos
              }
              if (!dl.isVideo) {
                throw new Error('El enlace no devolvió un video. Prueba TikTok, Facebook o un pin de video.')
              }
              buffer = dl.buffer
              setProgress(40)
            } else {
              let { target, quotedInner, replied, sid } = resolveQuotedMedia(msg, jid)

              // Si es respuesta y falta el media, usar último medio del chat
              if ((!target || !quotedInner) && (replied || isReplyMessage(msg) || findStanzaIdDeep(msg))) {
                const last = getLastMedia(jid)
                if (last) {
                  target = last
                  quotedInner = unwrapMessage(last.message) || last.message
                }
              }

              const isVid = !!(quotedInner && (
                quotedInner.videoMessage ||
                isDocVideo(quotedInner.documentMessage)
              ))

              if (!target || !quotedInner || !isVid) {
                try {
                  console.error('[ /s-a ] replied=', replied, 'sid=', sid, 'deepSid=', findStanzaIdDeep(msg))
                } catch (_) {}
                throw new Error(
                  '*/s-a* necesita un *video* con audio.\n' +
                  '• *Mantén presionado* el video → *Responder* → `/s-a`\n' +
                  '• `/s-a <link>` (TikTok, Facebook, Pinterest…)\n' +
                  '• O envía el video con `/s-a` en el caption\n' +
                  '_Escribir solo /s-a (sin responder) no usa el último video._'
                )
              }
              setProgress(25)
              buffer = await downloadMediaSafe(sock, target, quotedInner)
              if (isCancelled()) throw new CancelError()
              setProgress(40)
            }

            if (!buffer || buffer.length < 100) throw new Error('No pude obtener el video.')

            const maxSec = config.STICKER_DURATION
            setProgress(50)
            const [sound, webpRaw] = await Promise.all([
              extractAudioFromVideo(buffer, maxSec),
              crearSticker(buffer, true)
            ])
            if (isCancelled()) throw new CancelError()
            setProgress(80)
            const sticker = await agregarExif(webpRaw, true)
            if (isCancelled()) throw new CancelError()
            setProgress(90)

            if (sound && sound.audio) {
              await sendSoundSticker(sock, jid, {
                sticker,
                audio: sound.audio,
                seconds: sound.seconds
              }, { quoted: msg })
            } else {
              await sock.sendMessage(jid, { sticker }, { quoted: msg })
              await sock.sendMessage(jid, {
                text: 'ⓘ Sin pista de audio usable. Sticker animado normal.'
              }, { quoted: msg })
            }
            setProgress(100)
          }, urlMatch ? 18000 : 12000)
        } catch (e) {
          if (e?.cancelled || e?.name === 'CancelError') return
          // sigue el catch original abajo si existe
          await sock.sendMessage(jid, { text: 'Error /s-a: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }

      // ---- /vdmp3  video → mp3 ----
      if (cmd === '/vdmp3' || cmd === '/tomp3' || cmd === '/mp3') {
        try {
          await withProgress(sock, jid, msg, '⏳ Extrayendo audio…', async (setProgress) => {
            setProgress(10)
            let { target, quotedInner } = extractMediaTarget(msg)
            if (!target || !quotedInner) {
              const ctx = getReplyContext(msg)
              const sid = ctx?.stanzaId
              if (sid) {
                const cached = getCachedMedia(jid, sid)
                if (cached) {
                  quotedInner = unwrapMessage(cached.message) || cached.message
                  target = cached
                }
              }
            }
            if (!target || !quotedInner) {
              const last = getLastMedia(jid)
              if (last) {
                quotedInner = unwrapMessage(last.message) || last.message
                target = last
              }
            }
            if (!target || !quotedInner || !(quotedInner.videoMessage || quotedInner.audioMessage || quotedInner.documentMessage)) {
              throw new Error(
                '*/vdmp3* convierte video (o audio) a MP3.\n' +
                'Responde a un *video* con `/vdmp3`.'
              )
            }
            setProgress(30)
            const buffer = await downloadMediaMessage(target, 'buffer', {}, {
              logger: pino({ level: 'silent' }),
              reuploadRequest: sock.updateMediaMessage
            })
            if (!buffer || buffer.length < 100) throw new Error('No pude descargar el archivo.')
            setProgress(55)
            const mp3 = await videoToMp3(buffer)
            setProgress(85)
            await sock.sendMessage(jid, {
              audio: mp3,
              mimetype: 'audio/mpeg',
              fileName: 'audio.mp3',
              ptt: false
            }, { quoted: msg })
            setProgress(100)
          })
        } catch (e) {
          await sock.sendMessage(jid, { text: 'Error /vdmp3: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }

      // ---- /limpiar (borrar mensajes del bot / chat) ----
      if (cmd === '/limpiar') {
        if (!ownerHere && jid.endsWith('@g.us')) {
          // en grupo: solo dueño o admin del grupo
          try {
            const meta = await sock.groupMetadata(jid)
            const p = meta.participants?.find(x => (x.id === user || x.id === msg.key.participant))
            if (!p || (p.admin !== 'admin' && p.admin !== 'superadmin')) {
              await sock.sendMessage(jid, { text: 'Solo admins pueden usar /limpiar.' }, { quoted: msg })
              return
            }
          } catch (_) {
            await sock.sendMessage(jid, { text: 'No pude verificar permisos.' }, { quoted: msg })
            return
          }
        }
        try {
          // Borrar mensaje citado si existe
          const ctx = getReplyContext(msg)
          if (ctx?.stanzaId) {
            await sock.sendMessage(jid, {
              delete: {
                remoteJid: jid,
                fromMe: true,
                id: ctx.stanzaId,
                participant: ctx.participant
              }
            })
            await sock.sendMessage(jid, { text: '🧹 Mensaje citado eliminado (si era mío / tenía permiso).' }, { quoted: msg })
          } else {
            // Vaciar chat para el bot (solo su vista)
            await sock.chatModify({ clear: true }, jid)
            await sock.sendMessage(jid, { text: '🧹 Chat limpiado *en la sesión del bot*.' }, { quoted: msg })
          }
        } catch (e) {
          await sock.sendMessage(jid, { text: 'No pude limpiar: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }

      // ---- /cancel — cancela una operación en curso ----
      if (cmd === '/cancel' || cmd === '/cancelar') {
        let done = false

        // 1) Si responde a un mensaje de progreso, cancela ese job
        const ctx = getReplyContext(msg)
        const repliedId = ctx?.stanzaId || null
        if (repliedId) {
          const job = findJobByMessageId(repliedId)
          if (job && job.user === user && !job.cancelled) {
            job.cancelled = true
            done = true
            await sock.sendMessage(jid, {
              text: `🛑 Cancelando: *${job.label}*`
            }, { quoted: msg })
          }
        }

        // 2) Cancelar jobs activos del usuario en este chat
        if (!done) {
          const n = cancelJobsForUser(user, jid)
          if (n > 0) {
            done = true
            await sock.sendMessage(jid, {
              text: `🛑 Se canceló${n > 1 ? 'ron ' + n + ' operaciones' : ' la operación en curso'}.`
            }, { quoted: msg })
          }
        }


        if (!done) {
          await sock.sendMessage(jid, {
            text:
              'No hay nada que cancelar.\n\n' +
              '• Responde al mensaje de progreso con */cancel*\n' +
              '• O escribe */cancel* para detener tu operación'
          }, { quoted: msg })
        }
        return
      }

      // ---- /tts — texto a voz ----
      if (cmd === '/tts') {
        const content = args.slice(1).join(' ').trim()
        if (!content) {
          await sock.sendMessage(jid, {
            text: 'Uso: */tts <texto>*\nEjemplo: /tts Hola, ¿cómo están?'
          }, { quoted: msg })
          return
        }
        try {
          await withProgress(sock, jid, msg, '⏳ Generando audio…', async (setProgress, isCancelled) => {
            setProgress(30)
            const tts = await textToSpeech(content, 'es')
            if (isCancelled()) throw new CancelError()
            setProgress(80)
            await sock.sendMessage(jid, {
              audio: tts.buffer,
              mimetype: tts.mimetype,
              ptt: tts.ptt
            }, { quoted: msg })
          }, 10000)
          await react(sock, msg, '✅')
        } catch (e) {
          if (e?.cancelled || e?.name === 'CancelError') {
            await react(sock, msg, '🛑')
            return
          }
          await react(sock, msg, '❌')
          await sock.sendMessage(jid, { text: 'Error TTS: ' + (e.message || '') }, { quoted: msg })
        }
        return
      }

      // ---- /clima ----
      if (cmd === '/clima' || cmd === '/weather') {
        const city = args.slice(1).join(' ').trim()
        if (!city) {
          await sock.sendMessage(jid, {
            text: 'Uso: */clima <ciudad>*\nEjemplo: /clima Caracas'
          }, { quoted: msg })
          return
        }
        try {
          await withProgress(sock, jid, msg, '⏳ Consultando clima…', async (setProgress) => {
            setProgress(40)
            const text = await getWeather(city)
            setProgress(90)
            await sock.sendMessage(jid, { text }, { quoted: msg })
          }, 10000)
        } catch (e) {
          await sock.sendMessage(jid, { text: e.message || 'Error al obtener el clima.' }, { quoted: msg })
        }
        return
      }

      // ---- Comando desconocido: sugerencias por cercanía ----
      if (rawCmd.startsWith('/') && cmd.length > 2) {
        const catalog = [
          'menu', 'menuglobal', 'menuadmin', 'estado', 'm-stickers', 'm-utilidad', 'm-relaciones', 'm-juegos', 'm-grupos', 'm-mod',
          's', 'sticker', 'vrit', 'texto', 'pin', 'ph-loc', 'phloc', 'v-ph-loc', 'vphloc', 'nsfw', 'qr', 'revelar', 'reveal', 'ver', 'cut', 'stimg', 'stmp4', 'vd', 'vdmp3', 'tomp3', 'mp3', 'toimg', 'tovideo', 's-a', 'tts',
          'novios', 'casarse', 'aceptar', 'rechazar', 'romper', 'pareja',
          '8ball', 'suerte', 'beso', 'golpe', 'abrazo', 'matar', 'bailar', 'patada',
          'cachetada', 'nalgada', 'acariciar', 'mordida', 'mirada', 'grito',
          'gay', 'simp', 'amor', 'ship', 'inteligencia', 'pendejo', 'cringe', 'based', 'frio', 'calor', 'iq', 'proyectarse',
          'dado', 'moneda', 'elegir', 'insultar', 'piropear', 'verdad', 'reto',
          'link', 'admins', 'todos', 'abrir', 'cerrar', 'kick', 'grupo',
          'filtro', 'spam', 'banear', 'mod',
          'traducir', 'tr', 'clima', 'weather', 'cancel', 'cancelar', 'ayuda', 'creador', 'cooldown', 'cdsticker', 'cdmsg',
          'botoff', 'boton', 'grupos', 'privado', 'duracion', 'cmb-dur', 'limite', 'setpack', 'setaviso',
          'ping', 'uptime', 'botinfo', 'vip', 'say', 'hidetag', 'calc', 'owner', 'grok'
        ]
        const hits = fuzzyCommands(cmd, catalog)
        if (hits.length) {
          const lines = hits.map(h => `• ${h.cmd}  (~${h.score}%)`).join('\n')
          await sock.sendMessage(jid, {
            text: `❓ No reconocí *${rawCmd}*.\n¿Quisiste decir?\n${lines}`
          }, { quoted: msg })
        }
      }

    } catch (err) {
      console.error('Error general:', err)
    }
  })
}

ensurePhoneConfig().then(() => startBot()).catch(e => {
  console.error(e)
  process.exit(1)
})
