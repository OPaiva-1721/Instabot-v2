import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockFetch } from './helpers.js'
import Settings from '../src/pages/Settings.jsx'

const settings = (o = {}) => Object.fromEntries(
  Object.entries({ SHOPEE_APP_ID: 'abc', SHOPEE_SECRET: 'sec', DESCONTO_MINIMO: '20', PUBLIC_URL: 'https://x', ANTHROPIC_API_KEY: '', CLAUDE_MODEL: 'claude-sonnet-4-6', CLAUDE_TOM: 'formal', AUTO_PUBLISH: 'false', ...o })
    .map(([k, v]) => [k, { value: v }])
)
const rotas = (extra = {}, s = settings()) => mockFetch({ 'GET /settings': s, 'GET /settings/logo': { __status: 404, body: {} }, ...extra })

it('mostra carregando e depois a seção shopee com valores', async () => {
  rotas()
  render(<Settings />)
  expect(screen.getByText('carregando...')).toBeInTheDocument()
  expect(await screen.findByDisplayValue('abc')).toBeInTheDocument()
  expect(screen.getByText('configurado')).toBeInTheDocument()
})

it('status "não configurado" quando falta campo obrigatório', async () => {
  rotas({}, settings({ SHOPEE_SECRET: '' }))
  render(<Settings />)
  expect(await screen.findByText('não configurado')).toBeInTheDocument()
})

it('campos de senha ficam ocultos até clicar no olho', async () => {
  rotas()
  const user = userEvent.setup()
  render(<Settings />)
  const secret = await screen.findByDisplayValue('sec')
  expect(secret).toHaveAttribute('type', 'password')
  await user.click(screen.getAllByRole('button', { name: '●' })[0])
  expect(secret).toHaveAttribute('type', 'text')
})

it('navega entre seções e reflete status do agente e do pipeline', async () => {
  rotas()
  const user = userEvent.setup()
  render(<Settings />)
  await screen.findByDisplayValue('abc')

  await user.click(screen.getByRole('button', { name: 'agente ia' }))
  expect(screen.getByText('não configurado')).toBeInTheDocument()
  expect(screen.getByDisplayValue('formal')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'pipeline' }))
  expect(screen.getByText('manual (desativado)')).toBeInTheDocument()
  await user.selectOptions(screen.getByRole('combobox'), 'true')
  expect(screen.getByText('automático ativo')).toBeInTheDocument()
})

it('salvar envia todos os valores e mostra "✓ salvo"', async () => {
  const f = rotas({ 'POST /settings': { ok: true } })
  const user = userEvent.setup()
  render(<Settings />)
  const campo = await screen.findByDisplayValue('abc')
  await user.clear(campo); await user.type(campo, 'novo-id')
  await user.click(screen.getByRole('button', { name: 'salvar' }))
  expect(await screen.findByRole('button', { name: '✓ salvo' })).toBeInTheDocument()
  expect(JSON.parse(f.callsTo('POST', '/settings')[0].body)).toMatchObject({ SHOPEE_APP_ID: 'novo-id', SHOPEE_SECRET: 'sec' })
})

it('falha ao salvar mostra erro', async () => {
  rotas({ 'POST /settings': { ok: false } })
  const user = userEvent.setup()
  render(<Settings />)
  await screen.findByDisplayValue('abc')
  await user.click(screen.getByRole('button', { name: 'salvar' }))
  expect(await screen.findByText('Erro ao salvar')).toBeInTheDocument()
})

it('cancelar recarrega os valores do servidor, descartando edições', async () => {
  const f = rotas()
  const user = userEvent.setup()
  render(<Settings />)
  const campo = await screen.findByDisplayValue('abc')
  await user.type(campo, 'XYZ')
  await user.click(screen.getByRole('button', { name: 'cancelar' }))
  expect(await screen.findByDisplayValue('abc')).toBeInTheDocument()
  expect(f.callsTo('GET', '/settings')).toHaveLength(2)
})

describe('logo', () => {
  it('sem logo mostra aviso; com logo exibe a imagem', async () => {
    rotas()
    const user = userEvent.setup()
    const { unmount } = render(<Settings />)
    await screen.findByDisplayValue('abc')
    await user.click(screen.getByRole('button', { name: 'imagem' }))
    expect(screen.getByText('nenhuma logo configurada')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'salvar' })).not.toBeInTheDocument()
    unmount()

    mockFetch({ 'GET /settings': settings(), 'GET /settings/logo': {} })
    render(<Settings />)
    await screen.findByDisplayValue('abc')
    await user.click(screen.getByRole('button', { name: 'imagem' }))
    expect(await screen.findByAltText('logo')).toHaveAttribute('src', 'blob:fake')
  })

  it('enviar logo faz upload multipart e confirma', async () => {
    const f = rotas({ 'POST /settings/logo': { ok: true } })
    const user = userEvent.setup()
    const { container } = render(<Settings />)
    await screen.findByDisplayValue('abc')
    await user.click(screen.getByRole('button', { name: 'imagem' }))
    const enviar = screen.getByRole('button', { name: 'Enviar logo' })
    expect(enviar).toBeDisabled()
    await user.upload(container.querySelector('input[type=file]'), new File(['x'], 'logo.png', { type: 'image/png' }))
    await user.click(enviar)
    expect(await screen.findByText('Logo salva!')).toBeInTheDocument()
    const body = f.callsTo('POST', '/settings/logo')[0].body
    expect(body).toBeInstanceOf(FormData)
    expect(body.get('logo').name).toBe('logo.png')
  })

  it('erro do servidor no upload é exibido', async () => {
    rotas({ 'POST /settings/logo': { error: 'apenas PNG ou JPEG' } })
    const user = userEvent.setup()
    const { container } = render(<Settings />)
    await screen.findByDisplayValue('abc')
    await user.click(screen.getByRole('button', { name: 'imagem' }))
    await user.upload(container.querySelector('input[type=file]'), new File(['x'], 'a.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Enviar logo' }))
    expect(await screen.findByText('Erro: apenas PNG ou JPEG')).toBeInTheDocument()
  })
})
