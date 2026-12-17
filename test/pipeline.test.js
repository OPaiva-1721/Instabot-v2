import { test, mock, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const chamadas = []
const falhar = new Set()
const stub = (nome, ret) => async (...a) => {
  chamadas.push(nome)
  if (falhar.has(nome)) throw new Error(`${nome} falhou`)
  return ret
}

mock.module('../src/agent/claude.js', { namedExports: { gerarCopy: stub('claude', { copy: 'c', hashtags: ['#a', '#b'] }) } })
mock.module('../src/agent/image.js', { namedExports: { processarImagem: stub('imagem', '/tmp/x.jpg') } })
mock.module('../src/services/instagram.js', { namedExports: { publicarPost: stub('instagram', 'post1') } })
mock.module('../src/services/evolution.js', { namedExports: { enviarParaGrupo: stub('whatsapp') } })
mock.module('../src/services/telegram.js', { namedExports: { enviarParaCanal: stub('telegram') } })
mock.module('../src/services/tiktok.js', { namedExports: { publicarPost: stub('tiktok', 'pub1') } })

let db, pipeline
before(async () => {
  db = (await import('../src/db/index.js')).default
  pipeline = await import('../src/services/pipeline.js')
})

function criarProduto(extra = {}) {
  const r = db.prepare(`INSERT INTO produtos (shopee_id, nome, imagem_url, imagem_path, nicho_id)
    VALUES (?, 'P', 'http://i', ?, ?)`).run(String(Math.random()), extra.imagem_path ?? '/tmp/x.jpg', extra.nicho_id ?? null)
  return db.prepare('SELECT * FROM produtos WHERE id = ?').get(r.lastInsertRowid)
}
function criarCanal(tipo, ativo = 1) {
  const r = db.prepare('INSERT INTO canais (tipo, nome, config, ativo) VALUES (?, ?, ?, ?)').run(tipo, tipo, '{}', ativo)
  return Number(r.lastInsertRowid)
}
const status = (id) => db.prepare('SELECT status FROM produtos WHERE id = ?').get(id).status

beforeEach(() => { chamadas.length = 0; falhar.clear(); delete process.env.PUBLIC_URL })

test('gerarParaProduto grava copy, hashtags e status gerado', async () => {
  const p = criarProduto()
  const salvo = await pipeline.gerarParaProduto(p)
  assert.equal(salvo.status, 'gerado')
  assert.equal(salvo.copy, 'c')
  assert.equal(salvo.hashtags, '#a #b')
  assert.equal(salvo.hook, '')
})

test('publicarProduto: instagram/tiktok sem PUBLIC_URL falham sem chamar o serviço', async () => {
  const p = criarProduto()
  const ids = [criarCanal('instagram'), criarCanal('tiktok')]
  const res = await pipeline.publicarProduto(p, ids)
  assert.ok(Object.values(res).every(r => !r.ok && /PUBLIC_URL/.test(r.erro)))
  assert.deepEqual(chamadas, [])
  assert.equal(status(p.id), 'erro')
})

test('publicarProduto: sucesso parcial marca aprovado e registra envios', async () => {
  process.env.PUBLIC_URL = 'https://x.test/'
  falhar.add('telegram')
  const p = criarProduto()
  const ig = criarCanal('instagram'), tg = criarCanal('telegram')
  const res = await pipeline.publicarProduto(p, [ig, tg])
  assert.equal(res[ig].ok, true)
  assert.equal(res[ig].postId, 'post1')
  assert.equal(res[tg].ok, false)
  assert.equal(status(p.id), 'aprovado')
  const envios = db.prepare('SELECT canal, status, erro FROM envios WHERE produto_id = ? ORDER BY canal').all(p.id)
  assert.deepEqual(envios.map(e => [e.canal, e.status]), [['instagram', 'enviado'], ['telegram', 'erro']])
  assert.equal(envios[1].erro, 'telegram falhou')
})

test('publicarProduto: ignora canal inexistente e rejeita tipo desconhecido', async () => {
  const p = criarProduto()
  const estranho = criarCanal('orkut')
  const res = await pipeline.publicarProduto(p, [estranho, 9999])
  assert.equal(Object.keys(res).length, 1)
  assert.match(res[estranho].erro, /tipo desconhecido/)
})

test('publicarProduto gera imagem quando o produto não tem', async () => {
  const p = criarProduto({ imagem_path: null })
  p.imagem_path = null
  await pipeline.publicarProduto(p, [criarCanal('whatsapp')])
  assert.ok(chamadas.includes('imagem'))
  assert.equal(db.prepare('SELECT imagem_path FROM produtos WHERE id = ?').get(p.id).imagem_path, '/tmp/x.jpg')
})

test('processarAutomatico pula produto sem canais', async () => {
  const p = criarProduto()
  assert.deepEqual(await pipeline.processarAutomatico(p), { skipped: true })
  assert.deepEqual(chamadas, [])
})

test('processarAutomatico usa só canais ativos do nicho', async () => {
  const nichoId = Number(db.prepare("INSERT INTO nichos (nome) VALUES ('N')").run().lastInsertRowid)
  const on = criarCanal('whatsapp', 1), off = criarCanal('telegram', 0)
  for (const c of [on, off]) db.prepare('INSERT INTO nicho_canais VALUES (?, ?)').run(nichoId, c)
  const p = criarProduto({ nicho_id: nichoId })
  const res = await pipeline.processarAutomatico(p)
  assert.deepEqual(Object.keys(res).map(Number), [on])
  assert.ok(chamadas.includes('claude') && chamadas.includes('whatsapp') && !chamadas.includes('telegram'))
})
