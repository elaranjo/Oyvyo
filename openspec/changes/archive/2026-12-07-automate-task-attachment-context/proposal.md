## Why

Hoje, para fazer uma pergunta sobre um arquivo, o usuário pode ter de verificar o modelo, escolher a representação do PDF e trocar a configuração do chat. O agente também recusa novos anexos enquanto trabalha e pode perder a fonte ao pausar ou fechar o Oyvyo.

## What Changes

- Permitir anexar TXT, PDF, PNG ou JPEG e enviar o pedido imediatamente. O navegador determina o que precisa ler e verifica a capacidade em segundo plano.
- Usar extração local e modelos elegíveis do provedor atual conforme a tarefa, sem alterar os modelos globais de Controller e Action. Quando faltar uma capacidade, identificar o arquivo e orientar a buscar um modelo compatível. Distinguir esse caso de senha, corrupção, falta de conexão ou credencial.
- Aceitar arquivos durante uma tarefa em andamento e incorporá-los na próxima decisão segura. Manter origem e cobertura disponíveis para perguntas seguintes, esclarecimentos e retomadas.
- **BREAKING** em relação à política anterior de retenção exclusivamente volátil. Em perfil normal, arquivos enviados para a tarefa ficam disponíveis para retomada após reiniciar, até sua retirada ou exclusão da tarefa. Mostrar essa duração ao usuário. Em modo privado, manter acesso somente em memória.
- Preservar os limites de compartilhamento com o provedor, exposição a sites e execução de ações. Resolver compatibilidade automaticamente não concede essas permissões.

## Capabilities

### New Capabilities

### Modified Capabilities

- `agent-attachment-context` — experiência de anexar e continuar trabalhando, incorporação a uma tarefa em execução e duração do acesso por perfil.
- `model-backends` — seleção e prova automáticas da representação e do modelo leitor dentro do provedor atual, com tratamento observável de falhas.

## Impact

Afeta compositor, IPC, armazenamento por perfil, ciclo de execução e retomada do agente, leitor de PDF e contrato de capacidade/autorização do sidecar Rust. Tarefas antigas com apenas um indicador de reanexo continuam recuperáveis mediante nova seleção. A entrega inclui testes com arquivos sintéticos e aceite no Oyvyo em execução.
