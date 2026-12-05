'use strict'

const HELP_DB = {
  s: `*/s* — Convierte imagen o video en sticker.

*Formas de usarlo:*
1. Envía una *imagen o video* y en el *caption* escribe /s
2. *Responde* (reply) a una imagen o video ya enviada escribiendo solo /s
3. /s https://enlace.com/imagen.jpg

Si responde a un video, el sticker saldrá animado (máx. duración configurada).
Si falla al responder, prueba enviando la imagen con /s en el mismo mensaje.`,

  sticker: 'Igual que /s. Ver */ayuda s*.',

  'wy-st': `*/wy-st <texto>* — Write Your Sticker.
Sticker con fondo blanco y texto negro centrado (estilo limpio).

Ejemplo:
/wy-st 67:0
/wy-st Hola mundo

Alias: /wyst · /texto
Ideal para frases cortas.`,

  texto: `Alias de */wy-st*. Ver */ayuda wy-st*.`,

  tts: `*/tts <texto>* — Convierte texto a voz (audio).

Ejemplo:
/tts Hola, esto es una prueba

Idioma por defecto: español. Máx. ~200 caracteres.`,

  clima: `*/clima <ciudad>* — Clima actual de una ciudad.

Ejemplo:
/clima Caracas
/clima Madrid
/clima Buenos Aires

Muestra temperatura, sensación térmica, humedad y condición.`,


  cancel: `*/cancel* — Cancela una operación en curso.

Formas de usarlo:
1. *Responde* al mensaje de progreso (la barra %) con /cancel
2. Escribe /cancel a secas para detener tu tarea actual

También sirve: /cancelar

Ejemplos:
• Estás creando un sticker con /s-a y te arrepientes → responde al progreso con /cancel
`,

  qr: `*/qr <texto o enlace>* — Genera un código QR y lo envía como sticker.

Muy útil en el móvil para:
• Compartir un enlace sin copiarlo
• Código WiFi: /qr WIFI:S:NombreRed;T:WPA;P:tuclave;;
• Cualquier texto corto

Ejemplos:
/qr https://wa.me/
/qr Hola desde Frezzer`,

  revelar: `*/revelar* — Revela una imagen, video o audio enviado como *una sola vista*.

Uso:
1. Alguien envía una foto o audio de “ver una vez”.
2. *Responde* a ese mensaje escribiendo /revelar
3. El bot reenvía el contenido de forma normal para que puedas guardarlo.

Alias: /reveal · /ver
Si el mensaje ya expiró en WhatsApp, no se podrá descargar.`,

  cut: `*/cut* — Recorta la imagen o video a cuadrado 1:1 (centrado).

Uso: *responde* a una imagen, video o *archivo/documento* de imagen/video con /cut.
También puedes enviar el media con /cut en el caption.
El resultado se envía de nuevo (imagen o video según el original).`,

  stimg: `*/stimg* — Convierte un sticker en imagen PNG.

Uso: *responde* a un sticker con /stimg.
Sirve para editar el sticker en otra app o guardarlo como foto.`,

  stmp4: `*/stmp4* _(beta)_ — Convierte un sticker (animado) en video MP4.

Uso: *responde* a un sticker con /stmp4.
Si el sticker tenía audio asociado (experimental), intenta incluirlo.`,

  toimg: `*/toimg* — Convierte sticker o imagen al formato de imagen normal.

Uso: *responde* a un sticker o imagen con /toimg.`,

  tovideo: `*/tovideo* — Convierte un sticker animado en video MP4.

Uso: *responde* a un sticker animado con /tovideo.`,



  vd: `*/vd <link>* — Descarga video o imagen desde un enlace.

Soporta (según disponibilidad): YouTube, TikTok, X/Twitter, Instagram, Pinterest, etc.

Ejemplo:
/vd https://www.youtube.com/watch?v=...

El archivo se envía al chat (límite de tamaño de WhatsApp).`,

  's-a': `*/s-a* — Experimental: sticker con audio.

WhatsApp/Baileys aún no dan soporte estable a stickers con sonido.
Recomendación: usa /s con un video corto para sticker animado (sin audio embebido).`,

  novios: `*/novios @usuario* — Forma pareja al instante (sin confirmación).

Ejemplo: /novios @Maria
No puedes ponerte de novio contigo mismo. Si ya tienes relación, usa /romper primero.`,

  casarse: `*/casarse @usuario* — Envía una propuesta de matrimonio.

El otro usuario debe responder en este chat con:
• /aceptar  (en menos de 2 minutos)
• /rechazar

Solo puede haber una propuesta pendiente a la vez por persona.`,

  aceptar: `*/aceptar* — Acepta la propuesta de matrimonio pendiente hacia ti.

Debes usarlo en el mismo chat donde te propusieron y antes de que expire (2 min).`,

  rechazar: `*/rechazar* — Rechaza la propuesta de matrimonio pendiente.`,

  romper: `*/romper* o */romper @usuario* — Termina tu relación actual.

Si no mencionas a nadie, rompe la relación que tengas activa.`,

  pareja: `*/pareja* — Muestra con quién estás y desde cuándo (si tienes relación).`,

  '8ball': `*/8ball <pregunta>* — La bola 8 mágica responde al azar.

Ejemplo: /8ball ¿Aprobaré el examen?`,

  ship: `*/ship @u1 @u2* — Porcentaje de compatibilidad romántica al azar entre dos personas.

También puedes usarlo sin menciones en algunos casos; lo ideal es mencionar a dos usuarios.`,

  gay: `*/gay [@usuario]* — Medidor de porcentaje (broma).

Sin mención se aplica a ti. Solo para diversión en el grupo.`,

  dado: `*/dado* — Tira un dado del 1 al 6.`,

  moneda: `*/moneda* — Cara o cruz al azar.`,

  elegir: `*/elegir opción1 | opción2 | opción3* — El bot elige una al azar.

Ejemplo: /elegir pizza | hamburguesa | tacos
Separa las opciones con el carácter |`,

  link: `*/link* — Muestra el enlace de invitación del grupo.

El bot debe ser *administrador* del grupo.`,

  admins: `*/admins* — Lista a los administradores del grupo con mención.`,

  todos: `*/todos <mensaje>* — Menciona a todos los participantes.

Solo admins del grupo (o el dueño del bot).
Ejemplo: /todos Reunión en 10 minutos`,

  abrir: `*/abrir* — Abre el grupo para que todos puedan escribir.

Requiere que tú y el bot sean admins.`,

  cerrar: `*/cerrar* — Cierra el grupo: solo admins pueden escribir.

Requiere que tú y el bot sean admins.`,

  kick: `*/kick @usuario* — Expulsa a un miembro del grupo.

Requiere que tú y el bot sean admins.
No se puede expulsar al dueño del bot.`,

  filtro: `*/filtro on|off* — Activa o desactiva el filtro de groserías.

Detecta palabras ofensivas en español e inglés, también con tildes o caracteres raros (normalización).
Si está ON y alguien escribe una grosería, el bot intenta borrar el mensaje y avisa.
Solo admins del grupo o dueño del bot.`,

  spam: `*/spam on|off* — Anti-spam de mensajes y stickers repetidos.

Si alguien repite el mismo texto o el mismo sticker varias veces:
1. Alerta
2. Suspensión temporal (~30 s; el bot borra sus mensajes si es admin)
3. Expulsión si sigue

Solo admins del grupo o dueño del bot.`,

  banear: `*/banear on|off* — Cuando el anti-spam llega al límite, expulsa al usuario.

En WhatsApp la acción disponible es expulsar (remove). “Banear” marca la intención de castigo más severo.
Solo admins del grupo o dueño del bot.`,

  mod: `*/mod* — Muestra si en este grupo están activos:
• Filtro de groserías
• Anti-spam
• Banear al exceder

Útil para ver el estado rápido sin cambiar nada.`,

  estado: `*/estado* — Resumen de lo que está ON u OFF (global y de este grupo).

Incluye cooldown, límite de stickers, privado, filtro, spam, etc.`,

  traducir: `*/traducir <idioma_origen> <idioma_destino> <texto>*

Ejemplo:
/traducir es en Hola, ¿cómo estás?
/traducir en es Hello world

Códigos comunes: es, en, pt, fr, it, de, ja, ko, zh…
Alias: /tr`,

  tr: 'Alias de /traducir. Ver */ayuda traducir*.',

  ayuda: `*/ayuda <comando>* — Explica un comando con detalle.

Ejemplos:
/ayuda s
/ayuda qr
/ayuda casarse
/ayuda filtro

Si no recuerdas el nombre exacto, escribe /ayuda y una parte del nombre.`,

  menu: `*/menu* — Menú por *categorías*.

Te muestra las secciones:
• /m-stickers · /m-utilidad · /m-relaciones
• /m-juegos · /m-grupos · /m-mod

Desde ahí eliges la categoría que quieras ver.`,

  menuglobal: `*/menuglobal* — Lista *completa* de todos los comandos del bot.

Envía la imagen de Freezer junto con el listado global bien organizado.
También funciona: /menúglobal · /globalmenu · /menug`,

  'm-stickers': `*/m-stickers* — Lista de comandos de stickers y media.`,
  'm-utilidad': `*/m-utilidad* — Lista de comandos de utilidad.`,
  'm-relaciones': `*/m-relaciones* — Lista de comandos de relaciones.`,
  'm-juegos': `*/m-juegos* — Lista de comandos de juegos y diversión.`,
  'm-grupos': `*/m-grupos* — Lista de comandos de grupo.`,
  'm-mod': `*/m-mod* — Lista de comandos de moderación.`,

  menuadmin: `*/menuadmin* — Menú de administrador (solo dueño del bot).

Cooldown, límites, bot on/off por grupo, pack, avisos, herramientas VIP.
También: /menua`,

  cooldown: `*/cooldown 1|2|3|4* — Nivel de espera entre comandos (solo dueño).

1 · Rápido
2 · Normal
3 · Estricto (uno tras otro)
4 · Máximo (tiempos personalizables con /cdsticker y /cdmsg)`,

  cdsticker: `*/cdsticker <segundos>* — En modo cooldown 4, segundos mínimos entre stickers (solo dueño).`,

  cdmsg: `*/cdmsg <segundos>* — En modo cooldown 4, segundos entre comandos normales (solo dueño).`,

  botoff: `*/botoff* — Desactiva el bot *en este grupo* (solo dueño).

Los miembros dejan de recibir respuestas hasta /boton.`,

  boton: `*/boton* — Reactiva el bot en este grupo (solo dueño).`,

  grupos: `*/grupos* — Lista los grupos donde el bot está desactivado (solo dueño).`,

  privado: `*/privado on|off* — Permite o bloquea el uso de comandos en chat privado (solo dueño).`,

  creador: `*/creador* — Muestra el número del dueño configurado y datos del pack de stickers.`,

  vdmp3: `*/vdmp3* — Convierte un video a MP3.

Uso: responde a un video con /vdmp3.
Alias: /tomp3 · /mp3`,

  "s-a": `*/s-a* — Sticker animado con audio.

Responde a un *video* (o envíalo con /s-a en el caption).
El bot crea el sticker y envía el audio junto.

Alias del pack con sonido; /stmp4 puede recuperar el audio.`,

  grok: 'Easter egg 👀'
}

