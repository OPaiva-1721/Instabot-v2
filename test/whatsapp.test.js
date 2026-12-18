import { test, mock, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'

let resposta, erro, ultimaChamada
mock.module('axios', { defaultExport: { get: async (url, opts) => {
  ultimaChamada = { url, opts }
  if (erro) throw erro
  return { data: resposta }
} } })

let app, db
before(async () => {
  db = (await import('../src/db/index.js')).default
  app = Fastify()
  await app.register((await import('../src/routes/whatsapp.js')).default)
  await app.ready()
})
after(() => app.close())
beforeEach(() => {
  db.exec('DELETE FROM grupos_wpp')
  erro = null; resposta = []
  process.env.EVOLUTION_API_URL = 'http://evo'
  process.env.EVOLUTION_API_KEY = 'k'
  process.env.EVOLUTION_INSTANCE = 'inst'
})
const grupo = (id, nome, fav = 0) => db.prepare('INSERT INTO grupos_wpp (id, nome, favorito) VALUES (?, ?, ?)').run(id, nome, fav)

test('GET /whatsapp/grupos: 404 quando vazio', async () => {
  assert.equal((await app.inject({ url: '/whatsapp/grupos' })).statusCode, 404)
})

test('GET /whatsapp/grupos: devolve só favoritos se houver, senão todos', async () => {
  grupo('a', 'B'); grupo('b', 'A')
  assert.deepEqual(JSON.parse((await app.inject({ url: '/whatsapp/grupos' })).body).map(g => g.id), ['b', 'a'])
  grupo('c', 'Z', 1)
  assert.deepEqual(JSON.parse((await app.inject({ url: '/whatsapp/grupos' })).body).map(g => g.id), ['c'])
})

test('favorito alterna e dá 404 para grupo inexistente', async () => {
  grupo('g1', 'G')
  assert.equal((await app.inject({ method: 'POST', url: '/whatsapp/grupos/zz/favorito' })).statusCode, 404)
  let r = JSON.parse((await app.inject({ method: 'POST', url: '/whatsapp/grupos/g1/favorito' })).body)
  assert.deepEqual(r, { id: 'g1', favorito: true })
  r = JSON.parse((await app.inject({ method: 'POST', url: '/whatsapp/grupos/g1/favorito' })).body)
  assert.equal(r.favorito, false)
})

test('sincronizar: 500 sem configuração', async () => {
  delete process.env.EVOLUTION_API_URL
  assert.equal((await app.inject({ url: '/whatsapp/grupos/sincronizar' })).statusCode, 500)
})

test('sincronizar: grava grupos, atualiza existentes e preserva favorito', async () => {
  grupo('g1', 'Velho', 1)
  resposta = [{ id: 'g1', subject: 'Novo', size: 10 }, { id: 'g2', size: 3 }]
  const res = await app.inject({ url: '/whatsapp/grupos/sincronizar' })
  assert.equal(res.statusCode, 200)
  assert.equal(ultimaChamada.url, 'http://evo/group/fetchAllGroups/inst')
  assert.equal(ultimaChamada.opts.headers.apikey, 'k')
  const por = Object.fromEntries(JSON.parse(res.body).map(g => [g.id, g]))
  assert.equal(por.g1.nome, 'Novo')
  assert.equal(por.g1.membros, 10)
  assert.equal(por.g1.favorito, 1)
  assert.equal(por.g2.nome, 'g2') // sem subject usa o id
})

test('sincronizar: resposta que não é array não grava nada; erro da API vira 500 com mensagem', async () => {
  resposta = { foo: 1 }
  assert.deepEqual(JSON.parse((await app.inject({ url: '/whatsapp/grupos/sincronizar' })).body), [])
  erro = Object.assign(new Error('x'), { response: { data: { message: 'instância offline' } } })
  const r = await app.inject({ url: '/whatsapp/grupos/sincronizar' })
  assert.equal(r.statusCode, 500)
  assert.equal(JSON.parse(r.body).error, 'instância offline')
})
