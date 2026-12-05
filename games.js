'use strict'

const { getMentionedJids, mentionTag, unwrapMessage } = require('./utils/messages')
const path = require('path')
const { spawn } = require('child_process')

function runPythonGame(kind, data = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON || 'python3', [path.join(__dirname, 'python', 'main.py')], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', err = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { err += chunk })
    child.on('error', reject)
    child.on('close', code => {
      if (code !== 0) return reject(new Error(err.trim() || 'No se pudo iniciar Python.'))
      try { const r = JSON.parse(out); if (!r.ok) return reject(new Error(r.error || 'Error del minijuego.')); resolve(r.result) }
      catch (_) { reject(new Error('Respuesta inválida del minijuego.')) }
    })
    child.stdin.end(JSON.stringify({ command: 'minigame', kind, ...data }))
  })
}

const BOLA8 = [
  'Sí, definitivamente.', 'Es cierto.', 'Sin duda.', 'Sí, absolutamente.',
  'Puedes contar con ello.', 'Como yo lo veo, sí.', 'Lo más probable.',
  'Las perspectivas son buenas.', 'Sí.', 'Las señales apuntan a que sí.',
  'Respuesta confusa, intenta de nuevo.', 'Pregunta más tarde.',
  'Mejor no te lo digo ahora.', 'No se puede predecir ahora.',
  'Concéntrate y pregunta de nuevo.', 'No cuentes con ello.',
  'Mi respuesta es no.', 'Mis fuentes dicen que no.',
  'Las perspectivas no son buenas.', 'Muy dudoso.'
]

const PROYECTARSE = [
  'Cuando estas en clase y tu pluma deja de escribir y recuerdas quien también lo hizo.',
  'me pinté de azul pero ni así pude estar Azu-lado',
  'No tengo el sticker como tampoco a ella.',
  'Cuando te vuelves electricista pero ni asi logras conectar con ella',
  'seré mecánico y aún así no puedo reparar el vacío qué me dejo.',
  'para que sirve estudiar inglés si hablábamos el mismo idioma y no nos supimos entender...',
  'Te salio en para ti✔️Ella nunca fue para ti❌️.'
]

function pctBar(n) {
  const filled = Math.round(n / 10)
  return '█'.repeat(filled) + '░'.repeat(10 - filled)
}

function randomPct() {
  return Math.floor(Math.random() * 101)
}

