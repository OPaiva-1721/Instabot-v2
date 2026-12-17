import { test, mock, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import sharp from 'sharp'

const dir = mkdtempSync(join(tmpdir(), 'img-'))
process.env.IMAGES_DIR = dir

let baixada
mock.module('axios', { defaultExport: { get: async (url, opts) => { baixada = { url, opts }; return { data: await sharp({ create: { width: 300, height: 200, channels: 3, background: '#336699' } }).png().toBuffer() } } } })

let processarImagem
before(async () => { ({ processarImagem } = await import('../src/agent/image.js')) })
after(() => rmSync(dir, { recursive: true, force: true }))

test('gera JPEG 1080x1080 em IMAGES_DIR/<id>.jpg, com overlay de preço', async () => {
  const path = await processarImagem({ id: 7, imagem_url: 'http://x/i.png', preco_antigo: 100, preco_novo: 50, desconto: 50 })
  assert.equal(path, join(dir, '7.jpg'))
  assert.equal(baixada.url, 'http://x/i.png')
  assert.equal(baixada.opts.responseType, 'arraybuffer')
  const meta = await sharp(path).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', 1080, 1080])
})

test('sem preço gera a imagem sem overlay (visualmente diferente da versão com overlay)', async () => {
  const sem = await processarImagem({ id: 8, imagem_url: 'u', preco_novo: null })
  const com = await processarImagem({ id: 9, imagem_url: 'u', preco_antigo: 100, preco_novo: 50, desconto: 50 })
  const [a, b] = await Promise.all([sharp(sem).raw().toBuffer(), sharp(com).raw().toBuffer()])
  assert.notDeepEqual(a, b)
  // faixa inferior do overlay é escura; sem overlay segue a cor original
  const px = async (p) => (await sharp(p).extract({ left: 100, top: 900, width: 1, height: 1 }).raw().toBuffer())[0]
  assert.ok(await px(com) < await px(sem))
})
