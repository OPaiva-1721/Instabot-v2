import { vi } from 'vitest'

/**
 * Substitui fetch por uma tabela de rotas.
 * routes: { 'GET /fila': dados | (url, init) => dados, ... }  (chave = "MÉTODO caminho-sem-/api")
 * Valores podem ser Error (rejeita) ou { __status, body } para resposta não-ok.
 */
export function mockFetch(routes = {}) {
  const calls = []
  const fn = vi.fn(async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase()
    const path = String(url).replace(/^\/api/, '')
    calls.push({ method, path, body: init.body, init })
    const key = Object.keys(routes).find(k => k === `${method} ${path}`)
      ?? Object.keys(routes).find(k => {
        const [m, p] = k.split(' ')
        return m === method && p.endsWith('*') && path.startsWith(p.slice(0, -1))
      })
    if (!key) return resp({ error: `sem mock para ${method} ${path}` }, false)
    let v = routes[key]
    if (typeof v === 'function') v = await v(path, init)
    if (v instanceof Error) throw v
    if (v && v.__status) return resp(v.body, v.__status < 400, v.__status)
    return resp(v)
  })
  fn.calls = calls
  fn.callsTo = (method, path) => calls.filter(c => c.method === method && c.path === path)
  vi.stubGlobal('fetch', fn)
  return fn
}

function resp(body, ok = true, status = 200) {
  return { ok, status, json: async () => body, blob: async () => new Blob([JSON.stringify(body)]) }
}

export const produto = (o = {}) => ({
  id: 1, nome: 'Fone Bluetooth', preco_antigo: 100, preco_novo: 50, desconto: 50, status: 'aguardando',
  copy: null, hashtags: null, imagem_path: null, imagem_url: 'http://img/1.jpg', nicho_id: null, nicho_nome: null, ...o
})
