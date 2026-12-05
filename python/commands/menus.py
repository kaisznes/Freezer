"""Generación de menús de texto; no depende de WhatsApp ni de Baileys."""

CATEGORIES = {
    "stickers": """✦ *STICKERS Y MEDIA*
━━━━━━━━━━━━━━━━━━

*/h* — Imagen/video → sticker
   (caption */s* o responde al media)
*/s <link>* — Link → sticker
*/vrit <texto>* — Sticker texto (fondo blanco)
*/qr <texto>* — Código QR
*/cut* — Recorte cuadrado 1:1
*/stimg* — Sticker → PNG
*/stmp4* — Sticker → MP4
*/toimg* — A imagen
*/tovideo* — Sticker animado → MP4
*/vd <link>* — Descargar media
*/s-a* — Sticker con audio
*/tts <texto>* — Texto a voz (audio)
*/pin <texto> [n]* — Buscar imágenes _(beta)_
*/vdmp3* — Video → MP3
*/revelar* — Ver “una sola vista”

_Detalle:_ */ayuda s*""",
    "utilidad": """✦ *UTILIDAD*
━━━━━━━━━━━━━━━━━━

*/traducir <de> <a> <texto>*
*/tr <de> <a> <texto>* — Alias
*/clima <ciudad>* — Clima actual
*/tts <texto>* — Texto a voz
*/cancel* — Cancelar operación
*/ayuda <comando>* — Guía
*/creador* — Dueño del bot
*/version* — Versión
*/menu* — Este menú
*/menu-global* — Lista completa
*/estado* — ON/OFF

Idiomas: _es en pt fr it de ja ko zh_""",
    "relaciones": """✦ *RELACIONES*
━━━━━━━━━━━━━━━━━━

*/novios @user* — Pareja al instante
*/casarse @user* — Propuesta
*/aceptar* · */rechazar*
*/romper [@user]* — Terminar
*/pareja* — Ver pareja actual

_Propuestas: 2 minutos_""",
    "juegos": """✦ *JUEGOS Y DIVERSIÓN*
━━━━━━━━━━━━━━━━━━
⚠️ *Esta categoría tiene MUCHOS comandos.*
Usa solo los que necesites.

*Acciones* (menciona a alguien)
*/suerte* */beso* */golpe* */abrazo*
*/matar* */bailar* */patada* */cachetada*
*/nalgada* */acariciar* */mordida*
*/mirada* */grito* */bañate* */duerme*
*/estudia* */come* */corre* */salta*
*/llora* */rie* */saluda* */despide*
*/abofetea* */empuja* */apunta*

*Medidores*
*/gay* */simp* */amor* */inteligencia*
*/pendejo* */cringe* */based* */frio*
*/calor* */iq* */rico* */pobre* */feo*
*/bonito* */alto* */bajo* */tonto*
*/crack* */virgen* */ligon*

*Otros*
*/8ball <pregunta>*
*/ship @u1 @u2*
*/dado* · */moneda*
*/elegir a | b | c*
*/proyectarse* */insultar* */piropear*
*/verdad* · */reto*""",
    "grupos": """✦ *GRUPOS*
━━━━━━━━━━━━━━━━━━

*/grupo* — Info
*/link* — Invitación
*/admins* — Lista admins
*/todos <texto>* — Mencionar todos
*/abrir* · */cerrar*
*/kick @user* — Expulsar
*/limpiar [n]* — Borrar mensajes del bot

_Bot y tú deben ser admin_""",
    "mod": """✦ *MODERACIÓN*
━━━━━━━━━━━━━━━━━━

*/mod* — Estado
*/filtro on|off* — Groserías
*/spam on|off* — Anti-spam
*/banear on|off* — Kick por spam
*/estado* — Resumen""",
}


def get_menu(kind, category=""):
    if kind == "main":
        return """✦ *Frezzer Bot*
━━━━━━━━━━━━━━━━━━
📋 *MENÚ PRINCIPAL*

Elige una categoría:

①  */stickers*  — Stickers y media
②  */utilidad*  — Herramientas
③  */relaciones* — Parejas
④  */juegos*  — Diversión _(muchos comandos)_
⑤  */grupo*  — Administración de grupo
⑥  */moderacion*  — Filtros y anti-spam

━━━━━━━━━━━━━━━━━━
📌 */menu-global* — *Todos* los comandos en una lista
👑 */menu-admin* — Solo dueño
📊 */estado* — Estado del bot

_¿Quieres ver absolutamente todos los comandos?_
Escribe */menu-global*

_Ayuda de un comando:_ */ayuda <nombre>*"""
    if kind == "category":
        return CATEGORIES.get(category, "Categoría no encontrada. Usa */menu*.")
    if kind == "global":
        return """✦ *Frezzer Bot* · LISTA GLOBAL
━━━━━━━━━━━━━━━━━━
Todos los comandos públicos:

*STICKERS / MEDIA*
/s  /s-a  /vrit  /qr  /cut
/stimg  /stmp4  /toimg  /tovideo
/vd  /vdmp3  /pin  /revelar  /tts

*UTILIDAD*
/traducir  /tr  /clima  /ayuda  /creador
/version  /menu  /menu-global  /estado

*RELACIONES*
/novios  /casarse  /aceptar  /rechazar
/romper  /pareja

*JUEGOS* _(hay muchos)_
/suerte /beso /golpe /abrazo /matar
/bailar /patada /cachetada /nalgada
/acariciar /mordida /mirada /grito
/bañate /duerme /estudia /come /corre
/salta /llora /rie /saluda /despide
/gay /simp /amor /inteligencia /pendejo
/cringe /based /frio /calor /iq
/rico /pobre /feo /bonito /alto /bajo
/tonto /crack /virgen /ligon
/8ball /ship /dado /moneda /elegir
/proyectarse /insultar /piropear
/verdad /reto

*GRUPOS*
/grupo /link /admins /todos
/abrir /cerrar /kick /limpiar

*MODERACIÓN*
/mod /filtro /spam /banear /estado

*DUEÑO*
/menu-admin  /NSFW

━━━━━━━━━━━━━━━━━━
Categorías: */menu*"""
    raise ValueError("Tipo de menú desconocido")
