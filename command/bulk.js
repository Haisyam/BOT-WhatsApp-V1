/*
  Bulk sender: kirim pesan teks ke daftar nomor pada file `nomor.txt`.
  - Hanya owner yang bisa pakai
  - Format file: satu nomor per baris, boleh pakai 0/62/+62, atau langsung jid *@s.whatsapp.net*
  - Contoh: .bulk Halo! Ini pesan broadcast.
*/

require('../settings.js')

const fs = require('fs')
const path = require('path')
const PhoneNumber = require('awesome-phonenumber')

const sleep = (ms) => new Promise((res) => setTimeout(res, ms))

function normalizeToJid(raw) {
  if (!raw) return null
  let s = String(raw).trim()
  if (!s) return null
  if (s.endsWith('@s.whatsapp.net')) return s

  s = s.replace(/[^\d+]/g, '')
  try {
    let pn
    if (s.startsWith('+')) pn = new PhoneNumber(s)
    else if (s.startsWith('0')) pn = new PhoneNumber('+62' + s.slice(1))
    else if (s.startsWith('62')) pn = new PhoneNumber('+' + s)
    else pn = new PhoneNumber('+' + s) // fallback as E164

    if (!pn.isValid()) return null
    const e164 = pn.getNumber('e164') // +628xxxx
    return e164.replace('+', '') + '@s.whatsapp.net'
  } catch {
    return null
  }
}

async function readNumberList(filePath) {
  const full = path.resolve(process.cwd(), filePath)
  if (!fs.existsSync(full)) throw new Error(`File tidak ditemukan: ${filePath}`)
  const lines = fs.readFileSync(full, 'utf-8').split(/\r?\n/)
  const jids = []
  const seen = new Set()
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const jid = normalizeToJid(trimmed)
    if (!jid) continue
    if (!seen.has(jid)) {
      seen.add(jid)
      jids.push(jid)
    }
  }
  return jids
}

let handler = async (m, { sock, reply, text, quoted, mime }) => {
  try {
    // Only owner
    const owners = JSON.parse(fs.readFileSync('./library/database/owner.json'))
    const botNumber = await sock.decodeJid(sock.user.id)
    const isOwner = [botNumber, `${global.owner}@s.whatsapp.net`, ...owners].includes(m.sender)
    if (!isOwner) return reply(global.mess?.owner || 'Hanya owner yang dapat menggunakan perintah ini.')

    if (!text) return reply(`Contoh: .bulk Halo! Ini pesan broadcast.`)

    // Wajib reply ke file .txt yang berisi daftar nomor
    if (!quoted) return reply(`Balas sebuah file .txt yang berisi daftar nomor (satu per baris).`)
    const qMime = quoted.mimetype || mime || ''
    const qName = quoted.fileName || quoted?.msg?.fileName || ''
    const isTxt = qMime.includes('text/plain') || /\.txt$/i.test(qName)
    if (!isTxt) return reply(`File tidak valid. Balas file dengan ekstensi .txt.`)

    // Unduh isi file dan parsing nomor
    let buf
    try {
      buf = await quoted.download()
    } catch (e) {
      return reply(`Gagal mengunduh file yang dibalas: ${e.message}`)
    }
    let targets
    try {
      const content = Buffer.from(buf).toString('utf-8')
      const tmpPath = path.resolve(process.cwd(), `.tmp-nomor-${Date.now()}.txt`)
      // gunakan parser yang sama dengan readNumberList agar konsisten
      fs.writeFileSync(tmpPath, content)
      targets = await readNumberList(tmpPath)
      fs.unlinkSync(tmpPath)
    } catch (e) {
      return reply(`Gagal memproses daftar nomor: ${e.message}`)
    }

    if (!targets.length) return reply(`Daftar nomor kosong atau tidak valid di file .txt tersebut.`)

    await reply(`Mulai kirim ke ${targets.length} nomor. Mohon tunggu...`)

    const delayMs = 800 // jeda antar pesan untuk mengurangi rate limit
    let ok = 0
    let fail = 0
    const failed = []

    for (const jid of targets) {
      try {
        await sock.sendMessage(jid, { text })
        ok++
      } catch (err) {
        fail++
        failed.push({ jid, err: String(err?.message || err) })
      }
      await sleep(delayMs)
    }

    let report = `Selesai. Berhasil: ${ok}, Gagal: ${fail}.`
    if (failed.length) {
      const sample = failed.slice(0, 5).map(f => `- ${f.jid}: ${f.err}`).join('\n')
      report += `\nContoh gagal (max 5):\n${sample}`
    }
    await reply(report)
  } catch (e) {
    await reply(`Terjadi kesalahan: ${e.message}`)
  }
}

handler.help = ['bulk <teks> (balas file .txt)']
handler.tags = ['owner']
handler.command = ['bulk', 'bulkmsg', 'sendlist']

module.exports = handler
