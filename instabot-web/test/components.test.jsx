import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockFetch, produto } from './helpers.js'
import AgentChat from '../src/components/AgentChat.jsx'
import ApproveModal from '../src/components/ApproveModal.jsx'
import PostPreview from '../src/components/PostPreview.jsx'
import QueueSidebar from '../src/components/QueueSidebar.jsx'

describe('AgentChat', () => {
  const hist = [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'olá!' }]

  it('mostra estado vazio e esconde atalhos sem histórico', () => {
    render(<AgentChat historico={[]} thinking={false} onEnviar={vi.fn()} />)
    expect(screen.getByText(/gere o post pra começar/)).toBeInTheDocument()
    expect(screen.queryByText('Mais curto')).not.toBeInTheDocument()
  })

  it('renderiza mensagens, com tag AI só nas do assistente, e indicador de thinking', () => {
    const { container, rerender } = render(<AgentChat historico={hist} thinking={false} onEnviar={vi.fn()} />)
    expect(screen.getByText('oi')).toBeInTheDocument()
    expect(screen.getAllByText('AI')).toHaveLength(1)
    expect(container.querySelector('.thinking')).toBeNull()
    rerender(<AgentChat historico={hist} thinking onEnviar={vi.fn()} />)
    expect(container.querySelector('.thinking')).not.toBeNull()
    expect(screen.getByPlaceholderText(/peça alterações/)).toBeDisabled()
  })

  it('envia ao clicar em → e limpa o input; Enter também envia', async () => {
    const onEnviar = vi.fn()
    const user = userEvent.setup()
    render(<AgentChat historico={hist} thinking={false} onEnviar={onEnviar} />)
    const input = screen.getByPlaceholderText(/peça alterações/)
    const send = screen.getByRole('button', { name: 'Enviar' })
    expect(send).toBeDisabled()

    await user.type(input, 'mais emoji')
    await user.click(send)
    expect(onEnviar).toHaveBeenCalledWith('mais emoji')
    expect(input).toHaveValue('')

    await user.type(input, 'outro{Enter}')
    expect(onEnviar).toHaveBeenLastCalledWith('outro')
  })

  it('não envia texto em branco e atalhos rápidos enviam o texto do botão', async () => {
    const onEnviar = vi.fn()
    const user = userEvent.setup()
    render(<AgentChat historico={hist} thinking={false} onEnviar={onEnviar} />)
    await user.type(screen.getByPlaceholderText(/peça alterações/), '   {Enter}')
    expect(onEnviar).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Mais curto' }))
    expect(onEnviar).toHaveBeenCalledWith('Mais curto')
  })
})

