'use strict'

const config = require('../config')

const userUsage = new Map()
const lastStickerAt = new Map() // jid -> timestamp
const lastMsgAt = new Map()     // jid -> timestamp
const processing = new Set()    // jids en modo sequential

function unwrapMessage(m) {
  let curr = m
  let safety = 0
  while (curr && safety++ < 12) {
    if (curr.ephemeralMessage?.message) curr = curr.ephemeralMessage.message
    else if (curr.viewOnceMessage?.message) curr = curr.viewOnceMessage.message
    else if (curr.viewOnceMessageV2?.message) curr = curr.viewOnceMessageV2.message
    else if (curr.viewOnceMessageV2Extension?.message) curr = curr.viewOnceMessageV2Extension.message
    else if (curr.documentWithCaptionMessage?.message) curr = curr.documentWithCaptionMessage.message
    else break
  }
  return curr
}

/** Detecta si un mensaje (o su contenido) es de una sola vista */
function isViewOncePayload(raw) {
  if (!raw) return false
  const m = raw.message || raw
  return !!(
    m.viewOnceMessage ||
    m.viewOnceMessageV2 ||
    m.viewOnceMessageV2Extension ||
    (m.ephemeralMessage && isViewOncePayload(m.ephemeralMessage))
  )
}

function extractText(m) {
  const inner = unwrapMessage(m)
  if (!inner) return ''
  return (
    inner.conversation ||
    inner.extendedTextMessage?.text ||
    inner.imageMessage?.caption ||
    inner.videoMessage?.caption ||
    inner.stickerMessage?.caption ||
    inner.documentMessage?.caption ||
    inner.documentWithCaptionMessage?.message?.documentMessage?.caption ||
    inner.documentWithCaptionMessage?.message?.imageMessage?.caption ||
    inner.documentWithCaptionMessage?.message?.videoMessage?.caption ||
    ''
  ).trim()
}

function hasMediaNode(obj) {
  if (!obj || typeof obj !== 'object') return false
  if (
    obj.imageMessage ||
    obj.videoMessage ||
    obj.stickerMessage ||
    obj.audioMessage ||
    obj.documentMessage ||
    obj.documentWithCaptionMessage
  ) return true
  // Capas de view-once / ephemeral / document-with-caption
  const nested =
    obj.viewOnceMessage?.message ||
    obj.viewOnceMessageV2?.message ||
    obj.viewOnceMessageV2Extension?.message ||
    obj.ephemeralMessage?.message ||
    obj.documentWithCaptionMessage?.message
  if (nested) return hasMediaNode(nested)
  return false
}

/** Recorre el mensaje en busca de cualquier contextInfo con quotedMessage de media */
function findQuotedContext(root) {
  if (!root || typeof root !== 'object') return null
  const queue = [root]
  const seen = new Set()
  while (queue.length) {
    const cur = queue.shift()
    if (!cur || typeof cur !== 'object' || seen.has(cur)) continue
    seen.add(cur)
    if (cur.contextInfo && cur.contextInfo.quotedMessage) {
      return cur.contextInfo
    }
    for (const k of Object.keys(cur)) {
      const v = cur[k]
      if (v && typeof v === 'object') queue.push(v)
    }
  }
  return null
}

function extractMediaTarget(msg) {
  if (!msg?.message) return { target: null, quotedInner: null }

  // 1) Mensaje propio con medio (imagen/video/documento enviados con caption /s o /s-a)
  const ownInner = unwrapMessage(msg.message)
  if (ownInner && hasMediaNode(ownInner)) {
    return { target: msg, quotedInner: ownInner }
  }
  // También sin unwrap por si el wrapper es el medio
  if (hasMediaNode(msg.message)) {
    return { target: msg, quotedInner: unwrapMessage(msg.message) || msg.message }
  }

  // 2) Respuesta: buscar contextInfo en todo el árbol del mensaje
  const ctx =
    msg.message?.extendedTextMessage?.contextInfo ||
    msg.message?.imageMessage?.contextInfo ||
    msg.message?.videoMessage?.contextInfo ||
    msg.message?.documentMessage?.contextInfo ||
    msg.message?.stickerMessage?.contextInfo ||
    findQuotedContext(msg.message)

  if (!ctx?.quotedMessage && !ctx?.stanzaId) {
    return { target: null, quotedInner: null }
  }

  let quotedInner = null
  if (ctx.quotedMessage) {
    quotedInner = unwrapMessage(ctx.quotedMessage) || ctx.quotedMessage
    // Capas extra de view-once / ephemeral / document-with-caption
    for (let i = 0; i < 6; i++) {
      if (quotedInner?.viewOnceMessage?.message) quotedInner = quotedInner.viewOnceMessage.message
      else if (quotedInner?.viewOnceMessageV2?.message) quotedInner = quotedInner.viewOnceMessageV2.message
      else if (quotedInner?.viewOnceMessageV2Extension?.message) quotedInner = quotedInner.viewOnceMessageV2Extension.message
      else if (quotedInner?.ephemeralMessage?.message) quotedInner = quotedInner.ephemeralMessage.message
      else if (quotedInner?.documentWithCaptionMessage?.message) quotedInner = quotedInner.documentWithCaptionMessage.message
      else break
    }
  }

  if (!quotedInner || !hasMediaNode(quotedInner)) {
    // stanzaId presente pero quotedMessage vacío/incompleto (común en chat "Tú"/fromMe)
    // Devolvemos null aquí; resolveQuotedMedia usará la caché por stanzaId o lastMedia.
    return { target: null, quotedInner: null, stanzaId: ctx?.stanzaId || null, ctx }
  }

  const participant = ctx.participant || msg.key.participant || undefined
  const fromMe = Boolean(
    ctx.participant === undefined && msg.key.fromMe
  ) || Boolean(ctx.isFromMe)

  const target = {
    key: {
      remoteJid: msg.key.remoteJid,
      id: ctx.stanzaId || msg.key.id,
      fromMe,
      participant
    },
    message: quotedInner
  }
  return { target, quotedInner, stanzaId: ctx.stanzaId || null, ctx }
}

