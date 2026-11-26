# Concessão de uso dos modelos por chamada — 4.7 parcial

EmbeddedModels substitui o booleano de tarefa ativa por um conjunto limitado de32 concessões opacas locais. `pinActiveTask` devolve um Symbol novo; `unpinActiveTask` consome apenas esse Symbol na mesma instância. Liberação duplicada, de outra instância ou pertencente a uma chamada anterior encerrada não afeta os donos restantes nem reinicia timer. Não há strings de tarefa/perfil, consulta ou conteúdo no token.

Apenas a liberação do último dono permite cancelar visão ociosa/enfileirar unload com painel fechado e iniciar cooldown. Fechar o painel ou pedir unload sem force conserva o modelo enquanto existir qualquer dono. Unload forçado pode interromper inferências, mas não apaga concessões de tarefas ainda em andamento; seu finally deve liberá-las. Pin durante a liberação é recusado. O limite32 é defensivo, não uma baseline de memória/latência nem o limite da fila Rust.

As três rotas reais de chat conservam sua concessão até finally: conversa local, fallback local e execução browser/retomada. A liberação usa exatamente o token adquirido, inclusive após cancelamento/erro. Falha ao adquirir pin na conversa é tratada como falha dessa rota, sem inventar uso local bem-sucedido. Conversa local e fallback passam o sinal do controle ativo ao ModelClient; cancelamento/teardown não precisa esperar toda a geração se o modelo coopera. O caminho de modelo que ignora abort conserva as guardas de posse anteriores.

Isso controla a residência/uso compartilhado. O token não concede autorização de ação, acesso a perfil, egress, consentimento, replay ou execução Rust. A proteção dos dados e o isolamento da tarefa permanecem nas fronteiras próprias.

## Prova e limites

Regressões exercitam dois donos, liberação duplicada/estrangeira, preparação visual ainda pendente, novo dono depois de uma chamada encerrada, teto32, unload forçado sem apagar donos e cancelamento pela entrada real de chat nas rotas local/fallback antes de teardown de escopo. O driver de inferência desses testes de chat é uma fixture cooperativa; não é UI renderizada nem resposta real semanticamente correta.

O probe de cancelamento Qwen/ShowUI/SDK/llama reais agora mantém dois donos enquanto Qwen está processando. Liberar um duas vezes e pedir unload normal não envia model_unload; a inferência continua cancelável, a fila posterior pode completar e o unload forçado ainda encerra os workers. Critérios/resultados recebem diretório e hashes próprios. O probe de preparação também usa os tokens explícitos. As barreiras de metadados/ACK continuam instrumentação declarada; não são carga nativa preemptível nem inferência simulada como qualidade.

Permanecem abertos o estado agregado de painéis por janela/perfil, quotas e filas visuais/nativas, cancelamento de carga/hashing, invalidação/limpeza de todos os donos no lifecycle completo, morte forçada e processos descendentes, buffers e medições de memória/sessão prolongada. Qualidade semântica permanece reprovada; as avaliações reais, journal/UI/retomada e distribuição dos três alvos mantêm seus critérios. Nenhuma tarefa integral promovida:18/55,37 abertas;124 cenários/63 origens e10/40/13; aceite not-attested. Planejamento pendente, fontes históricas e flags do main preservados.
