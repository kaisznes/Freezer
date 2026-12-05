'use strict'

const fs = require('fs')
const path = require('path')

const SETTINGS_FILE = path.join(__dirname, 'settings.json')

// Valores por defecto (se sobrescriben con settings.json y/o input de Termux)
let PHONE_NUMBER = ''
let OWNERS = []

let STICKER_DURATION = 8
const STICKER_DURATION_MAX = 30
let LIMIT_ENABLED = true
const MAX_STICKERS = 25
const WINDOW_MS = 2 * 60 * 1000

let packName = '𝙁𝙧𝙚𝙚𝙯𝙚𝙧'
let packAuthor = '𝙵𝚛𝚊𝚗𝚢𝚎𝚛'

let ANNOUNCE_JID = ''
let ANNOUNCE_OFFLINE = true
let ANNOUNCE_ONLINE = true

let COOLDOWN_MODE = 2
let CD_STICKER_SEC = 25
let CD_MSG_SEC = 7

const disabledGroups = new Set() // legacy
const enabledGroups = new Set() // grupos donde el bot SÍ responde (por defecto vacío = apagado en todos)
let PRIVATE_COMMANDS = false

// NSFW (solo dueño) — persistidos
let SEXO_MODE = false
let PLUS18_MODE = false

const customTexts = {
  sticker_ok: '✅ Sticker creado',
  sticker_fail: 'No pude crear el sticker.',
  novios_ok: '💕 ¡Ahora son novios! Que dure mucho.',
  novios_already: 'Ya tienes una relación activa. Usa /romper primero si quieres cambiar.',
  novios_self: 'No puedes ser novio de ti mismo 😅',
  romper_ok: '💔 Relación terminada. A veces es lo mejor.',
  romper_none: 'No tienes ninguna relación con esa persona.',
  casarse_propose: '💍 {from} te ha pedido matrimonio.\nResponde */aceptar* o */rechazar* (tienes 2 minutos).',
  casarse_accepted: '💒 ¡Felicitaciones!\n{a} y {b} ahora están casados. 🥂',
  casarse_rejected: '😢 {b} rechazó la propuesta de {a}.',
  casarse_expired: 'La propuesta de matrimonio expiró.',
  casarse_pending: 'Esa persona ya tiene una propuesta pendiente.',
  vd_ok: '✅ Archivo descargado',
  vd_fail: 'Error al descargar el enlace.',
  limit_reached: '⏳ Límite alcanzado. Espera {left}s o pide a un admin /limite off',
  text_sticker_empty: 'Escribe el texto después del comando.\nEjemplo: /brat hola mundo',
  vip_only: 'Este comando es solo para el dueño del bot (VIP).',
  dev_only: 'Solo el desarrollador puede usar este comando.',
  cooldown_wait: '⏳ Espera *{left}s* antes de usar otro comando ({tipo}).',
  bot_off_group: 'Bot desactivado en este grupo.',
  private_off: 'Los comandos en privado están desactivados.'
}

function t(key, vars = {}) {
  let text = customTexts[key] || key
  for (const [k, v] of Object.entries(vars)) {
    text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), v)
  }
  return text
}

function isOwnerNumber(jidOrNumber) {
  if (!jidOrNumber) return false
  const num = String(jidOrNumber).replace(/\D/g, '')
  if (!num) return false
  return OWNERS.some(o => {
    const oo = String(o).replace(/\D/g, '')
    return num.includes(oo) || oo.includes(num)
  })
}

function getCooldownConfig() {
  switch (COOLDOWN_MODE) {
    case 1:
      return { stickerMs: 3000, msgMs: 0, sequential: false, label: '1 · Rápido' }
    case 2:
      return { stickerMs: 8000, msgMs: 0, sequential: false, label: '2 · Normal' }
    case 3:
      return { stickerMs: 12000, msgMs: 4000, sequential: true, label: '3 · Estricto' }
    case 4:
      return {
        stickerMs: Math.max(5000, CD_STICKER_SEC * 1000),
        msgMs: Math.max(2000, CD_MSG_SEC * 1000),
        sequential: true,
        label: `4 · Máximo (${CD_STICKER_SEC}s stk / ${CD_MSG_SEC}s msg)`
      }
    default:
      return { stickerMs: 8000, msgMs: 0, sequential: false, label: '2 · Normal' }
  }
}

