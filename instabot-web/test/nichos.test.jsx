import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockFetch } from './helpers.js'
import Nichos from '../src/pages/Nichos.jsx'

const nicho = { id: 1, nome: 'Carros', palavras_chave: 'cera,pneu', desconto_minimo: 30, claude_tom: 'formal', claude_prompt_base: '', claude_hashtags_padrao: '', ativo: 1 }
const canais = [{ id: 10, tipo: 'instagram', nome: 'IG', ativo: 1 }, { id: 11, tipo: 'whatsapp', nome: 'WPP', ativo: 0 }]
const rotas = (extra = {}) => mockFetch({
  'GET /nichos': [nicho], 'GET /canais': canais, 'GET /nichos/1/canais': [canais[0]], ...extra
})
beforeEach(() => { window.innerWidth = 1200 })

it('estado vazio orienta a criar o primeiro nicho', async () => {
  mockFetch({ 'GET /nichos': [], 'GET /canais': [] })
  render(<Nichos />)
  expect(await screen.findByText(/nenhum nicho. clique em \+/)).toBeInTheDocument()
  expect(screen.getByText(/crie seu primeiro nicho/)).toBeInTheDocument()
})

it('selecionar carrega formulário e canais associados', async () => {
  rotas()
  const user = userEvent.setup()
  render(<Nichos />)
  await user.click(await screen.findByText('Carros'))
  expect(await screen.findByText('editar — Carros')).toBeInTheDocument()
  expect(screen.getByDisplayValue('cera,pneu')).toBeInTheDocument()
  const [ig, wpp] = await screen.findAllByRole('checkbox')
  await waitFor(() => expect(ig).toBeChecked())
  expect(wpp).not.toBeChecked()
  expect(screen.getByText('inativo')).toBeInTheDocument()
})

it('marcar/desmarcar canal de nicho existente faz POST/DELETE imediatamente', async () => {
  const f = rotas({ 'POST /nichos/1/canais/11': { ok: true }, 'DELETE /nichos/1/canais/10': { ok: true } })
  const user = userEvent.setup()
  render(<Nichos />)
  await user.click(await screen.findByText('Carros'))
  const [ig, wpp] = await screen.findAllByRole('checkbox')
  await waitFor(() => expect(ig).toBeChecked())
  await user.click(wpp)
  await user.click(ig)
  expect(f.callsTo('POST', '/nichos/1/canais/11')).toHaveLength(1)
  expect(f.callsTo('DELETE', '/nichos/1/canais/10')).toHaveLength(1)
  await waitFor(() => expect(ig).not.toBeChecked())
  expect(wpp).toBeChecked()
})

it('novo nicho: salvar desabilitado sem nome; cria e associa canais marcados', async () => {
  const f = rotas({
    'POST /nichos': { ...nicho, id: 5, nome: 'Casa' },
    'POST /nichos/5/canais/10': { ok: true }
  })
  const user = userEvent.setup()
  render(<Nichos />)
  await user.click(await screen.findByTitle('novo nicho'))
  const salvar = screen.getByRole('button', { name: /salvar/ })
  expect(salvar).toBeDisabled()
  await user.type(screen.getByPlaceholderText('ex: Moda Feminina'), 'Casa')
  expect(salvar).toBeEnabled()
  await user.click((await screen.findAllByRole('checkbox'))[0])
  await user.click(salvar)
  expect(await screen.findByText('editar — Casa')).toBeInTheDocument()
  expect(JSON.parse(f.callsTo('POST', '/nichos')[0].body)).toMatchObject({ nome: 'Casa', desconto_minimo: 20 })
  expect(f.callsTo('POST', '/nichos/5/canais/10')).toHaveLength(1)
})

it('editar envia PUT com os campos alterados e mostra erro da API', async () => {
  const f = rotas({ 'PUT /nichos/1': { error: 'nome inválido' } })
  const user = userEvent.setup()
  render(<Nichos />)
  await user.click(await screen.findByText('Carros'))
  const campo = await screen.findByDisplayValue('Carros')
  await user.clear(campo); await user.type(campo, 'Autos')
  await user.click(screen.getByRole('button', { name: /salvar/ }))
  expect(await screen.findByText('nome inválido')).toBeInTheDocument()
  expect(JSON.parse(f.callsTo('PUT', '/nichos/1')[0].body).nome).toBe('Autos')
})

it('excluir pede confirmação; só apaga se confirmar', async () => {
  const f = rotas({ 'DELETE /nichos/1': { ok: true } })
  const user = userEvent.setup()
  render(<Nichos />)
  await user.click(await screen.findByText('Carros'))
  vi.stubGlobal('confirm', vi.fn(() => false))
  await user.click(await screen.findByRole('button', { name: 'excluir' }))
  expect(f.callsTo('DELETE', '/nichos/1')).toHaveLength(0)

  vi.stubGlobal('confirm', vi.fn(() => true))
  await user.click(screen.getByRole('button', { name: 'excluir' }))
  await waitFor(() => expect(f.callsTo('DELETE', '/nichos/1')).toHaveLength(1))
  await waitFor(() => expect(screen.queryByText('editar — Carros')).not.toBeInTheDocument())
})
