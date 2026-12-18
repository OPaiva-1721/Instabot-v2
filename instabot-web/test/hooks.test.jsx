import { renderHook, act, waitFor } from '@testing-library/react'
import { mockFetch, produto } from './helpers.js'
import { useMobile } from '../src/hooks/useMobile.js'
import { useAgent } from '../src/hooks/useAgent.js'
import { useQueue, useProduto } from '../src/hooks/useQueue.js'

describe('useMobile', () => {
  const setWidth = (w) => { window.innerWidth = w; window.dispatchEvent(new Event('resize')) }

  it('reflete a largura da janela e reage a resize (breakpoint 768)', () => {
    window.innerWidth = 1200
    const { result } = renderHook(() => useMobile())
    expect(result.current).toBe(false)
    act(() => setWidth(768))
    expect(result.current).toBe(true)
    act(() => setWidth(769))
    expect(result.current).toBe(false)
  })

  it('remove o listener ao desmontar', () => {
    const spy = vi.spyOn(window, 'removeEventListener')
    renderHook(() => useMobile()).unmount()
    expect(spy).toHaveBeenCalledWith('resize', expect.any(Function))
  })
})

describe('useAgent', () => {
  it('iniciar monta o histórico inicial com produto, copy e hashtags (array ou string)', () => {
    const { result } = renderHook(() => useAgent(vi.fn()))
    act(() => result.current.iniciar(produto(), { copy: 'meu copy', hashtags: ['#a', '#b'] }))
    const [u, a] = result.current.historico
    expect(u.role).toBe('user')
    expect(u.content).toContain('Preço: R$ 50.00 (50% off)')
    expect(u.content).toContain('#a #b')
    expect(a.role).toBe('assistant')
    expect(a.content).toContain('"meu copy"')

    act(() => result.current.iniciar(produto(), { copy: 'x', hashtags: '#z' }))
    expect(result.current.historico[0].content).toContain('Hashtags: #z')
  })

  it('enviar chama revisar com histórico + pedido, adiciona resposta e controla thinking', async () => {
    let resolver
    const revisar = vi.fn(() => new Promise(r => { resolver = r }))
    const { result } = renderHook(() => useAgent(revisar))
    act(() => result.current.iniciar(produto(), { copy: 'c', hashtags: '#a' }))

    let p
    act(() => { p = result.current.enviar('mais curto') })
    expect(result.current.thinking).toBe(true)
    expect(revisar).toHaveBeenCalledTimes(1)
    const [hist, pedido] = revisar.mock.calls[0]
    expect(pedido).toBe('mais curto')
    expect(hist).toHaveLength(3)
    expect(hist.at(-1)).toEqual({ role: 'user', content: 'mais curto' })

    await act(async () => { resolver({ copy: 'novo', hashtags: ['#x'] }); await p })
    expect(result.current.thinking).toBe(false)
    expect(result.current.historico).toHaveLength(4)
    expect(result.current.historico.at(-1).content).toContain('"novo"')
  })

  it('resetar limpa histórico e thinking', () => {
    const { result } = renderHook(() => useAgent(vi.fn()))
    act(() => result.current.iniciar(produto(), { copy: 'c', hashtags: '' }))
    act(() => result.current.resetar())
    expect(result.current.historico).toEqual([])
    expect(result.current.thinking).toBe(false)
  })

  it('usa sempre a versão mais recente do revisarFn', async () => {
    const a = vi.fn(async () => ({ copy: 'a', hashtags: [] }))
    const b = vi.fn(async () => ({ copy: 'b', hashtags: [] }))
    const { result, rerender } = renderHook(({ fn }) => useAgent(fn), { initialProps: { fn: a } })
    rerender({ fn: b })
    await act(async () => { await result.current.enviar('x') })
    expect(a).not.toHaveBeenCalled()
    expect(b).toHaveBeenCalled()
  })
})

