import { test, mock, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'

const calls = []
let revisarRet = { copy: 'nova', hashtags: ['#x', '#y'] }
mock.module('../src/agent/claude.js', { namedExports: { revisarCopy: async (h, p) => { calls.push(['revisar', h, p]); return revisarRet } } })
mock.module('../src/services/pipeline.js', {
  namedExports: {
    gerarParaProduto: async (p, n) => { calls.push(['gerar', p.id, n?.id ?? null]); return { id: p.id, status: 'gerado' } },
    publicarProduto: async (p, ids) => { calls.push(['publicar', p.id, ids]); return { ok: true } },
    processarAutomatico: async (p) => {
      if (p.nome === 'FALHA') throw new Error('boom')
      calls.push(['auto', p.id]); return { skipped: true }
    }
  }
})

let app, db
before(async () => {
  db = (await import('../src/db/index.js')).default
  const routes = (await import('../src/routes/index.js')).default
  app = Fastify()
  await app.register(routes)
  await app.ready()
})
after(() => app.close())
beforeEach(() => {
  calls.length = 0
  delete process.env.API_KEY
  db.exec('DELETE FROM envios; DELETE FROM produtos; DELETE FROM canais')
})

const json = (r) => JSON.parse(r.body)
let n = 0
function produto(o = {}) {
  const r = db.prepare(`INSERT INTO produtos (shopee_id, nome, imagem_url, status, copy, imagem_path, nicho_id)
    VALUES (?, ?, 'u', ?, ?, ?, ?)`).run(`s${n++}`, o.nome ?? 'P', o.status ?? 'aguardando', o.copy ?? null, o.imagem_path ?? null, o.nicho_id ?? null)
  return Number(r.lastInsertRowid)
}
const canal = (tipo) => Number(db.prepare('INSERT INTO canais (tipo, nome) VALUES (?, ?)').run(tipo, tipo).lastInsertRowid)
const post = (url, payload) => app.inject({ method: 'POST', url, payload })

test('auth: sem API_KEY configurada, tudo é liberado', async () => {
  assert.equal((await app.inject({ url: '/fila' })).statusCode, 200)
})

test('auth: com API_KEY, exige header x-api-key correto', async () => {
  process.env.API_KEY = 'segredo'
  assert.equal((await app.inject({ url: '/fila' })).statusCode, 401)
  assert.equal((await app.inject({ url: '/fila', headers: { 'x-api-key': 'errada' } })).statusCode, 401)
  assert.equal((await app.inject({ url: '/fila', headers: { 'x-api-key': 'segredo' } })).statusCode, 200)
  assert.equal((await post('/fila/1/gerar', {})).statusCode, 401)
  assert.equal(calls.length, 0)
})

test('GET /fila lista com nome do nicho, mais recentes primeiro, máx 50', async () => {
  const nid = Number(db.prepare("INSERT INTO nichos (nome) VALUES ('Casa')").run().lastInsertRowid)
  const a = produto({ nicho_id: nid })
  for (let i = 0; i < 55; i++) produto()
  const lista = json(await app.inject({ url: '/fila' }))
  assert.equal(lista.length, 50)
  const unico = json(await app.inject({ url: `/fila/${a}` }))
  assert.equal(unico.nicho_nome, 'Casa')
})

test('gerar: 404, 409 se aprovado, e passa o nicho ao pipeline', async () => {
  assert.equal((await post('/fila/999/gerar')).statusCode, 404)
  assert.equal((await post(`/fila/${produto({ status: 'aprovado' })}/gerar`)).statusCode, 409)
  const nid = Number(db.prepare("INSERT INTO nichos (nome) VALUES ('N')").run().lastInsertRowid)
  const id = produto({ nicho_id: nid })
  const res = await post(`/fila/${id}/gerar`)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls[0], ['gerar', id, nid])
})

test('revisar: valida body e atualiza copy/hashtags', async () => {
  const id = produto({ copy: 'velha' })
  assert.equal((await post('/fila/999/revisar', {})).statusCode, 404)
  assert.equal((await post(`/fila/${id}/revisar`, { historico: 'x', pedido: 'y' })).statusCode, 400)
  assert.equal((await post(`/fila/${id}/revisar`, { historico: [] })).statusCode, 400)
  const res = await post(`/fila/${id}/revisar`, { historico: [{ role: 'user', content: 'a' }], pedido: 'mais curto' })
  assert.equal(res.statusCode, 200)
  assert.equal(calls[0][2], 'mais curto')
  const p = db.prepare('SELECT copy, hashtags FROM produtos WHERE id = ?').get(id)
  assert.deepEqual({ ...p }, { copy: 'nova', hashtags: '#x #y' })
})

test('aprovar: 404, 409 e validação de canal_ids', async () => {
  assert.equal((await post('/fila/999/aprovar', { canal_ids: [1] })).statusCode, 404)
  assert.equal((await post(`/fila/${produto({ status: 'aprovado' })}/aprovar`, { canal_ids: [1] })).statusCode, 409)
  const id = produto()
  assert.equal((await post(`/fila/${id}/aprovar`, {})).statusCode, 400)
  assert.equal((await post(`/fila/${id}/aprovar`, { canal_ids: [] })).statusCode, 400)
})

test('aprovar: instagram/tiktok exigem copy; não-whatsapp exige imagem', async () => {
  const ig = canal('instagram'), wpp = canal('whatsapp'), tg = canal('telegram')

  const semCopy = produto({ imagem_path: '/i.jpg' })
  const r1 = await post(`/fila/${semCopy}/aprovar`, { canal_ids: [ig] })
  assert.equal(r1.statusCode, 422)
  assert.match(json(r1).error, /copy/)

  const semImagem = produto({ copy: 'c' })
  const r2 = await post(`/fila/${semImagem}/aprovar`, { canal_ids: [tg] })
  assert.equal(r2.statusCode, 422)
  assert.match(json(r2).error, /imagem/)

  // whatsapp sozinho dispensa copy e imagem
  const r3 = await post(`/fila/${produto()}/aprovar`, { canal_ids: [wpp] })
  assert.equal(r3.statusCode, 200)
  assert.equal(calls.filter(c => c[0] === 'publicar').length, 1)
})

test('aprovar: caminho feliz chama publicarProduto com os canais', async () => {
  const ig = canal('instagram')
  const id = produto({ copy: 'c', imagem_path: '/i.jpg' })
  const res = await post(`/fila/${id}/aprovar`, { canal_ids: [ig] })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls[0], ['publicar', id, [ig]])
})

test('processar-fila: vazio, e continua após falha de um produto', async () => {
  assert.deepEqual(json(await post('/pipeline/processar-fila')), { processados: 0, resultados: [] })
  const ok = produto(), ruim = produto({ nome: 'FALHA' }), jaGerado = produto({ status: 'gerado' })
  const res = json(await post('/pipeline/processar-fila'))
  assert.equal(res.processados, 2)
  const por = Object.fromEntries(res.resultados.map(r => [r.id, r]))
  assert.equal(por[ok].ok, true)
  assert.equal(por[ruim].ok, false)
  assert.equal(por[ruim].erro, 'boom')
  assert.ok(!(jaGerado in por))
})

test('GET /envios junta produto e canal', async () => {
  const c = canal('telegram'), p = produto()
  db.prepare("INSERT INTO envios (produto_id, canal_id, canal, status, enviado_em) VALUES (?, ?, 'telegram', 'enviado', datetime('now'))").run(p, c)
  const [e] = json(await app.inject({ url: '/envios' }))
  assert.equal(e.canal_nome, 'telegram')
  assert.equal(e.nome, 'P')
})
