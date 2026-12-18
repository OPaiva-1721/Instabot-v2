import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockFetch } from './helpers.js'
import Canais from '../src/pages/Canais.jsx'

const canal = (o = {}) => ({ id: 1, tipo: 'telegram', nome: 'TG Loja', ativo: 1, config: JSON.stringify({ bot_token: 'tok', chat_id: '-100' }), ...o })
const rotas = (extra = {}) => mockFetch({ 'GET /canais': [canal()], 'GET /whatsapp/grupos': { error: 'vazio' }, ...extra })
beforeEach(() => { window.innerWidth = 1200 })

it('lista canais com badge do tipo e estado vazio', async () => {
  mockFetch({ 'GET /canais': [], 'GET /whatsapp/grupos': { error: 'x' } })
  const { unmount } = render(<Canais />)
  expect(await screen.findByText(/nenhum canal. clique nos botões/)).toBeInTheDocument()
  unmount()
  rotas()
  render(<Canais />)
  expect(await screen.findByText('TG Loja')).toBeInTheDocument()
  expect(screen.getAllByText('TG').length).toBeGreaterThan(0)
})

it.each([
  ['instagram', /account id/, 'ex: Instagram Moda'],
  ['telegram', /bot token/, 'ex: Canal TG Moda'],
  ['tiktok', /client key/, 'ex: TikTok Moda'],
  ['whatsapp', /url da evolution api/, 'ex: Grupo WPP Moda']
])('novo canal %s mostra os campos do tipo', async (tipo, label, placeholder) => {
  rotas()
  const user = userEvent.setup()
  render(<Canais />)
  await user.click(await screen.findByTitle(`novo canal ${{ instagram: 'Instagram', telegram: 'Telegram', tiktok: 'TikTok', whatsapp: 'WhatsApp' }[tipo]}`))
  expect(screen.getByText(label)).toBeInTheDocument()
  expect(screen.getByPlaceholderText(placeholder)).toBeInTheDocument()
  expect(screen.getByText(`novo canal ${tipo}`)).toBeInTheDocument()
})

it('criar canal faz POST com tipo, nome e config e passa para modo edição', async () => {
  const f = rotas({ 'POST /canais': canal({ id: 7, nome: 'Novo TG', config: JSON.stringify({ bot_token: 'abc', chat_id: '' }) }) })
  const user = userEvent.setup()
  render(<Canais />)
  await user.click(await screen.findByTitle('novo canal Telegram'))
  const salvar = screen.getByRole('button', { name: /salvar/ })
  expect(salvar).toBeDisabled()
  await user.type(screen.getByPlaceholderText('ex: Canal TG Moda'), 'Novo TG')
  await user.type(screen.getByPlaceholderText('123456:ABCdef...'), 'abc')
  await user.click(salvar)
  expect(await screen.findByText('editar — Novo TG')).toBeInTheDocument()
  expect(JSON.parse(f.callsTo('POST', '/canais')[0].body)).toEqual({ tipo: 'telegram', nome: 'Novo TG', config: { bot_token: 'abc', chat_id: '' } })
})

it('editar usa PUT e erro da API aparece', async () => {
  const f = rotas({ 'PUT /canais/1': { error: 'tipo inválido' } })
  const user = userEvent.setup()
  render(<Canais />)
  await user.click(await screen.findByText('TG Loja'))
  expect(screen.getByDisplayValue('-100')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'ativo' }))
  await user.click(screen.getByRole('button', { name: /salvar/ }))
  expect(await screen.findByText('tipo inválido')).toBeInTheDocument()
  expect(JSON.parse(f.callsTo('PUT', '/canais/1')[0].body)).toMatchObject({ nome: 'TG Loja', ativo: 0 })
})

it('bolinha de status alterna ativo sem abrir o canal', async () => {
  const f = rotas({ 'PUT /canais/1': canal() })
  const user = userEvent.setup()
  const { container } = render(<Canais />)
  await screen.findByText('TG Loja')
  await user.click(container.querySelector('.canal-status-dot'))
  expect(JSON.parse(f.callsTo('PUT', '/canais/1')[0].body)).toEqual({ ativo: false })
  expect(screen.queryByText('editar — TG Loja')).not.toBeInTheDocument()
})

