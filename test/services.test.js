import { test, mock, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const reqs = []
let respostas = []   // fila de respostas/erros para axios.post
const proximo = () => { const r = respostas.shift(); if (r instanceof Error) throw r; return r ?? { data: {} } }
const instancia = { post: async (url, body) => { reqs.push({ via: 'create', url, body }); return proximo() } }
let criadoCom
mock.module('axios', { defaultExport: {
  post: async (url, body, opts) => { reqs.push({ url, body, opts }); return proximo() },
  create: (cfg) => { criadoCom = cfg; return instancia }
} })

const tmp = mkdtempSync(join(tmpdir(), 'svc-'))
const arquivo = join(tmp, 'img.jpg')
writeFileSync(arquivo, Buffer.from('fakejpg'))

let ig, evo, tg, tt, db
before(async () => {
  db = (await import('../src/db/index.js')).default
  ig = await import('../src/services/instagram.js')
  evo = await import('../src/services/evolution.js')
  tg = await import('../src/services/telegram.js')
  tt = await import('../src/services/tiktok.js')
})
beforeEach(() => { reqs.length = 0; respostas = []; criadoCom = null })

const produto = (o = {}) => ({ id: 1, nome: 'Nome Longo SEO', nome_limpo: 'Nome', preco_antigo: 100, preco_novo: 50,
  offer_link: 'http://l', hook: 'HOOK', copy: 'copy', hashtags: '#a #b', imagem_path: arquivo, ...o })

// ---------- instagram
test('instagram: cria container e publica, devolvendo o id do post', async () => {
  respostas = [{ data: { id: 'cont1' } }, { data: { id: 'post9' } }]
  const id = await ig.publicarPost(produto(), 'http://img', { account_id: 'acc', access_token: 'tok' })
  assert.equal(id, 'post9')
  assert.match(reqs[0].url, /\/acc\/media$/)
  assert.deepEqual(reqs[0].body, { image_url: 'http://img', caption: 'copy\n\n#a #b', access_token: 'tok' })
  assert.match(reqs[1].url, /\/acc\/media_publish$/)
  assert.equal(reqs[1].body.creation_id, 'cont1')
})

test('instagram: erro na criação do container não tenta publicar', async () => {
  respostas = [new Error('token inválido')]
  await assert.rejects(ig.publicarPost(produto(), 'u', { account_id: 'a', access_token: 't' }), /token inválido/)
  assert.equal(reqs.length, 1)
})

// ---------- evolution (whatsapp)
test('whatsapp: envia imagem em base64 com legenda formatada', async () => {
  await evo.enviarParaGrupo(produto(), { api_url: 'http://evo', api_key: 'k', instance: 'i', grupo_id: 'g@g.us' })
  assert.deepEqual(criadoCom, { baseURL: 'http://evo', headers: { apikey: 'k' } })
  const { url, body } = reqs[0]
  assert.equal(url, '/message/sendMedia/i')
  assert.equal(body.number, 'g@g.us')
  assert.equal(body.mediaMessage.media, Buffer.from('fakejpg').toString('base64'))
  assert.equal(body.mediaMessage.caption, 'HOOK\n\nNome\n\nDe: R$100.00 | Por: R$50.00 pix 👑\n\nLink: http://l')
})

test('whatsapp: sem hook/link/preço a legenda se adapta; sem imagem falha', async () => {
  const cfg = { api_url: 'u', api_key: 'k', instance: 'i', grupo_id: 'g' }
  await evo.enviarParaGrupo(produto({ hook: '', offer_link: null, nome_limpo: '', preco_antigo: null }), cfg)
  assert.equal(reqs[0].body.mediaMessage.caption, 'Nome Longo SEO\n\nDe: ? | Por: R$50.00 pix 👑\n')
  await assert.rejects(evo.enviarParaGrupo(produto({ imagem_path: null }), cfg), /imagem não encontrada/)
})

// ---------- telegram
test('telegram: sendPhoto com chat_id, parse_mode e legenda', async () => {
  await tg.enviarParaCanal(produto(), { bot_token: 'BT', chat_id: 42 })
  const r = reqs[0]
  assert.equal(r.url, 'https://api.telegram.org/botBT/sendPhoto')
  assert.equal(r.body.get('chat_id'), '42')
  assert.equal(r.body.get('parse_mode'), 'Markdown')
  assert.equal(r.body.get('caption'), '*HOOK*\n\nNome\n\nDe: R$100.00 | Por: R$50.00 pix 👑\n\nLink: http://l')
  assert.ok(r.body.get('photo') instanceof Blob)
})

test('telegram: legenda limitada a 1024 caracteres; sem imagem falha', async () => {
  await tg.enviarParaCanal(produto({ nome_limpo: 'x'.repeat(3000) }), { bot_token: 'b', chat_id: 1 })
  assert.equal(reqs[0].body.get('caption').length, 1024)
  await assert.rejects(tg.enviarParaCanal(produto({ imagem_path: null }), { bot_token: 'b', chat_id: 1 }), /imagem não encontrada/)
})

// ---------- tiktok
const cfgTT = (o = {}) => ({ client_key: 'ck', client_secret: 'cs', access_token: 'AT', refresh_token: 'RT', ...o })
const ok = { data: { data: { publish_id: 'pub1' } } }

test('tiktok: sem URL pública falha antes de qualquer chamada', async () => {
  await assert.rejects(tt.publicarPost(produto(), null, cfgTT(), 1), /PUBLIC_URL/)
  assert.equal(reqs.length, 0)
})

test('tiktok: publica foto com copy+hashtags, privacidade padrão SELF_ONLY', async () => {
  respostas = [ok]
  const id = await tt.publicarPost(produto(), 'http://img', cfgTT(), 1)
  assert.equal(id, 'pub1')
  const { body, opts } = reqs[0]
  assert.equal(body.post_info.description, 'copy\n\n#a #b')
  assert.equal(body.post_info.title, 'Nome')
  assert.equal(body.post_info.privacy_level, 'SELF_ONLY')
  assert.deepEqual(body.source_info.photo_images, ['http://img'])
  assert.equal(opts.headers.Authorization, 'Bearer AT')
})

test('tiktok: sem copy usa legenda montada; título e descrição são truncados', async () => {
  respostas = [ok, ok]
  await tt.publicarPost(produto({ copy: null }), 'u', cfgTT({ privacy_level: 'PUBLIC_TO_EVERYONE' }), 1)
  assert.match(reqs[0].body.post_info.description, /^HOOK\n\nNome\n\nDe: R\$100\.00/)
  assert.equal(reqs[0].body.post_info.privacy_level, 'PUBLIC_TO_EVERYONE')
  await tt.publicarPost(produto({ copy: 'c'.repeat(5000), nome_limpo: 'n'.repeat(200) }), 'u', cfgTT(), 1)
  assert.equal(reqs[1].body.post_info.description.length, 2200)
  assert.equal(reqs[1].body.post_info.title.length, 90)
})

test('tiktok: erros da API (HTTP e corpo) viram exceção com detalhe', async () => {
  respostas = [Object.assign(new Error('x'), { response: { data: { err: 'quota' } } })]
  await assert.rejects(tt.publicarPost(produto(), 'u', cfgTT(), 1), /quota/)
  respostas = [{ data: { error: { code: 'spam_risk', message: 'bloqueado' } } }]
  await assert.rejects(tt.publicarPost(produto(), 'u', cfgTT(), 1), /bloqueado/)
})

test('tiktok: token longe de expirar não é renovado', async () => {
  respostas = [ok]
  await tt.publicarPost(produto(), 'u', cfgTT({ token_expires_at: Date.now() + 3_600_000 }), 1)
  assert.equal(reqs.length, 1)
})

test('tiktok: token perto de expirar é renovado, salvo no banco e usado no post', async () => {
  const canalId = Number(db.prepare('INSERT INTO canais (tipo, nome, config) VALUES (?, ?, ?)').run('tiktok', 't', '{}').lastInsertRowid)
  respostas = [{ data: { data: { access_token: 'NOVO', expires_in: 86400 } } }, ok]
  await tt.publicarPost(produto(), 'u', cfgTT({ token_expires_at: Date.now() + 60_000 }), canalId)
  assert.equal(reqs[0].body.get('grant_type'), 'refresh_token')
  assert.equal(reqs[1].opts.headers.Authorization, 'Bearer NOVO')
  const salvo = JSON.parse(db.prepare('SELECT config FROM canais WHERE id = ?').get(canalId).config)
  assert.equal(salvo.access_token, 'NOVO')
  assert.equal(salvo.refresh_token, 'RT') // mantém quando a resposta não traz outro
})

test('tiktok: falha no refresh interrompe a publicação', async () => {
  respostas = [{ data: { error: { code: 'invalid', message: 'refresh expirado' } } }]
  await assert.rejects(tt.publicarPost(produto(), 'u', cfgTT({ token_expires_at: 1 }), 1), /token refresh falhou: refresh expirado/)
  assert.equal(reqs.length, 1)
})