const ACCIONES = {
  '/suerte': [
    (a, b) => `✨ Hoy la suerte de ${b} está en un *${randomPct()}%*.\n¿Se atreverá a probar suerte?`,
    (a, b) => `🍀 ${b} tiene una racha increíble hoy. ¡Aprovéchala!`,
    (a, b) => `😅 La suerte de ${b} anda un poco baja… mejor no apuestes hoy.`
  ],
  '/beso': [
    (a, b) => `😘 ${a} se acercó y le dio un beso a ${b}.\nEl ambiente se puso tierno.`,
    (a, b) => `💋 ${a} besó a ${b} con mucho cariño.\n¿Será el inicio de algo?`,
    (a, b) => `😚 ${a} robó un beso rápido a ${b}.\n${b} se quedó sorprendido/a.`
  ],
  '/golpe': [
    (a, b) => `👊 ${a} le metió un golpe a ${b}.\n¡Eso tuvo que doler!`,
    (a, b) => `💥 ${a} no se aguantó y golpeó a ${b}.\nLa tensión se siente.`,
    (a, b) => `🥊 ${a} soltó un puñetazo certero a ${b}.`
  ],
  '/abrazo': [
    (a, b) => `🤗 ${a} abrazó fuerte a ${b}.\nA veces un abrazo lo arregla todo.`,
    (a, b) => `💙 ${a} le dio un abrazo largo a ${b}.\nSe notaba que lo necesitaba.`,
    (a, b) => `🫂 ${a} envolvió a ${b} en un abrazo cálido.`
  ],
  '/matar': [
    (a, b) => `💀 ${a} eliminó a ${b} del chat…\n(es solo un juego, ¿verdad?)`,
    (a, b) => `☠️ ${a} empujó a ${b} por un barranco imaginario.`,
    (a, b) => `🔪 ${a} “mató” a ${b}. Respeta, era broma.`
  ],
  '/bailar': [
    (a, b) => `💃 ${a} sacó a bailar a ${b}.\nLa pista es de ustedes dos.`,
    (a, b) => `🕺 ${a} y ${b} armaron la fiesta.\nNadie se queda quieto.`,
    (a, b) => `🎶 ${a} hizo bailar a ${b} sin parar.`
  ],
  '/patada': [
    (a, b) => `🦵 ${a} le metió una patada a ${b}.\n¡Directo al aire!`,
    (a, b) => `💥 ${a} pateó a ${b} hasta el otro lado del grupo.`
  ],
  '/cachetada': [
    (a, b) => `👋 ${a} le dio una cachetada a ${b}.\nEl sonido se escuchó en todo el chat.`,
    (a, b) => `😤 ${a} soltó una bofetada a ${b}. Drama nivel telenovela.`
  ],
  '/nalgada': [
    (a, b) => `🍑 ${a} le dio una nalgada a ${b}.\n${b} no se lo esperaba.`,
    (a, b) => `😳 ${a} sorprendió a ${b} con una nalgada rápida.`
  ],
  '/acariciar': [
    (a, b) => `🥰 ${a} acarició el cabello de ${b}.\nMomento suave.`,
    (a, b) => `✋ ${a} pasó la mano con cariño por ${b}.`
  ],
  '/mordida': [
    (a, b) => `🧛 ${a} mordió suavemente a ${b}.\n¿Juguetón o vampiro?`,
    (a, b) => `😬 ${a} le clavó los dientes a ${b} (de broma… esperamos).`
  ],
  '/mirada': [
    (a, b) => `👀 ${a} le lanzó una mirada intensa a ${b}.\nSe cortó el aire.`,
    (a, b) => `😳 ${a} no puede dejar de mirar a ${b}.`
  ],
  '/grito': [
    (a, b) => `📢 ${a} le gritó a ${b} con todas sus fuerzas.`,
    (a, b) => `😱 ${a} soltó un grito hacia ${b}. Todo el grupo se enteró.`
  ],

  '/bañate': [
    (a, b) => `🚿 ${a} le gritó a ${b}: ¡Báñate ya!\nHuele a aventura… demasiado.`,
    (a, b) => `🛁 ${a} empujó a ${b} hacia la ducha.\n¡Jabón y dignidad!`
  ],
  '/banate': [
    (a, b) => `🚿 ${a} ordenó a ${b} bañarse ahora mismo.`
  ],
  '/duerme': [
    (a, b) => `😴 ${a} mandó a dormir a ${b}.\nMañana será otro día.`,
    (a, b) => `🛏️ ${b} recibió la orden de ${a}: a la cama.`
  ],
  '/estudia': [
    (a, b) => `📚 ${a} le dijo a ${b} que estudie.\nLos exámenes no se aprueban solos.`
  ],
  '/come': [
    (a, b) => `🍽️ ${a} invitó (a la fuerza) a comer a ${b}.`
  ],
  '/corre': [
    (a, b) => `🏃 ${a} hizo correr a ${b} por todo el chat.`
  ],
  '/salta': [
    (a, b) => `🤸 ${a} retó a ${b} a saltar lo más alto posible.`
  ],
  '/llora': [
    (a, b) => `😭 ${a} hizo llorar a ${b} (de la risa… o no).`
  ],
  '/rie': [
    (a, b) => `😂 ${a} sacó una carcajada a ${b}.`
  ],
  '/saluda': [
    (a, b) => `👋 ${a} saludó a ${b} con mucha energía.`
  ],
  '/despide': [
    (a, b) => `🖐️ ${a} se despidió de ${b}. Hasta pronto.`
  ],
  '/abofetea': [
    (a, b) => `👋 ${a} abofeteó a ${b}. Drama nivel novela.`
  ],
  '/empuja': [
    (a, b) => `🫱 ${a} empujó a ${b}. ¡Cuidado con la caída!`
  ],
  '/apunta': [
    (a, b) => `👉 ${a} apuntó directamente a ${b}. Todos miran.`
  ]
}