describe('useQueue', () => {
  it('carrega a fila e encerra loading', async () => {
    mockFetch({ 'GET /fila': [produto({ id: 1 }), produto({ id: 2 })] })
    const { result } = renderHook(() => useQueue())
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.produtos).toHaveLength(2)
  })

  it('refaz o fetch a cada 15s, exceto com a aba oculta, e limpa o timer ao desmontar', async () => {
    vi.useFakeTimers()
    const f = mockFetch({ 'GET /fila': [] })
    const { unmount } = renderHook(() => useQueue())
    await act(async () => {})
    expect(f).toHaveBeenCalledTimes(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(f).toHaveBeenCalledTimes(2)

    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(f).toHaveBeenCalledTimes(2)
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })

    unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('para de carregar mesmo se o fetch falhar', async () => {
    mockFetch({ 'GET /fila': new Error('offline') })
    const { result } = renderHook(() => useQueue())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.produtos).toEqual([])
  })
})

describe('useProduto', () => {
  it('sem id não busca e mantém null', () => {
    const f = mockFetch()
    const { result } = renderHook(() => useProduto(null))
    expect(result.current.produto).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })

  it('busca o produto pelo id', async () => {
    mockFetch({ 'GET /fila/5': produto({ id: 5 }) })
    const { result } = renderHook(() => useProduto(5))
    await waitFor(() => expect(result.current.produto?.id).toBe(5))
  })

  it('descarta resposta de um id antigo quando o id muda', async () => {
    let liberar
    mockFetch({
      'GET /fila/1': () => new Promise(r => { liberar = () => r(produto({ id: 1, nome: 'velho' })) }),
      'GET /fila/2': produto({ id: 2, nome: 'novo' })
    })
    const { result, rerender } = renderHook(({ id }) => useProduto(id), { initialProps: { id: 1 } })
    rerender({ id: 2 })
    await waitFor(() => expect(result.current.produto?.nome).toBe('novo'))
    await act(async () => { liberar() })
    expect(result.current.produto.nome).toBe('novo')
  })

  it('gerar faz POST, mescla dados, marca status gerado e controla loading', async () => {
    const f = mockFetch({
      'GET /fila/1': produto(),
      'POST /fila/1/gerar': { copy: 'copy gerado', hashtags: '#a' }
    })
    const { result } = renderHook(() => useProduto(1))
    await waitFor(() => expect(result.current.produto).not.toBeNull())
    await act(async () => { await result.current.gerar() })
    expect(result.current.produto).toMatchObject({ copy: 'copy gerado', status: 'gerado' })
    expect(result.current.loading).toBe(false)
    expect(f.callsTo('POST', '/fila/1/gerar')).toHaveLength(1)
  })

  it('revisar envia historico e pedido em JSON e mescla o resultado', async () => {
    const f = mockFetch({ 'GET /fila/1': produto(), 'POST /fila/1/revisar': { copy: 'rev', hashtags: ['#r'] } })
    const { result } = renderHook(() => useProduto(1))
    await waitFor(() => expect(result.current.produto).not.toBeNull())
    await act(async () => { await result.current.revisar([{ role: 'user', content: 'a' }], 'curto') })
    expect(JSON.parse(f.callsTo('POST', '/fila/1/revisar')[0].body)).toEqual({ historico: [{ role: 'user', content: 'a' }], pedido: 'curto' })
    expect(result.current.produto.copy).toBe('rev')
  })

  it('aprovar envia canal_ids e devolve o resultado', async () => {
    const f = mockFetch({ 'GET /fila/1': produto(), 'POST /fila/1/aprovar': { 3: { ok: true } } })
    const { result } = renderHook(() => useProduto(1))
    await waitFor(() => expect(result.current.produto).not.toBeNull())
    let r
    await act(async () => { r = await result.current.aprovar([3]) })
    expect(r).toEqual({ 3: { ok: true } })
    expect(JSON.parse(f.callsTo('POST', '/fila/1/aprovar')[0].body)).toEqual({ canal_ids: [3] })
  })
})
