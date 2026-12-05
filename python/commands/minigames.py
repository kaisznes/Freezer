"""Generadores puros de minijuegos; el envío y las menciones quedan en Node/Baileys."""
import random

BALL = [
    'Sí, definitivamente.', 'Es cierto.', 'Sin duda.', 'Sí, absolutamente.',
    'Puedes contar con ello.', 'Como yo lo veo, sí.', 'Lo más probable.',
    'Las perspectivas son buenas.', 'Sí.', 'Las señales apuntan a que sí.',
    'Respuesta confusa, intenta de nuevo.', 'Pregunta más tarde.',
    'Mejor no te lo digo ahora.', 'No se puede predecir ahora.',
    'Concéntrate y pregunta de nuevo.', 'No cuentes con ello.',
    'Mi respuesta es no.', 'Mis fuentes dicen que no.',
    'Las perspectivas no son buenas.', 'Muy dudoso.'
]


def generate(kind, args=None):
    args = args or {}
    if kind == '8ball':
        question = str(args.get('question', '')).strip()
        if not question:
            raise ValueError('Uso: /8ball ¿tu pregunta?')
        return f"🎱 *Bola 8*\n\nPregunta: {question}\nRespuesta: *{random.choice(BALL)}*"
    if kind == 'dado':
        return f"🎲 Salió un *{random.randint(1, 6)}*."
    if kind == 'moneda':
        return f"🪙 La moneda cayó en *{random.choice(['CARA', 'CRUZ'])}*."
    if kind == 'elegir':
        raw = str(args.get('choices', ''))
        choices = [x.strip() for x in raw.split('|') if x.strip()]
        if len(choices) < 2:
            raise ValueError('Uso: /elegir opción 1 | opción 2 | opción 3')
        if len(choices) > 30:
            raise ValueError('Máximo 30 opciones.')
        return f"🤔 Yo elegiría: *{random.choice(choices)}*"
    return None
