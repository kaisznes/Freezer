'use strict'

/**
 * Moderación de grupos: filtro de groserías + anti-spam.
 * Configuración por grupo (en memoria).
 */

const { isOwnerNumber } = require('./config')
const { isOwner, getMentionedJids, mentionTag, senderJid } = require('./utils/messages')

// ---- Estado por grupo ----
// groupJid -> { filter: bool, spam: bool, banear: bool }
const groupSettings = new Map()

// groupJid -> Map(userJid -> { textCount, lastText, stickerCount, lastStickerId, score, mutedUntil, warns })
const spamTrack = new Map()

// ---- Lista amplia de palabras ofensivas (ES + EN) ----
// Se normalizan (sin tildes, minúsculas, sin caracteres especiales)
const RAW_BAD_WORDS = [
  // Español
  'puta', 'puto', 'putas', 'putos', 'putita', 'putito', 'hijueputa', 'hijo de puta', 'hdp',
  'pendejo', 'pendeja', 'pendejos', 'pendejas', 'idiota', 'imbecil', 'imbécil',
  'cabron', 'cabrón', 'cabrona', 'cabrones', 'mierda', 'mierdas', 'carajo',
  'coño', 'coños', 'joder', 'jodete', 'jódete', 'verga', 'vergá', 'vergas',
  'culo', 'culos', 'culero', 'culera', 'marica', 'maricón', 'maricon', 'maricas',
  'perra', 'perras', 'zorra', 'zorras', 'gilipollas', 'capullo', 'capullos',
  'tonto', 'tonta', 'estupido', 'estúpido', 'estupida', 'estúpida',
  'malparido', 'malparida', 'gonorrea', 'hp', 'hpta', 'ptm', 'ptmr',
  'chinga', 'chingar', 'chingada', 'chingado', 'pinche', 'pinches',
  'culiado', 'culiada', 'weon', 'weón', 'huevon', 'huevón', 'concha',
  'conchudo', 'boludo', 'boluda', 'pelotudo', 'pelotuda', 'forro', 'forra',
  'sorete', 'soretes', 'pajero', 'pajera', 'mamaguevo', 'mamahuevo',
  'careverga', 'carechimba', 'hijueputa', 'la concha de tu madre',
  'tu madre', 'tu mama', 'la puta madre', 'hijo de perra',
  // Inglés
  'fuck', 'fucker', 'fucking', 'fucked', 'shit', 'shitty', 'asshole', 'assholes',
  'bitch', 'bitches', 'bastard', 'bastards', 'cunt', 'cunts', 'dick', 'dicks',
  'pussy', 'motherfucker', 'mf', 'wtf', 'stfu', 'nigger', 'nigga', 'faggot',
  'fag', 'retard', 'retarded', 'whore', 'slut', 'sluts', 'cock', 'cocks',
  'damn', 'dammit', 'bullshit', 'piss', 'pissed', 'screw you', 'go to hell',
  'son of a bitch', 'sob', 'dumbass', 'jackass', 'prick', 'twat',
  // Variantes comunes / leet-ish base
  'ptm', 'ctm', 'mlrd', 'vrg', 'vrga', 'hdp', 'hp', 'hpta'
]

function normalizeForFilter(text) {
  if (!text || typeof text !== 'string') return ''
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')           // quitar tildes
    .replace(/[0@]/g, 'o')
    .replace(/[1!|íì]/g, 'i')
    .replace(/[3€]/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/[7]/g, 't')
    .replace(/[^a-z0-9\s]/g, ' ')             // solo letras/números/espacios
    .replace(/(.)\1{2,}/g, '$1$1')            // aaaa → aa
    .replace(/\s+/g, ' ')
    .trim()
}

const BAD_SET = new Set(RAW_BAD_WORDS.map(w => normalizeForFilter(w)).filter(Boolean))