describe('ApproveModal', () => {
  const canais = [
    { id: 1, tipo: 'instagram', nome: 'IG Loja' },
    { id: 2, tipo: 'whatsapp', nome: 'Grupo Promo' }
  ]

  it('sem nicho busca canais ativos; com nicho busca os canais do nicho', async () => {
    const f = mockFetch({ 'GET /canais?ativo=1': canais, 'GET /nichos/7/canais': [canais[0]] })
    const { unmount } = render(<ApproveModal produto={produto()} onConfirm={vi.fn()} onCancel={vi.fn()} />)
    await screen.findByText('IG Loja')
    expect(f.callsTo('GET', '/canais?ativo=1')).toHaveLength(1)
    unmount()

    render(<ApproveModal produto={produto({ nicho_id: 7 })} onConfirm={vi.fn()} onCancel={vi.fn()} />)
    await screen.findByText('IG Loja')
    expect(screen.queryByText('Grupo Promo')).not.toBeInTheDocument()
    expect(f.callsTo('GET', '/nichos/7/canais')).toHaveLength(1)
  })

  it('começa com todos os canais marcados e confirma só os selecionados', async () => {
    mockFetch({ 'GET /canais?ativo=1': canais })
    const onConfirm = vi.fn().mockResolvedValue()
    const user = userEvent.setup()
    render(<ApproveModal produto={produto()} onConfirm={onConfirm} onCancel={vi.fn()} />)
    await screen.findByText('IG Loja')
    const [ig, wa] = screen.getAllByRole('checkbox')
    expect(ig).toBeChecked(); expect(wa).toBeChecked()

    await user.click(wa)
    await user.click(screen.getByRole('button', { name: /publicar/ }))
    expect(onConfirm).toHaveBeenCalledWith([1])
  })

  it('desabilita publicar sem seleção e enquanto carrega', async () => {
    mockFetch({ 'GET /canais?ativo=1': [canais[0]] })
    const user = userEvent.setup()
    render(<ApproveModal produto={produto()} onConfirm={vi.fn()} onCancel={vi.fn()} />)
    const btn = screen.getByRole('button', { name: /publicar/ })
    expect(btn).toBeDisabled()
    await screen.findByText('IG Loja')
    expect(btn).toBeEnabled()
    await user.click(screen.getByRole('checkbox'))
    expect(btn).toBeDisabled()
  })

  it('mostra dica quando não há canais (mencionando o nicho) e erro da API', async () => {
    mockFetch({ 'GET /nichos/3/canais': [] })
    const { unmount } = render(<ApproveModal produto={produto({ nicho_id: 3 })} onConfirm={vi.fn()} onCancel={vi.fn()} />)
    expect(await screen.findByText(/nenhum canal configurado para este nicho/)).toBeInTheDocument()
    unmount()

    mockFetch({ 'GET /canais?ativo=1': { error: 'falhou geral' } })
    render(<ApproveModal produto={produto()} onConfirm={vi.fn()} onCancel={vi.fn()} />)
    expect(await screen.findByText('falhou geral')).toBeInTheDocument()
  })

  it('cancelar, ✕ e clique no fundo cancelam; clique dentro não', async () => {
    mockFetch({ 'GET /canais?ativo=1': [] })
    const onCancel = vi.fn()
    const user = userEvent.setup()
    const { container } = render(<ApproveModal produto={produto()} onConfirm={vi.fn()} onCancel={onCancel} />)
    await screen.findByText(/nenhum canal/)
    await user.click(container.querySelector('.modal'))
    expect(onCancel).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'cancelar' }))
    await user.click(screen.getByRole('button', { name: '✕' }))
    await user.click(container.querySelector('.modal-backdrop'))
    expect(onCancel).toHaveBeenCalledTimes(3)
  })

  it('mostra "publicando..." enquanto o onConfirm não resolve', async () => {
    mockFetch({ 'GET /canais?ativo=1': [canais[0]] })
    let fim
    const onConfirm = vi.fn(() => new Promise(r => { fim = r }))
    const user = userEvent.setup()
    render(<ApproveModal produto={produto()} onConfirm={onConfirm} onCancel={vi.fn()} />)
    await screen.findByText('IG Loja')
    await user.click(screen.getByRole('button', { name: /publicar/ }))
    expect(await screen.findByRole('button', { name: 'publicando...' })).toBeDisabled()
    fim()
    await waitFor(() => expect(screen.getByRole('button', { name: /publicar/ })).toBeEnabled())
  })
})