const MEDIDORES = {
  '/gay': {
    label: 'gay',
    comments: [
      [0, 'BROOO QUE HETERO ◼️'],
      [25, 'Casi nada de gay eres'],
      [50, 'Uyyyy estás subiendo'],
      [75, 'Nivel demasiado alto'],
      [90, 'Lo suponía 🏳️‍🌈'],
      [99, 'Te perdimos bro 🏳️‍🌈🥀'],
      [100, 'GAY DE POR VIDA 🏳️‍🌈']
    ]
  },
  '/simp': {
    label: 'SIMP',
    comments: [
      [0, 'El más normal del grupo'],
      [25, 'Casi nada de simp'],
      [50, 'Vas subiendo de nivel'],
      [75, 'Nivel de simp preocupante'],
      [90, 'Tremendo SIMP'],
      [99, 'Qué SIMPático 😂'],
      [100, '¡ALERTA DE SIMP PROFESIONAL!']
    ]
  },
  '/amor': {
    label: 'de amor',
    comments: [
      [0, 'Corazón de piedra 🧊'],
      [25, 'Poco romanticón'],
      [50, 'Hay química'],
      [75, 'Bastante enamoradizo'],
      [90, 'Cupido está orgulloso'],
      [100, 'Amor puro e infinito 💕']
    ]
  },
  '/inteligencia': {
    label: 'inteligente',
    comments: [
      [0, '¿En serio?'],
      [25, 'Le falta un tornillo'],
      [50, 'Promedio del grupo'],
      [75, 'Bastante listo/a'],
      [90, 'Genio en potencia'],
      [100, 'Einstein reencarnado 🧠']
    ]
  },
  '/pendejo': {
    label: 'pendejo',
    comments: [
      [0, 'Nada de pendejo'],
      [25, 'Un poquito nomás'],
      [50, 'Regular'],
      [75, 'Bien pendejo'],
      [90, 'Pendejo certificado'],
      [100, 'Pendejo nivel dios 🤡']
    ]
  },
  '/cringe': {
    label: 'cringe',
    comments: [
      [0, 'Cero cringe, respeto'],
      [25, 'Un poco incómodo'],
      [50, 'Cringe moderado'],
      [75, 'Bastante cringe'],
      [90, 'Cringe total'],
      [100, 'Borra tu historial 😭']
    ]
  },
  '/based': {
    label: 'based',
    comments: [
      [0, 'Nada based'],
      [25, 'Poco based'],
      [50, 'Basado a medias'],
      [75, 'Bastante based'],
      [90, 'Muy based'],
      [100, 'BASED KING 👑']
    ]
  },
  '/frio': {
    label: 'frío',
    comments: [
      [0, 'Corazón caliente'],
      [25, 'Un poco distante'],
      [50, 'Temperatura ambiente'],
      [75, 'Bastante frío'],
      [90, 'Hielo puro'],
      [100, 'Antártida personal ❄️']
    ]
  },
  '/calor': {
    label: 'de calor',
    comments: [
      [0, 'Muy frío'],
      [25, 'Tibio'],
      [50, 'Calentito'],
      [75, 'Bastante caliente'],
      [90, 'Fuego'],
      [100, 'VOLCÁN 🔥']
    ]
  },
  '/iq': {
    label: 'IQ',
    comments: [
      [0, 'Hermano eres literalmente el mas pendejo del mundo 🥀'],
      [25, 'Te falta cerebro'],
      [50, 'mas o menos'],
      [75, 'Eres inteligente'],
      [90, 'DIOS QUE PERSONA MAS INTELIGENTE'],
      [100, '¡OMG IS ALBERT EINSTEIN! 🧠']
    ]
  },

  '/rico': { label: '💰 rico', comments: [[20,'Ni monedas'],[50,'Algo hay'],[80,'Buena plata'],[100,'Magnate']] },
  '/pobre': { label: '🪙 pobre', comments: [[30,'Ajustado'],[60,'Tirando'],[100,'Quiebra total']] },
  '/feo': { label: '🙈 feo', comments: [[30,'Se salva'],[70,'Difícil'],[100,'Leyenda urbana']] },
  '/bonito': { label: '✨ bonito', comments: [[30,'Normal'],[70,'Guapo/a'],[100,'Modelo']] },
  '/alto': { label: '📏 alto', comments: [[40,'Bajo'],[70,'Promedio'],[100,'Torre']] },
  '/bajo': { label: '📐 bajo', comments: [[40,'Normal'],[70,'Chiquito'],[100,'Hormiga']] },
  '/tonto': { label: '🤪 tonto', comments: [[30,'Listo'],[70,'Se pasa'],[100,'Nivel boss']] },
  '/crack': { label: '🏆 crack', comments: [[30,'Aprendiz'],[70,'Bueno'],[100,'Dios del chat']] },
  '/virgen': { label: '😇 virgen', comments: [[20,'Experto'],[60,'Dudoso'],[100,'Puro legendario']] },
  '/ligon': { label: '😏 ligón', comments: [[30,'Tímido'],[70,'Coqueto'],[100,'Imparable']] },

}

