import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { mockFetch } from './helpers.js'
import App from '../src/App.jsx'

const rotas = () => mockFetch({
  'GET /fila': [], 'GET /nichos': [], 'GET /canais': [], 'GET /whatsapp/grupos': { error: 'vazio' },
  'GET /envios': [], 'GET /settings': {}, 'GET /settings/logo': { __status: 404, body: {} }
})
const renderEm = (path) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)

it('rota / mostra a fila e marca o link Fila como ativo', async () => {
  rotas()
  renderEm('/')
  expect(await screen.findByText('nenhum produto na fila')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Fila' })).toHaveClass('active')
  expect(screen.getByRole('link', { name: 'Nichos' })).not.toHaveClass('active')
})

it.each([
  ['/nichos', /crie seu primeiro nicho/],
  ['/canais', /crie um canal usando os botões/],
  ['/whatsapp', /vazio/],
  ['/settings', /Shopee/]
])('rota %s renderiza a página correspondente', async (path, texto) => {
  rotas()
  renderEm(path)
  expect(await screen.findByText(texto)).toBeInTheDocument()
})

it('clicar nos links navega entre páginas', async () => {
  rotas()
  const user = userEvent.setup()
  renderEm('/')
  await screen.findByText('nenhum produto na fila')
  await user.click(screen.getByRole('link', { name: 'Canais' }))
  expect(await screen.findByText(/crie um canal usando os botões/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Canais' })).toHaveClass('active')
  expect(screen.getByRole('link', { name: 'Fila' })).not.toHaveClass('active')
})
