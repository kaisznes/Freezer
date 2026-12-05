'use strict'

const { execFile } = require('child_process')
const fs = require('fs')
const path = require('path')
const os = require('os')

function runFfmpeg(args, timeout = 45000) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', args, { timeout }, (error, _stdout, stderr) => {
      if (error) {
        const fullErr = (stderr || error.message || '').toString().trim()
        const lines = fullErr.split('\n').map(l => l.trim()).filter(Boolean)
        const shortErr = lines.slice(-3).join(' | ').slice(0, 280)
        return reject(new Error(shortErr || 'Error de ffmpeg'))
      }
      resolve()
    })
  })
}

function tempPath(prefix, ext) {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  return path.join(os.tmpdir(), `${prefix}_${id}${ext}`)
}

function safeUnlink(...files) {
  for (const f of files) {
    try { if (f && fs.existsSync(f)) fs.unlinkSync(f) } catch (_) {}
  }
}

module.exports = { runFfmpeg, tempPath, safeUnlink }
