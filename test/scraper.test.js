import { test, mock, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

let nodes = []
mock.module('axios', { defaultExport: { post: async () => ({ data: { data: { productOfferV2: { nodes } } } }) } })
mock.module('../src/services/pipeline.js', { namedExports: { processarAutomatico: async () => ({}) } })

let db, rodarScraper
before(async () => {
  process.env.SHOPEE_APP_ID = 'id'
  process.env.SHOPEE_SECRET = 's'
  db = (await import('../src/db/index.js')).default
  ;({ rodarScraper } = await import('../src/scraper/index.js'))
})
beforeEach(() => {
  db.exec('DELETE FROM produtos; DELETE FROM nichos')
  process.env.DESCONTO_MINIMO = '20'
})

const item = (o) => ({ itemId: 1, productName: 'Produto', priceMin: '80', priceMax: '100', priceDiscountRate: 20, imageUrl: 'u', offerLink: 'l', ...o })
const todos = () => db.prepare('SELECT * FROM produtos').all()

test('insere produto acima do desconto mínimo e calcula preço antigo', async () => {
  nodes = [item({ itemId: 7, priceMin: '80', priceDiscountRate: 20 })]
  await rodarScraper()
  const [p] = todos()
  assert.equal(p.shopee_id, '7')
  assert.equal(p.preco_novo, 80)
  assert.equal(p.preco_antigo, 100)
})

test('ignora produto abaixo do desconto mínimo', async () => {
  nodes = [item({ priceDiscountRate: 10 }), item({ itemId: 2, priceDiscountRate: undefined })]
  await rodarScraper()
  assert.equal(todos().length, 0)
})

test('nicho casa por palavra-chave e impõe seu próprio desconto mínimo', async () => {
  const id = Number(db.prepare("INSERT INTO nichos (nome, palavras_chave, desconto_minimo) VALUES ('Carro','cera, pneu',40)").run().lastInsertRowid)
  nodes = [
    item({ itemId: 1, productName: 'Cera Automotiva', priceDiscountRate: 50 }),
    item({ itemId: 2, productName: 'PNEU aro 14', priceDiscountRate: 30 }), // abaixo de 40 do nicho
    item({ itemId: 3, productName: 'Outro', priceDiscountRate: 25 })        // sem nicho, usa global 20
  ]
  await rodarScraper()
  const por = Object.fromEntries(todos().map(p => [p.shopee_id, p.nicho_id]))
  assert.deepEqual(por, { 1: id, 3: null })
})

test('não duplica produto já visto nas últimas 24h', async () => {
  nodes = [item({ itemId: 5 })]
  await rodarScraper()
  await rodarScraper()
  assert.equal(todos().length, 1)
})

test('sem desconto usa priceMax como preço antigo', async () => {
  process.env.DESCONTO_MINIMO = '0'
  nodes = [item({ priceDiscountRate: 0, priceMin: '50', priceMax: '70' })]
  await rodarScraper()
  assert.equal(todos()[0].preco_antigo, 70)
})