function normalizeKey(s) {
  return String(s || '').toLowerCase().replace(/^\//, '').trim()
}

async function handleHelp(cmd, msg, sock, jid, args, texto) {
  if (cmd === '/ayuda' || cmd === '/helpbot' || cmd === '/como') {
    const key = normalizeKey(args[1] || '')
    if (!key) {
      await sock.sendMessage(jid, {
        text: `🤖 *Mini guía del bot*\n\nPregúntame por un comando:\n• /ayuda s\n• /ayuda casarse\n• /ayuda cooldown\n• /ayuda traducir\n\nO usa:\n• */menu* → categorías\n• */menuglobal* → lista completa`
      }, { quoted: msg })
      return true
    }
    const info = HELP_DB[key]
    if (!info) {
      // búsqueda parcial
      const found = Object.keys(HELP_DB).filter(k => k.includes(key) || key.includes(k))
      if (found.length) {
        await sock.sendMessage(jid, {
          text: `No encontré *${key}* exacto. ¿Quizá?\n` + found.map(f => `• /ayuda ${f}`).join('\n')
        }, { quoted: msg })
      } else {
        await sock.sendMessage(jid, {
          text: `No tengo info de *${key}*.\nPrueba /menu o /ayuda s`
        }, { quoted: msg })
      }
      return true
    }
    await sock.sendMessage(jid, { text: `📖 *Ayuda*\n\n${info}` }, { quoted: msg })
    return true
  }

  // Preguntas en lenguaje natural ligeras
  if (cmd === '/bot' || texto.toLowerCase().startsWith('como uso') || texto.toLowerCase().startsWith('cómo uso')) {
    const q = texto.toLowerCase()
    let key = null
    for (const k of Object.keys(HELP_DB)) {
      if (q.includes(k) || q.includes('/' + k)) { key = k; break }
    }
    if (key && HELP_DB[key]) {
      await sock.sendMessage(jid, { text: `🤖 ${HELP_DB[key]}` }, { quoted: msg })
      return true
    }
    if (cmd === '/bot') {
      await sock.sendMessage(jid, {
        text: '🤖 Soy la guía del bot.\nUsa */ayuda <comando>* o */menu*.'
      }, { quoted: msg })
      return true
    }
  }

  return false
}

module.exports = { handleHelp, HELP_DB }