function getMentionedJids(msg) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo ||
              msg.message?.imageMessage?.contextInfo ||
              msg.message?.videoMessage?.contextInfo ||
              {}
  return ctx.mentionedJid || []
}

function mentionTag(jid) {
  return '@' + String(jid).split('@')[0]
}

function checkLimit(jid) {
  if (!config.LIMIT_ENABLED) return { ok: true }
  const now = Date.now()
  let data = userUsage.get(jid)
  if (!data || now > data.resetAt) {
    data = { count: 0, resetAt: now + config.WINDOW_MS }
    userUsage.set(jid, data)
  }
  if (data.count >= config.MAX_STICKERS) {
    const left = Math.ceil((data.resetAt - now) / 1000)
    return { ok: false, left }
  }
  data.count++
  return { ok: true }
}

/**
 * type: 'sticker' | 'msg'
 * sequential: si true, solo 1 comando a la vez por usuario
 */
function checkCooldown(userJid, type = 'msg') {
  const cfg = config.getCooldownConfig()
  const now = Date.now()

  if (cfg.sequential && processing.has(userJid)) {
    return { ok: false, left: 1, tipo: 'procesando' }
  }

  const map = type === 'sticker' ? lastStickerAt : lastMsgAt
  const waitMs = type === 'sticker' ? cfg.stickerMs : cfg.msgMs
  if (waitMs <= 0) return { ok: true }

  const last = map.get(userJid) || 0
  const leftMs = last + waitMs - now
  if (leftMs > 0) {
    return { ok: false, left: Math.ceil(leftMs / 1000), tipo: type === 'sticker' ? 'sticker' : 'comando' }
  }
  return { ok: true }
}

function markCooldown(userJid, type = 'msg') {
  const now = Date.now()
  if (type === 'sticker') lastStickerAt.set(userJid, now)
  else lastMsgAt.set(userJid, now)
}

function beginProcess(userJid) {
  const cfg = config.getCooldownConfig()
  if (cfg.sequential) processing.add(userJid)
}

function endProcess(userJid) {
  processing.delete(userJid)
}

async function react(sock, msg, emoji) {
  try {
    await sock.sendMessage(msg.key.remoteJid, {
      react: { text: emoji, key: msg.key }
    })
  } catch (_) {}
}

function isOwner(msg, isOwnerNumberFn) {
  if (msg.key?.fromMe) return true
  const sender = msg.key.participant || msg.key.remoteJid || ''
  return isOwnerNumberFn(sender)
}

function senderJid(msg) {
  return msg.key.participant || msg.key.remoteJid
}


function normalizeCmd(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

/** Distancia de Levenshtein simple */
function levenshtein(a, b) {
  a = normalizeCmd(a)
  b = normalizeCmd(b)
  const m = a.length, n = b.length
  if (!m) return n
  if (!n) return m
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i
  for (let j = 0; j <= n; j++) dp[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
    }
  }
  return dp[m][n]
}

/**
 * Lista de comandos conocidos (sin /)
 * Devuelve hasta 5 sugerencias con % de cercanía
 */
function fuzzyCommands(input, catalog) {
  const q = normalizeCmd(input).replace(/^\//, '')
  if (!q || q.length < 2) return []
  const scored = []
  for (const name of catalog) {
    const n = normalizeCmd(name).replace(/^\//, '')
    if (!n) continue
    let score
    if (n === q) score = 100
    else if (n.startsWith(q) || q.startsWith(n)) {
      score = Math.round(85 * Math.min(n.length, q.length) / Math.max(n.length, q.length))
    } else if (n.includes(q) || q.includes(n)) {
      score = 70
    } else {
      const d = levenshtein(q, n)
      const maxL = Math.max(n.length, q.length)
      score = Math.round((1 - d / maxL) * 100)
    }
    if (score >= 45) scored.push({ cmd: name.startsWith('/') ? name : '/' + name, score })
  }
  scored.sort((a, b) => b.score - a.score)
  const seen = new Set()
  const out = []
  for (const s of scored) {
    if (seen.has(s.cmd)) continue
    seen.add(s.cmd)
    out.push(s)
    if (out.length >= 5) break
  }
  return out
}

module.exports = {
  unwrapMessage,
  isViewOncePayload,
  extractText,
  extractMediaTarget,
  getMentionedJids,
  mentionTag,
  checkLimit,
  checkCooldown,
  markCooldown,
  beginProcess,
  endProcess,
  react,
  isOwner,
  senderJid,
  userUsage,
  normalizeCmd,
  fuzzyCommands,
  levenshtein
}
