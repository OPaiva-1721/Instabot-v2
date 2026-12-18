import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockFetch, produto } from './helpers.js'
import Queue from '../src/pages/Queue.jsx'

const fila = [
  produto({ id: 1, nome: 'Fone Bluetooth', nicho_nome: 'Eletrônicos' }),
  produto({ id: 2, nome: 'Cera Automotiva', status: 'gerado', copy: 'Brilho total', hashtags: '#carro' })
]

const base = (extra = {}) => mockFetch({
  'GET /fila': fila,
  'GET /fila/1': fila[0],
  'GET /fila/2': fila[1],
  'GET /canais?ativo=1': [{ id: 9, tipo: 'instagram', nome: 'IG Loja' }],
  ...extra
})

beforeEach(() => { window.innerWidth = 1200 })

it('lista a fila e mostra placeholder até selecionar um produto', async () => {
  base()
  render(<Queue />)
  expect(await screen.findByText('Fone Bluetooth')).toBeInTheDocument()
  expect(screen.getByText('selecione um produto na fila')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /aprovar/ })).not.toBeInTheDocument()
})

it('selecionar produto sem copy mostra cabeçalho com nicho e chat vazio', async () => {
  base()
  const user = userEvent.setup()
  render(<Queue />)
  await user.click(await screen.findByText('Fone Bluetooth'))
  expect(await screen.findByText('Eletrônicos')).toBeInTheDocument()
  expect(screen.getByText(/gere o post pra começar/)).toBeInTheDocument()
})

it('selecionar produto com copy inicia o chat com o histórico', async () => {
  base()
  const user = userEvent.setup()
  render(<Queue />)
  await user.click(await screen.findByText('Cera Automotiva'))
  expect(await screen.findByText(/Aqui está o copy gerado/)).toBeInTheDocument()
})

it('regerar chama /gerar e inicia o chat com o resultado', async () => {
  const f = base({ 'POST /fila/1/gerar': { copy: 'Copy novo', hashtags: ['#x'] } })
  const user = userEvent.setup()
  render(<Queue />)
  await user.click(await screen.findByText('Fone Bluetooth'))
  await user.click(await screen.findByRole('button', { name: /regerar/ }))
  expect(await screen.findByText(/"Copy novo"/)).toBeInTheDocument()
  expect(f.callsTo('POST', '/fila/1/gerar')).toHaveLength(1)
})

it('pedir ajuste ao agente chama /revisar com o pedido', async () => {
  const f = base({ 'POST /fila/2/revisar': { copy: 'Mais curto', hashtags: ['#c'] } })
  const user = userEvent.setup()
  render(<Queue />)
  await user.click(await screen.findByText('Cera Automotiva'))
  await user.click(await screen.findByRole('button', { name: 'Mais curto' }))
  expect(await screen.findByText(/Atualizado!/)).toBeInTheDocument()
  expect(JSON.parse(f.callsTo('POST', '/fila/2/revisar')[0].body).pedido).toBe('Mais curto')
})

it('aprovar abre o modal; publicar envia canais e fecha o modal sem erro', async () => {
  const f = base({ 'POST /fila/1/aprovar': { 9: { ok: true, nome: 'IG Loja' } } })
  const user = userEvent.setup()
  render(<Queue />)
  await user.click(await screen.findByText('Fone Bluetooth'))
  await user.click(await screen.findByRole('button', { name: /✓ aprovar/ }))
  await screen.findByText('IG Loja')
  await user.click(screen.getByRole('button', { name: /✓ publicar/ }))
  await waitFor(() => expect(screen.queryByText('aprovar publicação')).not.toBeInTheDocument())
  expect(JSON.parse(f.callsTo('POST', '/fila/1/aprovar')[0].body)).toEqual({ canal_ids: [9] })
  expect(screen.queryByText(/⚠/)).not.toBeInTheDocument()
})

it('falhas de publicação aparecem no banner e podem ser fechadas', async () => {
  base({ 'POST /fila/1/aprovar': { 9: { ok: false, nome: 'IG Loja', erro: 'token inválido' }, 10: { ok: false, nome: 'TG', erro: 'chat não achado' } } })
  const user = userEvent.setup()
  render(<Queue />)
  await user.click(await screen.findByText('Fone Bluetooth'))
  await user.click(await screen.findByRole('button', { name: /✓ aprovar/ }))
  await screen.findByText('IG Loja')
  await user.click(screen.getByRole('button', { name: /✓ publicar/ }))
  expect(await screen.findByText(/IG Loja: token inválido · TG: chat não achado/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '✕' }))
  expect(screen.queryByText(/token inválido/)).not.toBeInTheDocument()
})

it('processar fila chama o endpoint e recarrega a fila', async () => {
  const f = base({ 'POST /pipeline/processar-fila': { processados: 1, resultados: [] } })
  const user = userEvent.setup()
  render(<Queue />)
  await user.click(await screen.findByRole('button', { name: /processar fila \(1\)/ }))
  await waitFor(() => expect(f.callsTo('POST', '/pipeline/processar-fila')).toHaveLength(1))
  await waitFor(() => expect(f.callsTo('GET', '/fila').length).toBeGreaterThanOrEqual(2))
})

it('erro ao processar fila é exibido', async () => {
  base({ 'POST /pipeline/processar-fila': new Error('sem conexão') })
  const user = userEvent.setup()
  render(<Queue />)
  await user.click(await screen.findByRole('button', { name: /processar fila/ }))
  expect(await screen.findByText(/Erro ao processar fila: sem conexão/)).toBeInTheDocument()
})

it('no mobile, selecionar mostra o detalhe e ← volta para a lista', async () => {
  window.innerWidth = 500
  base()
  const user = userEvent.setup()
  const { container } = render(<Queue />)
  const page = container.querySelector('.queue-page')
  expect(page).toHaveAttribute('data-view', 'list')
  await user.click(await screen.findByText('Fone Bluetooth'))
  expect(page).toHaveAttribute('data-view', 'detail')
  await user.click(screen.getByRole('button', { name: '←' }))
  expect(page).toHaveAttribute('data-view', 'list')
})
