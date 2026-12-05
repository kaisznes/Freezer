'use strict';
/*!
 * silent-akinator-pro
 * Working Akinator API client (2025/2026) — bypasses Cloudflare 403 by using
 * the real HTML form-POST flow instead of the deprecated /ws JSON endpoints.
 *
 * Answers: 0=yes  1=no  2=idk  3=probably  4=probably-not
 * (c) Silent Tech — MIT
 */
const { request } = require('undici');
const { load }    = require('cheerio');

const REGIONS = [
  'en','en2','en_objects','en_animals','ar','cn','de','es','fr','fr_objects',
  'fr_animals','il','it','jp','jp_animals','kr','nl','pl','pt','ru','tr','id',
];

const ANSWER_MAP = {
  y: 0, yes: 0, '0': 0,
  n: 1, no: 1, '1': 1,
  idk: 2, dk: 2, "don't know": 2, '2': 2,
  p: 3, probably: 3, '3': 3,
  pn: 4, 'probably not': 4, '4': 4,
};

const BASE_HEADERS = {
  'content-type'    : 'application/x-www-form-urlencoded',
  'user-agent'      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  'x-requested-with': 'XMLHttpRequest',
};

const form = (obj) => new URLSearchParams(
  Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, String(v)]))
).toString();

class Akinator {
  /**
   * @param {object}  opts
   * @param {string}  [opts.region='en']      one of REGIONS
   * @param {boolean} [opts.childMode=false]  safe-mode filter
   */
  constructor(opts = {}) {
    const { region = 'en', childMode = false } = opts;
    if (!REGIONS.includes(region)) {
      throw new Error(`Invalid region "${region}". Valid: ${REGIONS.join(', ')}`);
    }
    this.region    = region;
    this.childMode = !!childMode;
    this.uri       = `https://${region}.akinator.com`;
    this.headers   = { ...BASE_HEADERS };

    this.session     = null;
    this.signature   = null;
    this.step        = 0;
    this.progression = '0.00000';
    this.question    = null;
    this.guessed     = false;
    this.guess       = null;
    this.finished    = false;
  }

  _answerCode(a) {
    if (typeof a === 'number') a = String(a);
    const code = ANSWER_MAP[String(a).toLowerCase().trim()];
    if (code === undefined) {
      throw new Error(`Invalid answer "${a}". Use y / n / idk / p / pn or 0..4.`);
    }
    return code;
  }

