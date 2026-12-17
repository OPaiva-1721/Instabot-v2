// Roda antes de cada arquivo de teste: banco em memória e chaves falsas.
process.env.DB_PATH = ':memory:'
process.env.ANTHROPIC_API_KEY = 'test-key'
delete process.env.API_KEY
delete process.env.PUBLIC_URL
