# Limite de leitura durante espera

A leitura usada para detectar mudança na página dependia da conexão com o navegador antes de chegar ao prazo do contexto isolado. Se essa conexão nunca resolvesse, a espera poderia ultrapassar o próprio limite. Agora cada leitura concorre com temporizador local de até um segundo; uma leitura atrasada perde sua validade antes de poder atualizar o contexto privado. Cancelamento e orientação são verificados novamente após a espera de leitura.

Testes com relógio controlado cobriram leitura que nunca resolve, invalidação do escopo atrasado, cancelamento durante essa leitura, ausência de progresso por espera e orientação do usuário. A suíte de runtime, revisão e percepção passou 512 testes. Com o modelo Ollama autorizado, três processos (`external-loading-timeout1` a `3`) concluíram o cenário sintético de 25 segundos sem clicar e com recibo no ChatPanel; a revisão de conclusão estava habilitada somente na cópia de teste.

O temporizador deixa de aguardar a leitura, mas não garante cancelamento físico de uma chamada CDP já enviada; a resposta tardia é invalidada. O ensaio de conexão travada é teste de componente simulado, não falha de CDP real. Intervenção nativa, outros perfis, páginas reais, limites de desempenho e a matriz integral permanecem pendentes. O gate de produto continua fechado e a 12.3 aberta.
