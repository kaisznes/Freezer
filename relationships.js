'use strict'

const { getMentionedJids, mentionTag } = require('./utils/messages')
const { t } = require('./config')

const relationships = new Map() // jid -> { partner, type, since }
const pendingProposals = new Map() // targetJid -> { from, type, expires }

function getPartner(jid) {
  return relationships.get(jid) || null
}

function setRelationship(a, b, type) {
  const now = Date.now()
  relationships.set(a, { partner: b, type, since: now })
  relationships.set(b, { partner: a, type, since: now })
}

function clearRelationship(jid) {
  const rel = relationships.get(jid)
  if (!rel) return null
  relationships.delete(jid)
  relationships.delete(rel.partner)
  return rel
}

async function handleRelationships(cmd, msg, sock, jid) {
  const me = msg.key.participant || jid

  if (cmd === '/novios') {
    const mentioned = getMentionedJids(msg)
    if (!mentioned.length) {
      await sock.sendMessage(jid, { text: 'Uso: /novios @usuario' }, { quoted: msg })
      return true
    }
    const other = mentioned[0]
    if (me === other) {
      await sock.sendMessage(jid, { text: t('novios_self') }, { quoted: msg })
      return true
    }
    if (getPartner(me) || getPartner(other)) {
      await sock.sendMessage(jid, { text: t('novios_already') }, { quoted: msg })
      return true
    }
    setRelationship(me, other, 'novios')
    await sock.sendMessage(jid, {
      text: `${t('novios_ok')}\n\n${mentionTag(me)} 💕 ${mentionTag(other)}`,
      mentions: [me, other]
    }, { quoted: msg })
    return true
  }

  if (cmd === '/romper') {
    const rel = getPartner(me)
    if (!rel) {
      await sock.sendMessage(jid, { text: t('romper_none') }, { quoted: msg })
      return true
    }
    const mentioned = getMentionedJids(msg)
    if (mentioned.length && mentioned[0] !== rel.partner) {
      await sock.sendMessage(jid, { text: t('romper_none') }, { quoted: msg })
      return true
    }
    const partner = rel.partner
    clearRelationship(me)
    await sock.sendMessage(jid, {
      text: `${t('romper_ok')}\n\n${mentionTag(me)} 💔 ${mentionTag(partner)}`,
      mentions: [me, partner]
    }, { quoted: msg })
    return true
  }

  if (cmd === '/casarse') {
    const mentioned = getMentionedJids(msg)
    if (!mentioned.length) {
      await sock.sendMessage(jid, { text: 'Uso: /casarse @usuario' }, { quoted: msg })
      return true
    }
    const other = mentioned[0]
    if (me === other) {
      await sock.sendMessage(jid, { text: 'No puedes casarte contigo mismo.' }, { quoted: msg })
      return true
    }
    if (getPartner(me) || getPartner(other)) {
      await sock.sendMessage(jid, { text: t('novios_already') }, { quoted: msg })
      return true
    }
    if (pendingProposals.has(other)) {
      await sock.sendMessage(jid, { text: t('casarse_pending') }, { quoted: msg })
      return true
    }
    pendingProposals.set(other, {
      from: me,
      type: 'casarse',
      expires: Date.now() + 2 * 60 * 1000
    })
    await sock.sendMessage(jid, {
      text: t('casarse_propose', { from: mentionTag(me) }) + `\n\n${mentionTag(other)}`,
      mentions: [me, other]
    }, { quoted: msg })
    return true
  }

  if (cmd === '/aceptar') {
    const proposal = pendingProposals.get(me)
    if (!proposal || proposal.expires < Date.now()) {
      pendingProposals.delete(me)
      await sock.sendMessage(jid, { text: t('casarse_expired') }, { quoted: msg })
      return true
    }
    if (getPartner(me) || getPartner(proposal.from)) {
      pendingProposals.delete(me)
      await sock.sendMessage(jid, { text: t('novios_already') }, { quoted: msg })
      return true
    }
    setRelationship(proposal.from, me, 'casados')
    pendingProposals.delete(me)
    await sock.sendMessage(jid, {
      text: t('casarse_accepted', {
        a: mentionTag(proposal.from),
        b: mentionTag(me)
      }),
      mentions: [proposal.from, me]
    }, { quoted: msg })
    return true
  }

  if (cmd === '/rechazar') {
    const proposal = pendingProposals.get(me)
    if (!proposal || proposal.expires < Date.now()) {
      pendingProposals.delete(me)
      await sock.sendMessage(jid, { text: t('casarse_expired') }, { quoted: msg })
      return true
    }
    pendingProposals.delete(me)
    await sock.sendMessage(jid, {
      text: t('casarse_rejected', {
        a: mentionTag(proposal.from),
        b: mentionTag(me)
      }),
      mentions: [proposal.from, me]
    }, { quoted: msg })
    return true
  }

  if (cmd === '/pareja') {
    const rel = getPartner(me)
    if (!rel) {
      await sock.sendMessage(jid, { text: 'No tienes pareja actualmente.' }, { quoted: msg })
      return true
    }
    const tipo = rel.type === 'casados' ? 'casado/a con' : 'novio/a de'
    const dias = Math.floor((Date.now() - rel.since) / (24 * 60 * 60 * 1000))
    await sock.sendMessage(jid, {
      text: `${mentionTag(me)} está *${tipo}* ${mentionTag(rel.partner)}\nJuntos desde hace *${dias}* día(s).`,
      mentions: [me, rel.partner]
    }, { quoted: msg })
    return true
  }

  return false
}

module.exports = { handleRelationships, getPartner, relationships }
