'use strict'

const os = require('os')
const path = require('path')
const { spawn } = require('child_process')
const { isOwnerNumber, t } = require('./config')
const { isOwner, mentionTag, getMentionedJids } = require('./utils/messages')

const startTime = Date.now()

function runPythonCalc(expression) {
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
        if (!result.ok) return reject(new Error(result.error || 'Error de cálculo.'))
        resolve(result.result)
      } catch { reject(new Error('Respuesta inválida del módulo Python.')) }
    })
    child.stdin.end(JSON.stringify({ command: 'calc', expression }))
  })
}


function onlyVip(msg) {
  return isOwner(msg, isOwnerNumber)
}

function formatUptime(ms) {
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${h}h ${m}m ${sec}s`
}

async function handleVip(cmd, msg, sock, jid, args, texto) {
  const vipCmds = ['/ping', '/uptime', '/botinfo', '/owner', '/say', '/hidetag', '/calc', '/vip']
  if (!vipCmds.includes(cmd)) return false

  if (!onlyVip(msg)) {
    await sock.sendMessage(jid, { text: t('vip_only') }, { quoted: msg })
    return true
  }

  if (cmd === '/vip') {
    await sock.sendMessage(jid, {
      text: `*Categoría VIP* (solo dueño)

• /ping — Latencia del bot
• /uptime — Tiempo activo
• /botinfo — Info del sistema
• /owner — Mostrar dueño
• /say <texto> — El bot repite el texto
• /hidetag <texto> — Mención oculta a todos (grupos)
• /calc <expresión> — Calculadora simple`
    }, { quoted: msg })
    return true
  }

  if (cmd === '/ping') {
    const start = Date.now()
    const sent = await sock.sendMessage(jid, { text: '🏓 Pong...' }, { quoted: msg })
    const latency = Date.now() - start
    await sock.sendMessage(jid, {
      text: `🏓 *Pong*\nLatencia: *${latency} ms*`
    }, { quoted: msg })
    return true
  }

  if (cmd === '/uptime') {
    await sock.sendMessage(jid, {
      text: `⏱️ *Uptime*\nEl bot lleva activo: *${formatUptime(Date.now() - startTime)}*`
    }, { quoted: msg })
    return true
  }

  if (cmd === '/botinfo') {
    const mem = process.memoryUsage()
    const used = (mem.rss / 1024 / 1024).toFixed(1)
    await sock.sendMessage(jid, {
      text: `*Bot Info*
• Node: ${process.version}
• Plataforma: ${os.platform()} ${os.arch()}
• RAM usada: ${used} MB
• Uptime: ${formatUptime(Date.now() - startTime)}
• PID: ${process.pid}`
    }, { quoted: msg })
    return true
  }

  if (cmd === '/owner') {
    await sock.sendMessage(jid, {
      text: `👑 Dueño del bot: @${isOwnerNumber.toString().slice(0, 0) || 'configurado en OWNERS'}\n(Número en config.js)`
    }, { quoted: msg })
    return true
  }

  if (cmd === '/say') {
    const textoSay = args.slice(1).join(' ').trim()
    if (!textoSay) {
      await sock.sendMessage(jid, { text: 'Uso: /say <texto>' }, { quoted: msg })
      return true
    }
    await sock.sendMessage(jid, { text: textoSay })
    return true
  }

  if (cmd === '/hidetag') {
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: 'Este comando solo funciona en grupos.' }, { quoted: msg })
      return true
    }
    const textoH = args.slice(1).join(' ').trim() || '‎'
    try {
      const meta = await sock.groupMetadata(jid)
      const participants = meta.participants.map(p => p.id)
      await sock.sendMessage(jid, {
        text: textoH,
        mentions: participants
      }, { quoted: msg })
    } catch (e) {
      await sock.sendMessage(jid, { text: 'No pude mencionar a todos: ' + (e.message || '') }, { quoted: msg })
    }
    return true
  }

  if (cmd === '/calc') {
    const expr = args.slice(1).join('').trim()
    if (!expr) {
      await sock.sendMessage(jid, { text: 'Uso: /calc 2+2*5' }, { quoted: msg })
      return true
    }
    try {
      const result = await runPythonCalc(expr)
      await sock.sendMessage(jid, {
        text: `🧮 *${expr}* = *${result}*`
      }, { quoted: msg })
    } catch (e) {
      await sock.sendMessage(jid, { text: e.message || 'Expresión inválida.' }, { quoted: msg })
    }
    return true
  }

  return false
}

module.exports = { handleVip }
