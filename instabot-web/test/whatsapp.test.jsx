import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockFetch } from './helpers.js'
import WhatsApp from '../src/pages/WhatsApp.jsx'

const grupos = [
  { id: 'g1@g.us', nome: 'Promo', membros: 120, favorito: 0 },
  { id: 'g2@g.us', nome: 'Ofertas', membros: 80, favorito: 1 }
]
const envios = [
  { id: 1, canal: 'whatsapp', grupo_id: 'g1@g.us', nome: 'Fone', status: 'enviado', enviado_em: '2026-01-01' },
  { id: 2, canal: 'whatsapp', grupo_id: 'g1@g.us', nome: 'Cera', status: 'erro', erro: 'timeout', enviado_em: null },
  { id: 3, canal: 'telegram', grupo_id: 'g1@g.us', nome: 'Outro canal', status: 'enviado' }
]
beforeEach(() => { window.innerWidth = 1200 })

it('seleciona o primeiro grupo e lista só envios de whatsapp daquele grupo', async () => {
  mockFetch({ 'GET /whatsapp/grupos': grupos, 'GET /envios': envios })
  render(<WhatsApp />)
  expect(await screen.findByText('enviados neste grupo')).toBeInTheDocument()
  expect(await screen.findByText('Fone')).toBeInTheDocument()
  expect(screen.getByText('✓ enviado')).toBeInTheDocument()
  expect(screen.getByText('timeout')).toBeInTheDocument()
  expect(screen.getByText('aguardando')).toBeInTheDocument()
  expect(screen.queryByText('Outro canal')).not.toBeInTheDocument()
})

it('restaura o grupo salvo no localStorage e salva ao trocar', async () => {
  localStorage.setItem('wa_grupo_ativo', 'g2@g.us')
  mockFetch({ 'GET /whatsapp/grupos': grupos, 'GET /envios': [] })
  const user = userEvent.setup()
  const { container } = render(<WhatsApp />)
  await waitFor(() => expect(container.querySelector('.wa-header-nome')).toHaveTextContent('Ofertas'))
  expect(screen.getByText('nenhum envio para este grupo ainda')).toBeInTheDocument()

  await user.click(screen.getAllByText('Promo')[0])
  expect(container.querySelector('.wa-header-nome')).toHaveTextContent('Promo')
  expect(localStorage.getItem('wa_grupo_ativo')).toBe('g1@g.us')
})

it('sem grupos mostra erro da API', async () => {
  mockFetch({ 'GET /whatsapp/grupos': { error: 'nenhum grupo cadastrado' }, 'GET /envios': [] })
  render(<WhatsApp />)
  expect(await screen.findByText('nenhum grupo cadastrado')).toBeInTheDocument()
})

it('sincronizar substitui a lista de grupos', async () => {
  const f = mockFetch({
    'GET /whatsapp/grupos': { error: 'vazio' }, 'GET /envios': [],
    'GET /whatsapp/grupos/sincronizar': grupos
  })
  const user = userEvent.setup()
  render(<WhatsApp />)
  await screen.findByText('vazio')
  await user.click(screen.getByTitle('sincronizar grupos do WhatsApp'))
  expect(await screen.findByText('Ofertas')).toBeInTheDocument()
  expect(f.callsTo('GET', '/whatsapp/grupos/sincronizar')).toHaveLength(1)
})

it('favoritar alterna a estrela sem trocar o grupo ativo', async () => {
  const f = mockFetch({
    'GET /whatsapp/grupos': grupos, 'GET /envios': [],
    'POST /whatsapp/grupos/g1%40g.us/favorito': { id: 'g1@g.us', favorito: true }
  })
  const user = userEvent.setup()
  const { container } = render(<WhatsApp />)
  await screen.findByText('Ofertas')
  const antes = container.querySelector('.wa-header-nome').textContent
  await user.click(screen.getAllByTitle('adicionar aos favoritos')[0])
  await waitFor(() => expect(screen.getAllByTitle('remover dos favoritos')).toHaveLength(2))
  expect(f.callsTo('POST', '/whatsapp/grupos/g1%40g.us/favorito')).toHaveLength(1)
  expect(container.querySelector('.wa-header-nome').textContent).toBe(antes)
})