  /** Start a new game. Tries several regions if the first fails (Cloudflare). */
  async start() {
    const tryRegions = [this.region, 'es', 'en', 'en2', 'pt', 'fr'].filter(
      (r, i, a) => a.indexOf(r) === i
    );
    let lastErr = null;

    for (const region of tryRegions) {
      this.region = region;
      this.uri = `https://${region}.akinator.com`;
      try {
        const res = await request(`${this.uri}/game`, {
          method: 'POST',
          headers: {
            ...this.headers,
            'accept-language': region.startsWith('es') ? 'es-ES,es;q=0.9' : 'en-US,en;q=0.9',
            origin: this.uri,
            referer: this.uri + '/',
          },
          body: form({ cm: this.childMode, sid: 1 }),
          maxRedirections: 5,
        });
        const html = await res.body.text();

        // Detect Cloudflare challenge page
        if (res.statusCode === 403 || /just a moment|cf-browser-verification|challenge-platform/i.test(html)) {
          lastErr = new Error('Cloudflare bloqueó la petición (403). Prueba más tarde o con VPN.');
          continue;
        }
        if (res.statusCode !== 200) {
          lastErr = new Error(`Akinator /game → ${res.statusCode}`);
          continue;
        }

        const $ = load(html);
        this.session =
          $('#askSoundlike > #session').attr('value') ||
          $('#session').attr('value') ||
          $('input[name="session"]').attr('value') ||
          $('input#session').attr('value');
        this.signature =
          $('#askSoundlike > #signature').attr('value') ||
          $('#signature').attr('value') ||
          $('input[name="signature"]').attr('value') ||
          $('input#signature').attr('value');
        this.question =
          $('#question-label').text().trim() ||
          $('.bubble-body .question-text').text().trim() ||
          $('.question-text').text().trim() ||
          $('p.question').text().trim();

        if (!this.session || !this.signature) {
          lastErr = new Error('Failed to parse session/signature from Akinator response.');
          continue;
        }

        this.step = 0;
        this.progression = '0.00000';
        this.guessed = false;
        this.guess = null;
        this.finished = false;
        return {
          question: this.question || '¿Piensas en un personaje?',
          step: this.step,
          progression: this.progression,
        };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('Akinator no disponible (Cloudflare o región caída).');
  }

  /**
   * Submit an answer.
   * @param {0|1|2|3|4|string} a
   */
  async answer(a) {
    if (this.finished) throw new Error('Game already finished.');
    if (!this.session) throw new Error('Call start() first.');
    const ans = this._answerCode(a);

    const res = await request(`${this.uri}/answer`, {
      method: 'POST',
      headers: this.headers,
      body: form({
        step                : this.step,
        progression         : this.progression,
        sid                 : 1,
        cm                  : this.childMode,
        answer              : ans,
        step_last_proposition: '',
        session             : this.session,
        signature           : this.signature,
      }),
    });

    let data;
    try { data = JSON.parse(await res.body.text()); }
    catch { throw new Error(`/answer returned non-JSON (status ${res.statusCode}).`); }

    if (data.id_proposition || data.name_proposition) {
      this.guess = {
        id          : data.id_proposition,
        name        : data.name_proposition,
        description : data.description_proposition,
        photo       : data.photo,
        pseudo      : data.pseudo,
        flag_photo  : data.flag_photo,
      };
      this.guessed = true;
      return { guess: this.guess, step: Number(this.step), progression: this.progression };
    }

    this.step        = parseInt(data.step ?? this.step + 1, 10);
    this.progression = data.progression || this.progression;
    this.question    = data.question    || this.question;
    this.guessed     = false;
    this.guess       = null;
    return {
      question     : this.question,
      step         : this.step,
      progression  : this.progression,
      question_id  : data.question_id,
      completion   : data.completion,
    };
  }

  /** Undo the last answer. */
  async back() {
    if (this.step <= 0) throw new Error('Nothing to undo.');
    const res = await request(`${this.uri}/cancel_answer`, {
      method: 'POST',
      headers: this.headers,
      body: form({
        step       : this.step,
        progression: this.progression,
        sid        : 1,
        cm         : this.childMode,
        session    : this.session,
        signature  : this.signature,
      }),
    });
    const data = JSON.parse(await res.body.text());
    this.step        = parseInt(data.step ?? Math.max(0, this.step - 1), 10);
    this.progression = data.progression || this.progression;
    this.question    = data.question    || this.question;
    this.guessed     = false;
    this.guess       = null;
    return { question: this.question, step: this.step, progression: this.progression };
  }

  /** Force Akinator to make its best guess now. */
async win() {
  const res = await request(`${this.uri}/list`, {
  method: 'POST',
  headers: this.headers,
  body: form({
  step          : this.step,
  progression   : this.progression,
  sid           : 1,
  cm            : this.childMode,
  mode_question : 0,
  session       : this.session,
  signature     : this.signature,
  }),
  });
  const text = await res.body.text();
  let data;
  try { data = JSON.parse(text); }
  catch {
    // /list sometimes returns HTML when progression is too low or session expired.
    // Fall back to current guess or last known state.
    if (this.guess) return this.guess;
    throw new Error(`/list returned non-JSON (status ${res.statusCode}). Try answering more questions before calling win().`);
  }
  this.guessed = true;
  this.guess   = data;
  return data;
  }

  /** Reject the current guess and continue playing. */
  async exclude() {
    if (!this.guessed) throw new Error('No active guess to reject.');
    const res = await request(`${this.uri}/exclude`, {
      method: 'POST',
      headers: this.headers,
      body: form({
        step       : this.step,
        progression: this.progression,
        sid        : 1,
        cm         : this.childMode,
        session    : this.session,
        signature  : this.signature,
      }),
    });
    const data = JSON.parse(await res.body.text());
    this.step        = parseInt(data.step ?? this.step + 1, 10);
    this.progression = data.progression || this.progression;
    this.question    = data.question    || this.question;
    this.guessed     = false;
    this.guess       = null;
    return { question: this.question, step: this.step, progression: this.progression };
  }

  /** Confirm Akinator's guess (closes the session). */
  async choice() {
    if (!this.guess) throw new Error('No guess to confirm.');
    await request(`${this.uri}/choice`, {
      method: 'POST',
      headers: this.headers,
      body: form({
        sid         : 1,
        charac_name : this.guess.name        || '',
        charac_desc : this.guess.description || '',
        session     : this.session,
        signature   : this.signature,
        pflag_photo : 0,
      }),
    });
    this.finished = true;
    return this.guess;
  }
}

module.exports          = Akinator;
module.exports.default  = Akinator;
module.exports.Akinator = Akinator;
module.exports.REGIONS  = REGIONS;
