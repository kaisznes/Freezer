'use strict'

const { customTexts, t, isOwnerNumber } = require('./config')
const { isOwner } = require('./utils/messages')

const DEFAULTS = { ...customTexts }

function onlyDev(msg) {
  return isOwner(msg, isOwnerNumber)
}

async function handleDeveloper(cmd, msg, sock, jid, args, texto) {
  if (!cmd.startsWith('/m-') && cmd !== '/m-list' && cmd !== '/m-set' && cmd !== '/m-reset') {
    return false
  }

  if (!onlyDev(msg)) {
    await sock.sendMessage(jid, { text: t('dev_only') }, { quoted: msg })
    return true
  }

  if (cmd === '/m-list') {
    const lines = Object.entries(customTexts)
      .map(([k, v]) => `• *${k}*\n  ${v}`)
      .join('\n\n')
    await sock.sendMessage(jid, {
      text: `*Developer Mode — Textos editables*\n\n${lines}\n\n*Comandos:*\n/m-set <clave> <texto>\n/m-reset <clave>\n/m-sticker | /m-novios | /m-casarse | /m-romper | /m-vd`
    }, { quoted: msg })
    return true
  }

  if (cmd === '/m-set') {
    const key = args[1]
    const nuevo = args.slice(2).join(' ').trim()
    if (!key || !nuevo) {
      await sock.sendMessage(jid, {
        text: 'Uso: /m-set <clave> <nuevo texto>\nEjemplo: /m-set novios_ok 💕 Ahora son pareja oficial'
      }, { quoted: msg })
      return true
    }
    if (!(key in customTexts)) {
      await sock.sendMessage(jid, {
        text: `Clave desconocida: *${key}*\nUsa /m-list para ver las claves.`
      }, { quoted: msg })
      return true
    }
    customTexts[key] = nuevo
    await sock.sendMessage(jid, { text: `✅ Actualizado\n*${key}* → ${nuevo}` }, { quoted: msg })
    return true
  }

  if (cmd === '/m-reset') {
    const key = args[1]
    if (!key) {
      await sock.sendMessage(jid, { text: 'Uso: /m-reset <clave>' }, { quoted: msg })
      return true
    }
    if (!(key in DEFAULTS)) {
      await sock.sendMessage(jid, { text: `Clave desconocida: *${key}*` }, { quoted: msg })
      return true
    }
    customTexts[key] = DEFAULTS[key]
    await sock.sendMessage(jid, {
      text: `♻️ Restaurado\n*${key}* → ${DEFAULTS[key]}`
    }, { quoted: msg })
    return true
  }

  // Atajos
  const shortcuts = {
    '/m-sticker': 'sticker_ok',
    '/m-novios': 'novios_ok',
    '/m-casarse': 'casarse_propose',
    '/m-romper': 'romper_ok',
    '/m-vd': 'vd_ok',
    '/m-limit': 'limit_reached'
  }

  if (shortcuts[cmd]) {
    const key = shortcuts[cmd]
    const nuevo = args.slice(1).join(' ').trim()
    if (!nuevo) {
      await sock.sendMessage(jid, {
        text: `Texto actual de *${key}*:\n${customTexts[key]}\n\nPara cambiar:\n${cmd} <nuevo texto>`
      }, { quoted: msg })
      return true
    }
    customTexts[key] = nuevo
    await sock.sendMessage(jid, { text: `✅ *${key}* actualizado:\n${nuevo}` }, { quoted: msg })
    return true
  }

  // Comandos extra solo developer
  if (cmd === '/m-dump') {
    await sock.sendMessage(jid, {
      text: '```' + JSON.stringify(customTexts, null, 2).slice(0, 3500) + '```'
    }, { quoted: msg })
    return true
  }

  if (cmd === '/m-add') {
    const key = args[1]
    const valor = args.slice(2).join(' ').trim()
    if (!key || !valor) {
      await sock.sendMessage(jid, { text: 'Uso: /m-add <nueva_clave> <texto>' }, { quoted: msg })
      return true
    }
    customTexts[key] = valor
    await sock.sendMessage(jid, { text: `✅ Clave nueva creada: *${key}*` }, { quoted: msg })
    return true
  }

  return false
}

module.exports = { handleDeveloper }
