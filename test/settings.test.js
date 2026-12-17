import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import Fastify from 'fastify'
import multipart from '@fastify/multipart'

const dir = mkdtempSync(join(tmpdir(), 'instabot-'))
process.env.ENV_PATH = join(dir, '.env')
process.env.DATA_DIR = dir

let app
before(async () => {
  app = Fastify()
  await app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024 } })
  await app.register((await import('../src/routes/settings.js')).default)
  await app.ready()
})
after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }) })
beforeEach(() => {
  writeFileSync(process.env.ENV_PATH, '# comentário\nSHOPEE_APP_ID=abc\nOUTRA=mantida\nCLAUDE_TOM=sério=ok\n')
  rmSync(join(dir, 'logo.png'), { force: true })
})

test('GET /settings: só chaves permitidas, vazio quando ausente, não vaza o resto', async () => {
  const s = JSON.parse((await app.inject({ url: '/settings' })).body)
  assert.equal(s.SHOPEE_APP_ID.value, 'abc')
  assert.equal(s.CLAUDE_TOM.value, 'sério=ok') // '=' no valor é preservado
  assert.equal(s.SHOPEE_SECRET.value, '')
  assert.ok(!('OUTRA' in s))
})

test('POST /settings: atualiza existente, adiciona nova, ignora não permitida, mantém comentários', async () => {
  const res = await app.inject({ method: 'POST', url: '/settings', payload: { SHOPEE_APP_ID: 'novo', DESCONTO_MINIMO: 30, HACK: 'x' } })
  assert.deepEqual(JSON.parse(res.body), { ok: true })
  const txt = readFileSync(process.env.ENV_PATH, 'utf8')
  assert.match(txt, /# comentário/)
  assert.match(txt, /^SHOPEE_APP_ID=novo$/m)
  assert.match(txt, /^DESCONTO_MINIMO=30$/m)
  assert.match(txt, /^OUTRA=mantida$/m)
  assert.doesNotMatch(txt, /HACK/)
  assert.equal(process.env.DESCONTO_MINIMO, '30') // aplica em runtime
  assert.equal(process.env.HACK, undefined)
  delete process.env.DESCONTO_MINIMO; delete process.env.SHOPEE_APP_ID
})

function upload(buf, type, name = 'logo.png') {
  const fd = new FormData()
  fd.append('file', new Blob([buf], { type }), name)
  return app.inject({ method: 'POST', url: '/settings/logo', payload: fd })
}

test('logo: 404 sem arquivo; upload PNG salva e GET devolve', async () => {
  assert.equal((await app.inject({ url: '/settings/logo' })).statusCode, 404)
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
  const up = await upload(png, 'image/png')
  assert.equal(up.statusCode, 200)
  assert.ok(existsSync(join(dir, 'logo.png')))
  const got = await app.inject({ url: '/settings/logo' })
  assert.equal(got.headers['content-type'], 'image/png')
  assert.deepEqual(got.rawPayload, png)
})

test('logo: rejeita tipo não suportado', async () => {
  const r = await upload(Buffer.from('gif'), 'image/gif', 'a.gif')
  assert.equal(r.statusCode, 400)
  assert.match(r.body, /PNG ou JPEG/)
  assert.ok(!existsSync(join(dir, 'logo.png')))
})

test('logo: POST sem multipart não derruba o servidor com 500 de lógica própria', async () => {
  const r = await app.inject({ method: 'POST', url: '/settings/logo', payload: {} })
  assert.ok(r.statusCode >= 400 && r.statusCode < 500)
})
