// @vitest-environment node
import http from 'node:http'
import { mkdtempSync } from 'node:fs'

const BACK = 38091, FRONT = 38092
let backend, vistos

beforeAll(async () => {
  vistos = []
  backend = http.createServer((req, res) => {
    vistos.push({ url: req.url, ngrok: req.headers['ngrok-skip-browser-warning'] })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ ok: true, url: req.url }))
  })
  await new Promise(r => backend.listen(BACK, r))
  process.env.BACKEND_URL = `http://127.0.0.1:${BACK}/`   // barra final deve ser ignorada
  process.env.PORT = String(FRONT)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  await import('../server.js')
  await new Promise(r => setTimeout(r, 200))
})
afterAll(() => new Promise(r => backend.close(r)))

const get = (p) => fetch(`http://127.0.0.1:${FRONT}${p}`)

it('/api/* é repassado ao backend sem o prefixo /api', async () => {
  const body = await (await get('/api/fila?x=1')).json()
  expect(body.url).toBe('/fila?x=1')
})

it('/images/* e /tiktok/* mantêm o caminho original', async () => {
  expect((await (await get('/images/3.jpg')).json()).url).toBe('/images/3.jpg')
  expect((await (await get('/tiktok/callback?code=a')).json()).url).toBe('/tiktok/callback?code=a')
})

it('envia o header ngrok-skip-browser-warning ao backend', async () => {
  await get('/api/envios')
  expect(vistos.at(-1).ngrok).toBe('true')
})

it('backend fora do ar vira 502 com JSON', async () => {
  await new Promise(r => backend.close(r))
  const res = await get('/api/fila')
  expect(res.status).toBe(502)
  expect(await res.json()).toEqual({ error: 'backend indisponível' })
})