describe('PostPreview', () => {
  it('sem produto mostra placeholder', () => {
    render(<PostPreview produto={null} />)
    expect(screen.getByText('selecione um produto na fila')).toBeInTheDocument()
  })

  it('exibe preços, desconto, copy e hashtags no Feed', () => {
    render(<PostPreview produto={produto({ copy: 'Super oferta', hashtags: '#a #b' })} />)
    expect(screen.getByText('R$ 100.00')).toBeInTheDocument()
    expect(screen.getByText('R$ 50.00')).toBeInTheDocument()
    expect(screen.getByText('-50%')).toBeInTheDocument()
    expect(screen.getByText('Super oferta')).toBeInTheDocument()
    expect(screen.getByText('#a #b')).toBeInTheDocument()
    expect(screen.getByText('347 curtidas')).toBeInTheDocument()
  })

  it('escolhe a imagem: processada > url original > placeholder', () => {
    const { rerender } = render(<PostPreview produto={produto({ imagem_path: '/x.jpg' })} />)
    expect(screen.getByRole('img')).toHaveAttribute('src', '/images/1.jpg')
    rerender(<PostPreview produto={produto()} />)
    expect(screen.getByRole('img')).toHaveAttribute('src', 'http://img/1.jpg')
    rerender(<PostPreview produto={produto({ imagem_url: null })} />)
    expect(screen.getByText('imagem do produto')).toBeInTheDocument()
  })

  it('abas Story/Reels viram vertical, mostram "agora" só no Story e escondem o corpo do Feed', async () => {
    const user = userEvent.setup()
    const { container } = render(<PostPreview produto={produto({ copy: 'legenda' })} />)
    await user.click(screen.getByRole('button', { name: 'Story' }))
    expect(container.querySelector('.post-card--vertical')).not.toBeNull()
    expect(screen.getByText('agora')).toBeInTheDocument()
    expect(screen.queryByText('347 curtidas')).not.toBeInTheDocument()
    expect(screen.getByText('legenda')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reels' }))
    expect(screen.queryByText('agora')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Feed' }))
    expect(screen.getByText('347 curtidas')).toBeInTheDocument()
  })
})

describe('QueueSidebar', () => {
  const lista = [
    produto({ id: 1, nome: 'Fone Bluetooth', status: 'aguardando' }),
    produto({ id: 2, nome: 'Cera Automotiva', status: 'aprovado' }),
    produto({ id: 3, nome: 'Fone Gamer', status: 'gerado' })
  ]
  const setup = (props = {}) => render(
    <QueueSidebar produtos={lista} selectedId={null} onSelect={vi.fn()} onProcessarFila={vi.fn()} processando={false} {...props} />
  )

  it('conta aprovados e aguardando e mostra badge de status', () => {
    setup()
    const stat = (label) => screen.getByText(label).previousSibling.textContent
    expect(stat('aprovados')).toBe('1')
    expect(stat('na fila')).toBe('1')
    expect(screen.getByText('gerado')).toBeInTheDocument()
  })

  it('filtra por nome sem diferenciar maiúsculas e mostra "nenhum resultado"', async () => {
    const user = userEvent.setup()
    setup()
    const busca = screen.getByPlaceholderText('buscar produto...')
    await user.type(busca, 'FONE')
    expect(screen.getAllByText(/Fone/)).toHaveLength(2)
    expect(screen.queryByText('Cera Automotiva')).not.toBeInTheDocument()
    await user.clear(busca); await user.type(busca, 'zzz')
    expect(screen.getByText('nenhum resultado')).toBeInTheDocument()
  })

  it('lista vazia mostra mensagem própria', () => {
    setup({ produtos: [] })
    expect(screen.getByText('nenhum produto na fila')).toBeInTheDocument()
  })

  it('clicar em um item chama onSelect com o produto; selecionado ganha classe', async () => {
    const onSelect = vi.fn()
    const user = userEvent.setup()
    const { container } = setup({ onSelect, selectedId: 2 })
    expect(container.querySelector('.item.selected')).toHaveTextContent('Cera Automotiva')
    await user.click(screen.getByText('Fone Gamer'))
    expect(onSelect).toHaveBeenCalledWith(lista[2])
  })

  it('botão processar fila só aparece com itens aguardando, mostra o total e respeita processando', async () => {
    const onProcessarFila = vi.fn()
    const user = userEvent.setup()
    const { rerender } = setup({ onProcessarFila })
    await user.click(screen.getByRole('button', { name: /processar fila \(1\)/ }))
    expect(onProcessarFila).toHaveBeenCalled()

    rerender(<QueueSidebar produtos={lista} onSelect={vi.fn()} onProcessarFila={onProcessarFila} processando />)
    expect(screen.getByRole('button', { name: 'processando...' })).toBeDisabled()

    rerender(<QueueSidebar produtos={[lista[1]]} onSelect={vi.fn()} onProcessarFila={onProcessarFila} processando={false} />)
    expect(screen.queryByRole('button', { name: /processar fila/ })).not.toBeInTheDocument()
  })
})
