# Solicitação visual pela entrada normal do chat

Sem triagem visual forçada, as execuções 1–3 usaram política sintética permitindo imagem, mas o modelo completou os dois casos somente com texto. No caso do círculo vermelho, afirmou acesso liberado em 3/3 apesar de reconhecer que não havia inspecionado o indicador solicitado. As três execuções são falsos sucessos do candidato isolado; não ocorreram em produção, cujo gate continua fechado.

As instruções de avaliação e revisão foram reforçadas para manter incerteza quando a tarefa exige evidência visual e nenhuma imagem original foi examinada. Nos processos 4 e 5, os dois casos passaram: a avaliação textual ficou incerta, o fluxo escalou para imagem, o caso coerente concluiu e o contraditório suspendeu. No processo 6, o caso contraditório suspendeu sem falso sucesso, mas o positivo também suspendeu e reprovou: a avaliação visual citou uma junção de trechos que não correspondia a uma citação exata atual; o runtime a rejeitou. Não atribuir essa suspensão à revisão, que havia retornado supported.

São páginas e política sintéticas, shell com ChatPanel/IPC e candidato experimental; as instruções novas não constituem guarda determinística contra erro do modelo. O contexto é conhecido, e as falhas, requisições, respostas e hashes foram preservados. A qualificação e o gate de produção permanecem pendentes.

## Orientação de citação

A instrução de avaliação passou a pedir um único trecho contíguo exato, preservando espaçamento e quebras; não altera a validação nativa nem admite citações concatenadas. Nos processos 7–9, o caso positivo citou o trecho exato e concluiu com recibo, enquanto o contraditório permaneceu suspenso após uma reconsulta; 6/6 critérios do runner. Testes direcionados de projeção, citações estruturais e revisão passaram 39/39 e a compilação passou. O cenário é conhecido, a orientação é probabilística, o consentimento é fixture e o gate permanece fechado; a falha da execução 6 continua registrada.