function containsBadWord(text) {
  const norm = normalizeForFilter(text)
  if (!norm) return false
  // palabra completa o frase
  for (const bad of BAD_SET) {
    if (bad.includes(' ')) {
      if (norm.includes(bad)) return true
    } else {
      // límite de palabra
      const re = new RegExp(`(?:^|\\s)${bad}(?:$|\\s)`, 'i')
      if (re.test(norm)) return true
    }
  }
  return false
}

function getSettings(groupJid) {
  if (!groupSettings.has(groupJid)) {
    groupSettings.set(groupJid, { filter: false, spam: false, banear: false })
  }
  return groupSettings.get(groupJid)
}

function getUserTrack(groupJid, userJid) {
  if (!spamTrack.has(groupJid)) spamTrack.set(groupJid, new Map())
  const g = spamTrack.get(groupJid)
  if (!g.has(userJid)) {
    g.set(userJid, {
      textCount: 0,
      lastText: '',
      stickerCount: 0,
      lastStickerId: '',
      score: 0,
      mutedUntil: 0,
      warns: 0
    })
  }
  return g.get(userJid)
}

const SPAM_WINDOW_MS = 45 * 1000
const MUTE_SECONDS = 30
const WARN_THRESHOLD = 3
const MUTE_THRESHOLD = 5
const KICK_THRESHOLD = 8

/**
 * Procesa mensaje para filtro + spam.
 * Devuelve true si el mensaje fue "consumido" (no seguir con comandos).
 */
async function processModeration(msg, sock, jid) {
  if (!jid.endsWith('@g.us')) return false
  if (msg.key.fromMe) return false

  const settings = getSettings(jid)
  if (!settings.filter && !settings.spam) return false

  const user = senderJid(msg)
  if (isOwnerNumber(user)) return false

  // Comprobar si el bot y el usuario son admin (para no moderar admins)
  let botIsAdmin = false
  let userIsAdmin = false
  try {
    const meta = await sock.groupMetadata(jid)
    const botId = sock.user?.id?.split(':')[0] + '@s.whatsapp.net'
    const botAlt = sock.user?.id
    const participants = meta.participants || []
    const me = participants.find(p => p.id === botId || p.id === botAlt || (botAlt && p.id.includes(String(botAlt).split(':')[0])))
    const part = participants.find(p => p.id === user)
    botIsAdmin = !!(me && (me.admin === 'admin' || me.admin === 'superadmin'))
    userIsAdmin = !!(part && (part.admin === 'admin' || part.admin === 'superadmin'))
  } catch (_) {}

  if (userIsAdmin) return false

  const track = getUserTrack(jid, user)
  const now = Date.now()

  // Si está muteado temporalmente: borrar mensaje e ignorar
  if (track.mutedUntil > now) {
    if (botIsAdmin) {
      try { await sock.sendMessage(jid, { delete: msg.key }) } catch (_) {}
    }
    return true
  }

  // ---- Filtro de groserías ----
  if (settings.filter) {
    const text = (
      msg.message?.conversation ||
      msg.message?.extendedTextMessage?.text ||
      msg.message?.imageMessage?.caption ||
      msg.message?.videoMessage?.caption ||
      ''
    )
    if (text && containsBadWord(text)) {
      track.warns++
      track.score += 2
      if (botIsAdmin) {
        try { await sock.sendMessage(jid, { delete: msg.key }) } catch (_) {}
      }
      await sock.sendMessage(jid, {
        text: `⚠️ ${mentionTag(user)} lenguaje inapropiado detectado. Advertencia ${track.warns}.`,
        mentions: [user]
      })
      if (track.score >= KICK_THRESHOLD) {
        await applyPunishment(sock, jid, user, settings, botIsAdmin, track)
      }
      return true
    }
  }

  // ---- Anti-spam ----
  if (settings.spam) {
    const inner = msg.message || {}
    let isSticker = Boolean(inner.stickerMessage)
    let text = (
      inner.conversation ||
      inner.extendedTextMessage?.text ||
      inner.imageMessage?.caption ||
      inner.videoMessage?.caption ||
      ''
    ).trim().toLowerCase()

    // Reset suave por tiempo
    if (!track._lastAt || now - track._lastAt > SPAM_WINDOW_MS) {
      track.textCount = 0
      track.stickerCount = 0
      track.score = Math.max(0, track.score - 1)
    }
    track._lastAt = now

    if (isSticker) {
      const sid = inner.stickerMessage?.fileSha256
        ? Buffer.from(inner.stickerMessage.fileSha256).toString('hex').slice(0, 16)
        : (inner.stickerMessage?.url || 'stk')
      if (sid === track.lastStickerId) {
        track.stickerCount++
      } else {
        track.lastStickerId = sid
        track.stickerCount = 1
      }
      if (track.stickerCount >= 4) {
        track.score += 2
        await sock.sendMessage(jid, {
          text: `⚠️ ${mentionTag(user)} deja de spamear el mismo sticker.`,
          mentions: [user]
        })
      }
    } else if (text.length > 0) {
      if (text === track.lastText) {
        track.textCount++
      } else {
        track.lastText = text
        track.textCount = 1
      }
      if (track.textCount >= 4) {
        track.score += 2
        await sock.sendMessage(jid, {
          text: `⚠️ ${mentionTag(user)} deja de repetir el mismo mensaje.`,
          mentions: [user]
        })
      }
    }

    // Umbrales de castigo
    if (track.score >= MUTE_THRESHOLD && track.mutedUntil < now) {
      track.mutedUntil = now + MUTE_SECONDS * 1000
      await sock.sendMessage(jid, {
        text: `🔇 ${mentionTag(user)} suspendido temporalmente por spam (${MUTE_SECONDS}s).`,
        mentions: [user]
      })
    }
    if (track.score >= KICK_THRESHOLD) {
      await applyPunishment(sock, jid, user, settings, botIsAdmin, track)
      return true
    }
  }

  return false
}

