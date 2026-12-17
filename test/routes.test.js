import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import db from '../src/db/index.js'
import nichosRoutes from '../src/routes/nichos.js'
import canaisRoutes from '../src/routes/canais.js'

let app
before(async () => {
  app = Fastify()
  await app.register(nichosRoutes)
  await app.register(canaisRoutes)
  await app.ready()
})
after(() => app.close())

const json = (res) => JSON.parse(res.body)

test('POST /nichos exige nome', async () => {
  const res = await app.inject({ method: 'POST', url: '/nichos', payload: {} })
  assert.equal(res.statusCode, 400)
})

test('CRUD de nichos', async () => {
  const c = await app.inject({ method: 'POST', url: '/nichos', payload: { nome: 'Carros', palavras_chave: 'cera,pneu' } })
  const nicho = json(c)
  assert.equal(nicho.nome, 'Carros')
  assert.equal(nicho.desconto_minimo, 20)

  const u = await app.inject({ method: 'PUT', url: `/nichos/${nicho.id}`, payload: { desconto_minimo: 35, ativo: false } })
  const atualizado = json(u)
  assert.equal(atualizado.desconto_minimo, 35)
  assert.equal(atualizado.ativo, 0)
  assert.equal(atualizado.nome, 'Carros') // campos omitidos permanecem

  const l = await app.inject({ method: 'GET', url: '/nichos' })
  assert.ok(json(l).some(n => n.id === nicho.id))

  const d = await app.inject({ method: 'DELETE', url: `/nichos/${nicho.id}` })
  assert.equal(d.statusCode, 200)
  assert.equal((await app.inject({ method: 'PUT', url: `/nichos/${nicho.id}`, payload: {} })).statusCode, 404)
})

test('POST /canais valida tipo e campos', async () => {
  assert.equal((await app.inject({ method: 'POST', url: '/canais', payload: { nome: 'x' } })).statusCode, 400)
  assert.equal((await app.inject({ method: 'POST', url: '/canais', payload: { tipo: 'orkut', nome: 'x' } })).statusCode, 400)
})

test('canais: config é guardada como JSON e filtro ativo funciona', async () => {
  const c = json(await app.inject({ method: 'POST', url: '/canais', payload: { tipo: 'telegram', nome: 'TG', config: { chat_id: '1' } } }))
  assert.deepEqual(JSON.parse(c.config), { chat_id: '1' })

  await app.inject({ method: 'PUT', url: `/canais/${c.id}`, payload: { ativo: false } })
  const ativos = json(await app.inject({ method: 'GET', url: '/canais?ativo=1' }))
  assert.ok(!ativos.some(x => x.id === c.id))
  const inativos = json(await app.inject({ method: 'GET', url: '/canais?ativo=0' }))
  assert.ok(inativos.some(x => x.id === c.id))
})

test('vínculo nicho↔canal e cascade ao deletar nicho', async () => {
  const nicho = json(await app.inject({ method: 'POST', url: '/nichos', payload: { nome: 'Casa' } }))
  const canal = json(await app.inject({ method: 'POST', url: '/canais', payload: { tipo: 'whatsapp', nome: 'WPP' } }))

  assert.equal((await app.inject({ method: 'POST', url: `/nichos/999/canais/${canal.id}` })).statusCode, 404)
  assert.equal((await app.inject({ method: 'POST', url: `/nichos/${nicho.id}/canais/999` })).statusCode, 404)

  await app.inject({ method: 'POST', url: `/nichos/${nicho.id}/canais/${canal.id}` })
  await app.inject({ method: 'POST', url: `/nichos/${nicho.id}/canais/${canal.id}` }) // idempotente
  assert.equal(json(await app.inject({ method: 'GET', url: `/nichos/${nicho.id}/canais` })).length, 1)

  await app.inject({ method: 'DELETE', url: `/nichos/${nicho.id}` })
  const restantes = db.prepare('SELECT COUNT(*) AS n FROM nicho_canais WHERE nicho_id = ?').get(nicho.id)
  assert.equal(restantes.n, 0)
})
