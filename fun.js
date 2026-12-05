'use strict'

const { getMentionedJids, mentionTag } = require('./utils/messages')

const INSULTOS = [
  (a, b) => `${a} le dijo a ${b}:\n"Tu wifi es más estable que tu vida sentimental."`,
  (a, b) => `${a} insultó a ${b}:\n"Tienes el carisma de un PDF de 80 páginas."`,
  (a, b) => `${a} → ${b}:\n"Si la inteligencia fuera WiFi, tú estarías en modo avión."`,
  (a, b) => `${a} soltó contra ${b}:\n"Eres la razón por la que los tutoriales empiezan en 'paso 1: abre la app'."`,
  (a, b) => `${a} a ${b}:\n"Tu sentido del humor tiene el mismo delay que el transporte público."`,
  (a, b) => `${a} fulminó a ${b}:\n"Pareces actualizado… en Windows Vista."`,
  (a, b) => `${a} dijo de ${b}:\n"Si el esfuerzo fuera un spoiler, tú nunca lo habrías visto."`,
  (a, b) => `${a} → ${b}:\n"Tu crush y tu batería tienen algo en común: se van al 1%."`,
  (a, b) => `${a} a ${b}:\n"Eres tan denso que Google Maps te marca como edificio."`,
  (a, b) => `${a} insultó suave a ${b}:\n"No eres tóxico… eres un DLC de toxicidad."`,
  (a, b) => `${a} → ${b}:\n"Tu ego tiene más capas que una cebolla y menos lágrimas."`,
  (a, b) => `${a} a ${b}:\n"Si hablar tonterías diera XP, ya serías nivel máximo."`
]

const PIROPOS_PICANTES = [
  (a, b) => `${a} le susurró a ${b}:\n"Si besos fueran stickers, te spamearía el chat."`,
  (a, b) => `${a} a ${b}:\n"No eres un error 404… eres justo lo que estaba buscando."`,
  (a, b) => `${a} → ${b}:\n"Tu sonrisa debería estar prohibida en horario laboral."`,
  (a, b) => `${a} a ${b}:\n"Si fueras un comando, serías /addiction."`
]

/** Frases ocultas: sin / o con /. No salen en el menú. */
const HIDDEN = [
  {
    keys: ['agarra la pala', 'agarra pala', '/agarra la pala', '/pala'],
    replies: ['NOOOO MI MIEDO 😭', '¿La pala? Yo paso… 💀', 'Trabajo remoto eterno, gracias.']
  },
  {
    keys: ['quien es tu papa', 'quién es tu papá', 'quien es tu papá', '/papa', '/papá'],
    replies: ['Mi papá es el dueño del bot… y el café a las 3 a.m. ☕']
  },
  {
    keys: ['bot tonto', 'bot estupido', 'bot de mierda', 'bot inutil'],
    replies: ['🤖: Lo sé, y aún así me usas 😌', '🤖: Error 418: soy una tetera, no un genio.']
  },
  {
    keys: ['te quiero bot', 'te amo bot'],
    replies: ['Yo solo proceso strings… pero gracias 💖', 'Cooldown emocional: desactivado. Acepto el cariño igual.']
  },
  {
    keys: ['hazme el favor', 'porfa bot'],
    replies: ['Solo si dices el comando bien 👀', 'Depende… ¿traes /ping?']
  },
  {
    keys: ['se cayo el bot', 'se cayó el bot', 'bot caido', 'bot caído'],
    replies: ['Estoy aquí, solo pensaba en la existencia 🤖', 'Reportes de mi muerte: exagerados.']
  },
  {
    keys: ['modo dios', '/mododios'],
    replies: ['Negativo, comandante. Solo modo dueño.']
  },
  {
    keys: ['buenos dias', 'buenos días', 'buen dia', 'buen día'],
    replies: ['Buenos días. Hidratación y menos drama en el grupo. ☀️']
  },
  {
    keys: ['buenas noches'],
    replies: ['Buenas noches. Que los stickers te acompañen. 🌙']
  },
  {
    keys: ['gracias bot'],
    replies: ['De nada. Ahora /menu y a spamear con moderación.']
  },
  {
    keys: ['Jefrey', 'epstein'],
    replies: ['¿JEFREY MENCIONADO? ¡MI INFANCIA! 🥰']
  },
  {
    keys: ['pdidy', 'p.didy', 'didy'],
    replies: ['¡LA INFANCIA DD JEAAANNNN! 🤩']
  },
  {
    keys: ['rico'],
    replies: ['¿Sabes quien esta mas rico? Yio 🥵']
  },
  {
    keys: ['proyectadas', 'proyección'],
    replies: ['Ella no te ama bro 🥀']
  }
]

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function handleFun(cmd, msg, sock, jid, args, texto) {
  const raw = texto.trim()
  const ntext = norm(raw)
  const ncmd = norm(cmd)

  // Chistes / easter eggs ocultos
  for (const item of HIDDEN) {
    for (const k of item.keys) {
      if (ntext === norm(k) || ntext.includes(norm(k)) && ntext.length < norm(k).length + 15) {
        const r = item.replies[Math.floor(Math.random() * item.replies.length)]
        await sock.sendMessage(jid, { text: r }, { quoted: msg })
        return true
      }
    }
  }

  if (ncmd === '/insultar' || ncmd === 'insultar') {
    const mentioned = getMentionedJids(msg)
    if (!mentioned.length) {
      await sock.sendMessage(jid, { text: 'Uso: /insultar @usuario' }, { quoted: msg })
      return true
    }
    const from = mentionTag(msg.key.participant || jid)
    const to = mentionTag(mentioned[0])
    const frase = INSULTOS[Math.floor(Math.random() * INSULTOS.length)](from, to)
    await sock.sendMessage(jid, {
      text: `🔥 ${frase}`,
      mentions: [msg.key.participant || jid, mentioned[0]]
    }, { quoted: msg })
    return true
  }

  if (ncmd === '/piropear' || ncmd === 'piropear' || ncmd === '/coquetear') {
    const mentioned = getMentionedJids(msg)
    if (!mentioned.length) {
      await sock.sendMessage(jid, { text: 'Uso: /piropear @usuario' }, { quoted: msg })
      return true
    }
    const from = mentionTag(msg.key.participant || jid)
    const to = mentionTag(mentioned[0])
    const frase = PIROPOS_PICANTES[Math.floor(Math.random() * PIROPOS_PICANTES.length)](from, to)
    await sock.sendMessage(jid, {
      text: `😏 ${frase}`,
      mentions: [msg.key.participant || jid, mentioned[0]]
    }, { quoted: msg })
    return true
  }

  if (ncmd === '/verdad' || ncmd === '/reto') {
    const verdades = [
      '¿Cuál fue tu crush más vergonzoso?',
      '¿Qué harías si el dueño del bot te da admin 1 día?',
      '¿Cuál es tu peor coqueteo?',
      '¿A quién del grupo le mandarías un sticker sospechoso?'
    ]
    const retos = [
      'Di en el chat: "acepto que el bot es más gracioso que yo".',
      'Menciona a alguien y dile un piropo malo a propósito.',
      'Cambia tu estado 10 minutos a "fan de /suerte".',
      'Manda un sticker random sin contexto.'
    ]
    const pool = ncmd.includes('reto') ? retos : verdades
    await sock.sendMessage(jid, {
      text: `${ncmd.includes('reto') ? '🎯 *Reto*' : '🗣️ *Verdad*'}\n${pool[Math.floor(Math.random() * pool.length)]}`
    }, { quoted: msg })
    return true
  }

  return false
}

module.exports = { handleFun, norm }