async function handleGames(cmd, msg, sock, jid, args, texto) {
  const miniGames = {
    '/8ball': async () => runPythonGame('8ball', { question: args.slice(1).join(' ') }),
    '/dado': async () => runPythonGame('dado'),
    '/moneda': async () => runPythonGame('moneda'),
    '/elegir': async () => runPythonGame('elegir', { choices: args.slice(1).join(' ') })
  }
  if (miniGames[cmd]) {
    try {
      const text = await miniGames[cmd]()
      await sock.sendMessage(jid, { text }, { quoted: msg })
    } catch (e) {
      await sock.sendMessage(jid, { text: e.message || 'No se pudo ejecutar el minijuego.' }, { quoted: msg })
    }
    return true
  }
  // 8ball
  if (cmd === '/8ball') {
    const pregunta = args.slice(1).join(' ')
    if (!pregunta) {
      await sock.sendMessage(jid, { text: 'Uso: /8ball ¿tu pregunta?' }, { quoted: msg })
      return true
    }
    const resp = BOLA8[Math.floor(Math.random() * BOLA8.length)]
    await sock.sendMessage(jid, {
      text: `🎱 *Bola 8*\n\nPregunta: ${pregunta}\nRespuesta: *${resp}*`
    }, { quoted: msg })
    return true
  }

  // Acciones
  if (ACCIONES[cmd]) {
    const mentioned = getMentionedJids(msg)
    if (!mentioned.length) {
      await sock.sendMessage(jid, { text: `Debes mencionar a alguien.\nEjemplo: ${cmd} @usuario` }, { quoted: msg })
      return true
    }
    const target = mentioned[0]
    const from = mentionTag(msg.key.participant || jid)
    const to = mentionTag(target)
    const frases = ACCIONES[cmd]
    const frase = frases[Math.floor(Math.random() * frases.length)](from, to)
    await sock.sendMessage(jid, {
      text: frase,
      mentions: [msg.key.participant || jid, target]
    }, { quoted: msg })
    return true
  }

  // Medidores
  if (MEDIDORES[cmd]) {
    const innerMsg = unwrapMessage(msg.message)
    const mentioned = getMentionedJids(msg)[0] || innerMsg?.extendedTextMessage?.contextInfo?.mentionedJid?.[0]
    const sender = msg.key.participant || msg.key.remoteJid
    const targetJid = mentioned || sender
    const pct = randomPct()
    const tag = mentionTag(targetJid)
    const cfg = MEDIDORES[cmd]
    let comentario = cfg.comments[cfg.comments.length - 1][1]
    for (const [max, text] of cfg.comments) {
      if (pct <= max) { comentario = text; break }
    }
    await sock.sendMessage(jid, {
      text: `${tag} es un *${pct}%* ${cfg.label}\n[${pctBar(pct)}]\n${comentario}`,
      mentions: [targetJid]
    }, { quoted: msg })
    return true
  }

  // Ship
  if (cmd === '/ship') {
    const mentioned = getMentionedJids(msg)
    if (mentioned.length < 2) {
      await sock.sendMessage(jid, { text: 'Uso: /ship @usuario1 @usuario2' }, { quoted: msg })
      return true
    }
    const a = mentioned[0]
    const b = mentioned[1]
    const pct = randomPct()
    let comentario = 'No hay mucha química 🧊'
    if (pct > 80) comentario = '¡Pareja perfecta! 💕'
    else if (pct > 60) comentario = 'Hay potencial ✨'
    else if (pct > 40) comentario = 'Podría funcionar…'
    else if (pct > 20) comentario = 'Difícil, pero no imposible'
    await sock.sendMessage(jid, {
      text: `💘 *Ship*\n${mentionTag(a)} ❤️ ${mentionTag(b)}\n\nCompatibilidad: *${pct}%*\n[${pctBar(pct)}]\n${comentario}`,
      mentions: [a, b]
    }, { quoted: msg })
    return true
  }

  // Proyectarse
  if (cmd === '/proyectarse') {
    const innerMsg = unwrapMessage(msg.message)
    const mentioned = getMentionedJids(msg)[0] || innerMsg?.extendedTextMessage?.contextInfo?.mentionedJid?.[0]
    const quotedSender = innerMsg?.extendedTextMessage?.contextInfo?.participant
    const sender = msg.key.participant || msg.key.remoteJid
    const targetJid = mentioned || quotedSender || sender
    const frase = PROYECTARSE[Math.floor(Math.random() * PROYECTARSE.length)]
    await sock.sendMessage(jid, {
      text: `🎭 *PROYECTADA ACTIVADA*\n\n${mentionTag(targetJid)} → *"${frase}"*`,
      mentions: [targetJid]
    }, { quoted: msg })
    return true
  }

  return false
}

module.exports = { handleGames }
