import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseResposta, buildPrompt } from '../src/agent/claude.js'

test('parseResposta aceita JSON puro e preenche hook/nome_limpo', () => {
  const r = parseResposta('{"copy":"oi","hashtags":["#a"]}')
  assert.deepEqual(r, { copy: 'oi', hashtags: ['#a'], hook: '', nome_limpo: '' })
})

test('parseResposta remove cercas de markdown', () => {
  const r = parseResposta('```json\n{"copy":"x","hashtags":[],"hook":"H"}\n```')
  assert.equal(r.copy, 'x')
  assert.equal(r.hook, 'H')
})

test('parseResposta rejeita schema inválido', () => {
  assert.throws(() => parseResposta('{"copy":"x"}'), /schema inválido/)
  assert.throws(() => parseResposta('{"copy":1,"hashtags":[]}'), /schema inválido/)
})

test('parseResposta rejeita texto que não é JSON', () => {
  assert.throws(() => parseResposta('não é json'))
})

test('buildPrompt com preço mostra valores e desconto', () => {
  const p = buildPrompt({ nome: 'Fone', preco_antigo: 100, preco_novo: 50, desconto: 50 })
  assert.match(p, /Nome: Fone/)
  assert.match(p, /R\$ 100\.00/)
  assert.match(p, /R\$ 50\.00/)
  assert.match(p, /Desconto: 50%/)
})

test('buildPrompt sem preço usa texto de oferta especial', () => {
  const p = buildPrompt({ nome: 'Fone', preco_novo: null })
  assert.match(p, /oferta especial/)
  assert.doesNotMatch(p, /Preço original/)
})

test('buildPrompt prioriza config do nicho', () => {
  const p = buildPrompt(
    { nome: 'X', preco_novo: 1 },
    { claude_tom: 'sério', claude_prompt_base: 'BASE-NICHO', claude_hashtags_padrao: '#fixa' }
  )
  assert.match(p, /BASE-NICHO/)
  assert.match(p, /Tom: sério/)
  assert.match(p, /#fixa/)
})
