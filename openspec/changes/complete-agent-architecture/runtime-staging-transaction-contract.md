# Publicação dos runtimes com backup e lease — 10.1 parcial

ONNX e llama usam o mesmo publisher de build. Ele reserva um lease exclusivo
por destino, prepara em diretório novo no mesmo parent e só move o destino
anterior depois de o callback concluir validação/manifesto. Se a ativação falha,
restaura o anterior; se a restauração falha, retém preparado/anterior e lease
com erro explícito. Uma tentativa posterior encontra busy/recovery, sem apagar
a evidência. Lease substituído não autoriza ativação nem é removido pelo dono
antigo. A identificação combina inode/device e token, com leitura limitada.

O writer é cooperativo: aquisição usa create-exclusive, não espera outro
publicador e não declara lease morto por PID/tempo. O lease contém PID e os
caminhos necessários à inspeção. Retirada de lease abandonado exige conferir
estado/manifestos e posse; não existe recuperação automática por suposição.

Os validadores dos stagers continuam responsáveis por versão/hash/arquitetura
e licenças antes de resolver o callback. O publisher exige diretório e manifesto
regulares, mas não transforma um manifesto arbitrário em prova de integridade.
Preparação não interfere na leitura do destino anterior. A ativação usa duas
renomeações: não é troca contínua sem janela, transação durável diante de queda
de energia ou atualização de workers vivos. Há um intervalo possível sem o
nome do destino; interrupção abrupta conserva o conjunto de recuperação e o
lease. Essas propriedades restantes de ativação/recuperação continuam pendentes.

O teste de CLI executa ONNX real fixado em saída isolada, usando o módulo antes
e depois da mudança em sua localização original. Somente a primeira renomeação
de ativação recebe erro EACCES controlado. Antes, o destino anterior era removido
e ficava ausente; depois, todos os seus bytes são restaurados e staging/lease
são limpos. O erro é um fixture de filesystem, não um ensaio de ACL Windows.
O script anterior e seu diretório temporário residual ficam registrados.

Doze testes cobrem publicação inicial, espera assíncrona com anterior legível,
falha de preparação, manifesto ausente, falha de ativação com/sem anterior,
falha de rollback, falha de limpeza após publicação, lease substituído,
file/symlink inválidos e concorrência com outro processo Node real. Falha de
limpeza após commit não recebe sucesso: a versão nova pode estar ativa, com
anterior/lease retidos para inspeção. Não há promessa de rollback nessa fase.

Dois ciclos reais de staging Mac para os dois runtimes aprovaram quatro comandos,
com bytes publicados idênticos e nenhum diretório de transação/lease residual.
Os diretórios ativos do checkout mantiveram seus hashes; somente saída própria
foi alterada. Não há inferência, pacote instalado ou execução Windows/Linux nesse
ensaio. A nota de publicação não transacional do incremento native-runtime-preflight
é histórica e fica substituída por esta descrição do estado corrente.

A tarefa 10.1 continua aberta: além de recuperação abrupta/concorrência fora do
protocolo cooperativo, faltam dependências C++ Windows com origem/hash/licença,
closure e validação nativa. 32/55, 23 abertas; 18/32/13 e not-attested. Não houve
mudança de modelo, runtime fixado, credenciais, publicação ou commit. Provas em
`docs/evidence/complete-agent-architecture/runtime-staging-transaction/validation.json`.
