import { test, mock, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'

let tokenResp, userResp, postErr, userErr
const posts = []
mock.module('axios', { defaultExport: {
  post: async (url, body) => { posts.push({ url, body }); if (postErr) throw postErr; return { data: tokenResp } },
  get: async () => { if (userErr) throw new Error('x'); return { data: userResp } }
} })

let app, db
before(async () => {
  db = (await import('../src/db/index.js')).default
  app = Fastify()
  await app.register((await import('../src/routes/tiktok.js')).default)
  await app.ready()
})
after(() => app.close())
beforeEach(() => {
  db.exec('DELETE FROM canais')
  posts.length = 0; postErr = null; userErr = false
  tokenResp = { data: { access_token: 'AT', refresh_token: 'RT', open_id: 'oid', expires_in: 100 } }
  userResp = { data: { user: { display_name: 'loja' } } }
  process.env.PUBLIC_URL = 'https://app.test/'
})
const canal = (tipo, config) => Number(db.prepare('INSERT INTO canais (tipo, nome, config) VALUES (?, ?, ?)').run(tipo, 'c', JSON.stringify(config)).lastInsertRowid)
const get = (url) => app.inject({ url })

test('auth: valida canal_id, tipo, client_key e PUBLIC_URL', async () => {
  assert.equal((await get('/tiktok/auth')).statusCode, 400)
  assert.equal((await get('/tiktok/auth?canal_id=999')).statusCode, 404)
  assert.equal((await get(`/tiktok/auth?canal_id=${canal('telegram', {})}`)).statusCode, 404)
  const semKey = canal('tiktok', {})
  assert.equal((await get(`/tiktok/auth?canal_id=${semKey}`)).statusCode, 400)
  const ok = canal('tiktok', { client_key: 'ck' })
  delete process.env.PUBLIC_URL
  assert.equal((await get(`/tiktok/auth?canal_id=${ok}`)).statusCode, 400)
})

test('auth: redireciona para o TikTok com client_key, redirect_uri e state', async () => {
  const id = canal('tiktok', { client_key: 'ck' })
  const res = await get(`/tiktok/auth?canal_id=${id}`)
  assert.equal(res.statusCode, 302)
  const loc = new URL(res.headers.location)
  assert.equal(loc.origin + loc.pathname, 'https://www.tiktok.com/v2/auth/authorize/')
  assert.equal(loc.searchParams.get('client_key'), 'ck')
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://app.test/tiktok/callback') // sem barra dupla
  assert.equal(loc.searchParams.get('state'), String(id))
  assert.equal(loc.searchParams.get('scope'), 'user.info.basic,video.publish')
})

test('callback: erro do OAuth, parâmetros faltando e canal inexistente', async () => {
  assert.match((await get('/tiktok/callback?error=access_denied&error_description=negado')).body, /negado/)
  assert.match((await get('/tiktok/callback?code=x')).body, /Parâmetros inválidos/)
  assert.match((await get('/tiktok/callback?code=x&state=999')).body, /Canal não encontrado/)
  assert.equal(posts.length, 0)
})

test('callback: troca o código e salva tokens no config do canal', async () => {
  const id = canal('tiktok', { client_key: 'ck', client_secret: 'cs' })
  const antes = Date.now()
  const res = await get(`/tiktok/callback?code=abc&state=${id}`)
  assert.equal(res.headers['content-type'].split(';')[0], 'text/html')
  assert.match(res.body, /Conectado!/)
  assert.match(res.body, /@loja/)
  const sent = posts[0].body
  assert.equal(sent.get('code'), 'abc')
  assert.equal(sent.get('grant_type'), 'authorization_code')
  assert.equal(sent.get('client_secret'), 'cs')
  const cfg = JSON.parse(db.prepare('SELECT config FROM canais WHERE id = ?').get(id).config)
  assert.equal(cfg.access_token, 'AT')
  assert.equal(cfg.refresh_token, 'RT')
  assert.equal(cfg.display_name, 'loja')
  assert.equal(cfg.client_key, 'ck') // config anterior preservado
  assert.ok(cfg.token_expires_at >= antes + 100_000)
})

test('callback: falha ao buscar nome da conta não impede a conexão', async () => {
  userErr = true
  const id = canal('tiktok', { client_key: 'ck' })
  const res = await get(`/tiktok/callback?code=abc&state=${id}`)
  assert.match(res.body, /Conectado!/)
  assert.match(res.body, /open_id: oid/)
})

test('callback: erro na troca de token mostra mensagem e não altera o canal', async () => {
  tokenResp = { error: { code: 'invalid_grant', message: 'código expirado' } }
  const id = canal('tiktok', { client_key: 'ck' })
  const res = await get(`/tiktok/callback?code=abc&state=${id}`)
  assert.match(res.body, /código expirado/)
  assert.deepEqual(JSON.parse(db.prepare('SELECT config FROM canais WHERE id = ?').get(id).config), { client_key: 'ck' })

  postErr = new Error('rede caiu')
  assert.match((await get(`/tiktok/callback?code=abc&state=${id}`)).body, /rede caiu/)
})