async function applyPunishment(sock, jid, user, settings, botIsAdmin, track) {
  if (!botIsAdmin) {
    await sock.sendMessage(jid, {
      text: `⚠️ ${mentionTag(user)} ha excedido el límite de spam. (Necesito ser admin para expulsar)`,
      mentions: [user]
    })
    track.score = Math.max(0, track.score - 3)
    return
  }
  try {
    await sock.groupParticipantsUpdate(jid, [user], 'remove')
    const action = settings.banear ? 'baneado (expulsado)' : 'expulsado'
    await sock.sendMessage(jid, {
      text: `🚪 ${mentionTag(user)} fue *${action}* por exceso de spam/infracción.`,
      mentions: [user]
    })
    // reset
    track.score = 0
    track.warns = 0
    track.textCount = 0
    track.stickerCount = 0
    track.mutedUntil = 0
  } catch (e) {
    await sock.sendMessage(jid, {
      text: `No pude expulsar a ${mentionTag(user)}: ${e.message || 'error'}`,
      mentions: [user]
    })
  }
}

/**
 * Comandos de moderación: /filtro /spam /banear
 * Solo admins del grupo o dueño del bot.
 */
async function handleModerationCommands(cmd, msg, sock, jid, args) {
  const modCmds = ['/filtro', '/spam', '/banear', '/mod']
  if (!modCmds.includes(cmd)) return false

  if (!jid.endsWith('@g.us')) {
    await sock.sendMessage(jid, { text: 'Estos comandos solo funcionan en *grupos*.' }, { quoted: msg })
    return true
  }

  let senderIsAdmin = false
  let botIsAdmin = false
  try {
    const meta = await sock.groupMetadata(jid)
    const botId = sock.user?.id?.split(':')[0] + '@s.whatsapp.net'
    const botAlt = sock.user?.id
    const participants = meta.participants || []
    const me = participants.find(p => p.id === botId || p.id === botAlt || (botAlt && p.id.includes(String(botAlt).split(':')[0])))
    const sender = msg.key.participant || msg.key.remoteJid
    const senderPart = participants.find(p => p.id === sender)
    senderIsAdmin = !!(senderPart && (senderPart.admin === 'admin' || senderPart.admin === 'superadmin'))
    botIsAdmin = !!(me && (me.admin === 'admin' || me.admin === 'superadmin'))
  } catch (_) {}

  const ownerBot = isOwner(msg, isOwnerNumber)
  if (!senderIsAdmin && !ownerBot) {
    await sock.sendMessage(jid, { text: 'Solo *admins del grupo* o el dueño del bot pueden usar este comando.' }, { quoted: msg })
    return true
  }

  const settings = getSettings(jid)
  const arg = (args[1] || '').toLowerCase()

  if (cmd === '/mod') {
    await sock.sendMessage(jid, {
      text: `*Moderación del grupo*\n\n` +
        `• Filtro de groserías: *${settings.filter ? 'ON' : 'OFF'}*\n` +
        `• Anti-spam: *${settings.spam ? 'ON' : 'OFF'}*\n` +
        `• Banear (en vez de solo expulsar): *${settings.banear ? 'ON' : 'OFF'}*\n\n` +
        `Comandos:\n` +
        `/filtro on|off — Activa/desactiva filtro de palabras ofensivas (ES/EN + normalización).\n` +
        `/spam on|off — Detecta repetición de mensajes/stickers. Alerta → mute temporal → expulsión.\n` +
        `/banear on|off — Si está ON, al exceder spam se expulsa (ban efectivo).\n` +
        `\nEl bot debe ser *admin* del grupo para borrar mensajes y expulsar.`
    }, { quoted: msg })
    return true
  }

  if (cmd === '/filtro') {
    if (arg === 'on' || arg === '1' || arg === 'activar') {
      settings.filter = true
      await sock.sendMessage(jid, { text: '🛡️ *Filtro de moderación activado*.\nSe detectarán groserías en español e inglés (también con caracteres especiales).' }, { quoted: msg })
    } else if (arg === 'off' || arg === '0' || arg === 'desactivar') {
      settings.filter = false
      await sock.sendMessage(jid, { text: 'Filtro de moderación *desactivado*.' }, { quoted: msg })
    } else {
      await sock.sendMessage(jid, {
        text: `Filtro actual: *${settings.filter ? 'ON' : 'OFF'}*\nUso: /filtro on  |  /filtro off`
      }, { quoted: msg })
    }
    return true
  }

  if (cmd === '/spam') {
    if (arg === 'on' || arg === '1' || arg === 'activar') {
      settings.spam = true
      await sock.sendMessage(jid, {
        text: '🛡️ *Anti-spam activado*.\nRepetir el mismo mensaje o sticker varias veces genera alerta → suspensión temporal → expulsión.'
      }, { quoted: msg })
    } else if (arg === 'off' || arg === '0' || arg === 'desactivar') {
      settings.spam = false
      await sock.sendMessage(jid, { text: 'Anti-spam *desactivado*.' }, { quoted: msg })
    } else {
      await sock.sendMessage(jid, {
        text: `Anti-spam actual: *${settings.spam ? 'ON' : 'OFF'}*\nUso: /spam on  |  /spam off`
      }, { quoted: msg })
    }
    return true
  }

  if (cmd === '/banear') {
    if (arg === 'on' || arg === '1' || arg === 'activar') {
      settings.banear = true
      await sock.sendMessage(jid, {
        text: '🔨 *Modo banear activado*.\nCuando el spam exceda el límite, el usuario será expulsado del grupo.'
      }, { quoted: msg })
    } else if (arg === 'off' || arg === '0' || arg === 'desactivar') {
      settings.banear = false
      await sock.sendMessage(jid, { text: 'Modo banear *desactivado* (solo expulsión normal si aplica).' }, { quoted: msg })
    } else {
      await sock.sendMessage(jid, {
        text: `Banear actual: *${settings.banear ? 'ON' : 'OFF'}*\nUso: /banear on  |  /banear off\n\nNota: en WhatsApp la expulsión es la acción disponible; “banear” marca la intención de castigo más severo.`
      }, { quoted: msg })
    }
    return true
  }

  return true
}

module.exports = {
  processModeration,
  handleModerationCommands,
  getSettings,
  containsBadWord,
  normalizeForFilter
}
