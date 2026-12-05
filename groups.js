'use strict'

const { isOwnerNumber, t } = require('./config')
const { isOwner, getMentionedJids, mentionTag } = require('./utils/messages')

async function handleGroups(cmd, msg, sock, jid, args) {
  const groupCmds = ['/link', '/admins', '/todos', '/grupo', '/cerrar', '/abrir', '/kick']
  if (!groupCmds.includes(cmd)) return false

  if (!jid.endsWith('@g.us')) {
    await sock.sendMessage(jid, { text: 'Este comando solo funciona en *grupos*.' }, { quoted: msg })
    return true
  }

  if (cmd === '/grupo') {
    await sock.sendMessage(jid, {
      text: `*Comandos de grupo*
• /link — Enlace de invitación del grupo
• /admins — Lista de administradores
• /todos <texto> — Menciona a todos con un mensaje
• /abrir — Abrir grupo (solo admins del grupo + dueño bot)
• /cerrar — Cerrar grupo (solo admins del grupo + dueño bot)
• /kick @user — Expulsar (requiere bot admin)`
    }, { quoted: msg })
    return true
  }

  try {
    const meta = await sock.groupMetadata(jid)
    const botId = sock.user?.id?.split(':')[0] + '@s.whatsapp.net'
    const botAlt = sock.user?.id
    const participants = meta.participants || []
    const me = participants.find(p => p.id === botId || p.id === botAlt || (botAlt && p.id.includes(String(botAlt).split(':')[0])))
    const sender = msg.key.participant || msg.key.remoteJid
    const senderPart = participants.find(p => p.id === sender)
    const senderIsAdmin = !!(senderPart && (senderPart.admin === 'admin' || senderPart.admin === 'superadmin'))
    const botIsAdmin = !!(me && (me.admin === 'admin' || me.admin === 'superadmin'))
    const ownerBot = isOwner(msg, isOwnerNumber)

    if (cmd === '/link') {
      if (!botIsAdmin && !ownerBot) {
        await sock.sendMessage(jid, { text: 'Necesito ser *admin* del grupo para obtener el enlace.' }, { quoted: msg })
        return true
      }
      try {
        const code = await sock.groupInviteCode(jid)
        await sock.sendMessage(jid, {
          text: `🔗 *Enlace del grupo*\nhttps://chat.whatsapp.com/${code}`
        }, { quoted: msg })
      } catch (e) {
        await sock.sendMessage(jid, { text: 'No pude obtener el enlace. ¿Soy admin?' }, { quoted: msg })
      }
      return true
    }

    if (cmd === '/admins') {
      const admins = participants.filter(p => p.admin === 'admin' || p.admin === 'superadmin')
      if (!admins.length) {
        await sock.sendMessage(jid, { text: 'No hay administradores listados.' }, { quoted: msg })
        return true
      }
      const lista = admins.map((a, i) => `${i + 1}. ${mentionTag(a.id)}`).join('\n')
      await sock.sendMessage(jid, {
        text: `*Administradores del grupo*\n\n${lista}`,
        mentions: admins.map(a => a.id)
      }, { quoted: msg })
      return true
    }

    if (cmd === '/todos') {
      if (!senderIsAdmin && !ownerBot) {
        await sock.sendMessage(jid, { text: 'Solo admins del grupo (o el dueño del bot) pueden usar /todos.' }, { quoted: msg })
        return true
      }
      const texto = args.slice(1).join(' ').trim() || '📢 Atención a todos'
      const ids = participants.map(p => p.id)
      await sock.sendMessage(jid, {
        text: texto,
        mentions: ids
      }, { quoted: msg })
      return true
    }

    if (cmd === '/cerrar' || cmd === '/abrir') {
      if (!senderIsAdmin && !ownerBot) {
        await sock.sendMessage(jid, { text: 'Solo admins del grupo pueden usar este comando.' }, { quoted: msg })
        return true
      }
      if (!botIsAdmin) {
        await sock.sendMessage(jid, { text: 'Necesito ser *admin* del grupo.' }, { quoted: msg })
        return true
      }
      const announce = cmd === '/cerrar'
      await sock.groupSettingUpdate(jid, announce ? 'announcement' : 'not_announcement')
      await sock.sendMessage(jid, {
        text: announce
          ? '🔒 Grupo *cerrado*: solo admins pueden escribir.'
          : '🔓 Grupo *abierto*: todos pueden escribir.'
      }, { quoted: msg })
      return true
    }

    if (cmd === '/kick') {
      if (!senderIsAdmin && !ownerBot) {
        await sock.sendMessage(jid, { text: 'Solo admins pueden expulsar.' }, { quoted: msg })
        return true
      }
      if (!botIsAdmin) {
        await sock.sendMessage(jid, { text: 'Necesito ser *admin* del grupo.' }, { quoted: msg })
        return true
      }
      const mentioned = getMentionedJids(msg)
      if (!mentioned.length) {
        await sock.sendMessage(jid, { text: 'Uso: /kick @usuario' }, { quoted: msg })
        return true
      }
      const target = mentioned[0]
      if (isOwnerNumber(target)) {
        await sock.sendMessage(jid, { text: 'No puedo expulsar al dueño del bot.' }, { quoted: msg })
        return true
      }
      await sock.groupParticipantsUpdate(jid, [target], 'remove')
      await sock.sendMessage(jid, {
        text: `🚪 ${mentionTag(target)} fue expulsado del grupo.`,
        mentions: [target]
      }, { quoted: msg })
      return true
    }
  } catch (e) {
    console.error('Error grupos:', e)
    await sock.sendMessage(jid, { text: 'Error en comando de grupo: ' + (e.message || '') }, { quoted: msg })
  }
  return true
}

module.exports = { handleGroups }