function loadSettings() {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) return
    const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))
    if (data.PHONE_NUMBER) PHONE_NUMBER = String(data.PHONE_NUMBER).replace(/\D/g, '')
    if (Array.isArray(data.OWNERS) && data.OWNERS.length) {
      OWNERS = data.OWNERS.map(o => String(o).replace(/\D/g, '')).filter(Boolean)
    } else if (PHONE_NUMBER && !OWNERS.length) {
      OWNERS = [PHONE_NUMBER]
    }
    if (typeof data.STICKER_DURATION === 'number') STICKER_DURATION = data.STICKER_DURATION
    if (typeof data.LIMIT_ENABLED === 'boolean') LIMIT_ENABLED = data.LIMIT_ENABLED
    if (typeof data.packName === 'string') packName = data.packName
    if (typeof data.packAuthor === 'string') packAuthor = data.packAuthor
    if (typeof data.ANNOUNCE_JID === 'string') ANNOUNCE_JID = data.ANNOUNCE_JID
    if (typeof data.ANNOUNCE_OFFLINE === 'boolean') ANNOUNCE_OFFLINE = data.ANNOUNCE_OFFLINE
    if (typeof data.ANNOUNCE_ONLINE === 'boolean') ANNOUNCE_ONLINE = data.ANNOUNCE_ONLINE
    if (typeof data.COOLDOWN_MODE === 'number') COOLDOWN_MODE = data.COOLDOWN_MODE
    if (typeof data.CD_STICKER_SEC === 'number') CD_STICKER_SEC = data.CD_STICKER_SEC
    if (typeof data.CD_MSG_SEC === 'number') CD_MSG_SEC = data.CD_MSG_SEC
    if (typeof data.PRIVATE_COMMANDS === 'boolean') PRIVATE_COMMANDS = data.PRIVATE_COMMANDS
    if (typeof data.SEXO_MODE === 'boolean') SEXO_MODE = data.SEXO_MODE
    if (typeof data.PLUS18_MODE === 'boolean') PLUS18_MODE = data.PLUS18_MODE
    if (Array.isArray(data.enabledGroups)) {
      enabledGroups.clear()
      for (const g of data.enabledGroups) enabledGroups.add(g)
    }
    // legacy disabledGroups: se ignora; bot off por defecto en grupos nuevos
    if (Array.isArray(data.disabledGroups)) {
      disabledGroups.clear()
      for (const g of data.disabledGroups) disabledGroups.add(g)
    }
  } catch (e) {
    console.error('No se pudo cargar settings.json:', e.message)
  }
}

function saveSettings() {
  try {
    const data = {
      PHONE_NUMBER,
      OWNERS: [...OWNERS],
      STICKER_DURATION,
      LIMIT_ENABLED,
      packName,
      packAuthor,
      ANNOUNCE_JID,
      ANNOUNCE_OFFLINE,
      ANNOUNCE_ONLINE,
      COOLDOWN_MODE,
      CD_STICKER_SEC,
      CD_MSG_SEC,
      PRIVATE_COMMANDS,
      SEXO_MODE,
      PLUS18_MODE,
      disabledGroups: [...disabledGroups],
      enabledGroups: [...enabledGroups]
    }
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2), 'utf8')
  } catch (e) {
    console.error('No se pudo guardar settings.json:', e.message)
  }
}

loadSettings()

module.exports = {
  get PHONE_NUMBER() { return PHONE_NUMBER },
  set PHONE_NUMBER(v) { PHONE_NUMBER = String(v || '').replace(/\D/g, '') },
  get OWNERS() { return OWNERS },
  set OWNERS(v) { OWNERS = Array.isArray(v) ? v.map(x => String(x).replace(/\D/g, '')).filter(Boolean) : [] },
  get STICKER_DURATION() { return STICKER_DURATION },
  set STICKER_DURATION(v) { STICKER_DURATION = v },
  STICKER_DURATION_MAX,
  get LIMIT_ENABLED() { return LIMIT_ENABLED },
  set LIMIT_ENABLED(v) { LIMIT_ENABLED = v },
  MAX_STICKERS,
  WINDOW_MS,
  get packName() { return packName },
  set packName(v) { packName = v },
  get packAuthor() { return packAuthor },
  set packAuthor(v) { packAuthor = v },
  get ANNOUNCE_JID() { return ANNOUNCE_JID },
  set ANNOUNCE_JID(v) { ANNOUNCE_JID = v },
  get ANNOUNCE_OFFLINE() { return ANNOUNCE_OFFLINE },
  set ANNOUNCE_OFFLINE(v) { ANNOUNCE_OFFLINE = v },
  get ANNOUNCE_ONLINE() { return ANNOUNCE_ONLINE },
  set ANNOUNCE_ONLINE(v) { ANNOUNCE_ONLINE = v },
  get COOLDOWN_MODE() { return COOLDOWN_MODE },
  set COOLDOWN_MODE(v) { COOLDOWN_MODE = v },
  get CD_STICKER_SEC() { return CD_STICKER_SEC },
  set CD_STICKER_SEC(v) { CD_STICKER_SEC = v },
  get CD_MSG_SEC() { return CD_MSG_SEC },
  set CD_MSG_SEC(v) { CD_MSG_SEC = v },
  disabledGroups,
  enabledGroups,
  get PRIVATE_COMMANDS() { return PRIVATE_COMMANDS },
  set PRIVATE_COMMANDS(v) { PRIVATE_COMMANDS = v },
  get SEXO_MODE() { return SEXO_MODE },
  set SEXO_MODE(v) { SEXO_MODE = !!v },
  get PLUS18_MODE() { return PLUS18_MODE },
  set PLUS18_MODE(v) { PLUS18_MODE = !!v },
  customTexts,
  t,
  isOwnerNumber,
  getCooldownConfig,
  loadSettings,
  saveSettings,
  SETTINGS_FILE
}