it('excluir só apaga após confirmação', async () => {
  const f = rotas({ 'DELETE /canais/1': { ok: true } })
  const user = userEvent.setup()
  render(<Canais />)
  await user.click(await screen.findByText('TG Loja'))
  vi.stubGlobal('confirm', vi.fn(() => false))
  await user.click(screen.getByRole('button', { name: 'excluir' }))
  expect(f.callsTo('DELETE', '/canais/1')).toHaveLength(0)
  vi.stubGlobal('confirm', vi.fn(() => true))
  await user.click(screen.getByRole('button', { name: 'excluir' }))
  await waitFor(() => expect(f.callsTo('DELETE', '/canais/1')).toHaveLength(1))
})

it('whatsapp usa select de grupos quando existem, senão input livre', async () => {
  mockFetch({ 'GET /canais': [], 'GET /whatsapp/grupos': [{ id: 'g1', nome: 'Promo', membros: 5 }] })
  const user = userEvent.setup()
  const { unmount } = render(<Canais />)
  await user.click(await screen.findByTitle('novo canal WhatsApp'))
  expect(await screen.findByRole('option', { name: 'Promo (5 membros)' })).toBeInTheDocument()
  unmount()

  mockFetch({ 'GET /canais': [], 'GET /whatsapp/grupos': { error: 'vazio' } })
  render(<Canais />)
  await user.click(await screen.findByTitle('novo canal WhatsApp'))
  expect(screen.getByPlaceholderText('120363...@g.us')).toBeInTheDocument()
})

describe('TikTok OAuth', () => {
  const tk = (cfg) => canal({ id: 4, tipo: 'tiktok', nome: 'Loja TikTok', config: JSON.stringify(cfg) })

  it('canal novo pede para salvar antes de conectar', async () => {
    rotas()
    const user = userEvent.setup()
    render(<Canais />)
    await user.click(await screen.findByTitle('novo canal TikTok'))
    expect(screen.getByText(/salve o canal primeiro/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /conectar conta/ })).not.toBeInTheDocument()
  })

  it('botão conectar exige client key e secret', async () => {
    rotas({ 'GET /canais': [tk({ client_key: '', client_secret: '' })] })
    const user = userEvent.setup()
    render(<Canais />)
    await user.click(await screen.findByText('Loja TikTok'))
    expect(screen.getByRole('button', { name: 'conectar conta TikTok' })).toBeDisabled()
    expect(screen.getByText('conta não conectada')).toBeInTheDocument()
  })

  it('conectar abre popup, faz polling e atualiza quando o token aparece', async () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    let conectado = false
    rotas({
      'GET /canais': [tk({ client_key: 'ck', client_secret: 'cs' })],
      'GET /canais/4': () => tk({ client_key: 'ck', client_secret: 'cs', ...(conectado ? { access_token: 'AT', display_name: 'loja' } : {}) })
    })
    const user = userEvent.setup()
    render(<Canais />)
    await user.click(await screen.findByText('Loja TikTok'))

    vi.useFakeTimers({ shouldAdvanceTime: true })
    await user.click(screen.getByRole('button', { name: 'conectar conta TikTok' }))
    expect(open).toHaveBeenCalledWith('/api/tiktok/auth?canal_id=4', '_blank', expect.any(String))
    expect(screen.getByRole('button', { name: 'aguardando autorização...' })).toBeDisabled()

    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByText('conta não conectada')).toBeInTheDocument() // ainda sem token

    conectado = true
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(screen.getByText('✓ conectado como @loja')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'reconectar conta' })).toBeEnabled()
  })

  it('polling para após 60 tentativas', async () => {
    vi.stubGlobal('open', vi.fn())
    const f = rotas({
      'GET /canais': [tk({ client_key: 'ck', client_secret: 'cs' })],
      'GET /canais/4': tk({ client_key: 'ck', client_secret: 'cs' })
    })
    const user = userEvent.setup()
    render(<Canais />)
    await user.click(await screen.findByText('Loja TikTok'))
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await user.click(screen.getByRole('button', { name: 'conectar conta TikTok' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000 * 70) })
    expect(f.callsTo('GET', '/canais/4').length).toBe(60)
  })
})
