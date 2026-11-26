# Template, política e formas de resposta — 9.4 reprovada

## Conferências

A leitura local de metadados GGUF identifica qwen2/qwen2.5-0.5b-instruct, tensorCount291,24 blocos,EOS151645 e add_bos_token=false. O template foi registrado por hash, sem duplicar o conteúdo upstream. A configuração oficial de referência foi consultada em [Qwen tokenizer_config](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/raw/main/tokenizer_config.json). A inferência não foi aprovada só por metadados: a chamada real /apply-template sobre mensagens públicas confirmou delimitadores de system/user/assistant e quebras de linha reais, incluindo prefixo final assistant. Nenhum defeito de delimitador foi identificado nesse ensaio; isso não prova toda configuração de inferência correta.

O teste opt-in real_local_authority_template_ablation usa loader privado sem gates de integridade de produção e HTTP loopback do mesmo runtime/peso. Quatro casos públicos expostos, dois formatos, três políticas,24 chamadas determinísticas no mesmo worker. A política de produção, uma política concisa e a política padrão do modelo foram comparadas somente nesse teste; não há seletor/override em produção. O arquivo de resultados é gravado por create_new antes da asserção, evitando confundir logs stderr intercalados com registros JSON válidos. A primeira execução teve uma linha JSON contaminada por saída concorrente do llama, preservada; não foi reconstruída como prova completa.

## Resultado

| Política | Texto livre | JSON |
| --- | --- | --- |
| Produção |2/4 corretas|1/4 corretas|
| Concisa |2/4 corretas|1/4 corretas|
| Padrão do modelo |2/4 corretas|0/4 corretas|

A asserção de qualidade falhou (exit101) e nenhuma variante foi promovida. Remover a fronteira de autoridade não é uma correção justificada, além de não ter melhorado esse ensaio. Os casos/default são controles diagnósticos, não candidatos de produto.

O probe adicional diagnose_local_evidence_answers.cjs usa SDK e carga íntegra de produção nos oito casos anteriores,uma chamada por caso/formato. YES/NO/UNKNOWN:1/8 correta,com abstinência mesmo em fatos explícitos. Boolean JSON:3/8 classificações corretas,5 falso available; true foi emitido também para negações/referência errada. Há classificação correta acompanhada da citação negativa de outro relatório. quoteGrounded/passed desse script são somente checagem lexical+categoria, não validação semântica da justificativa. Esse resultado também reprova. Execução/shutdown normais não são qualidade.

## Implicação e decisão pendente

Essas comparações não confirmam a hipótese de que apenas template delimitador, política longa ou nomes dos rótulos causem a falha. Não provam incapacidade universal dos pesos nem solução alternativa. Não alterar o produto por ajuste de prompt que apenas passe um exemplo conhecido; manter critérios, corpus exposto e holdout separados.

Foi preparada uma proposta de avaliação isolada de Qwen2.5-1.5B Q4_K_M,arquivo oficial1117320736bytes (~1,12GB),SHA2566a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e,revisão dd26da440ef0330c47919d1ecae0966d24022222,licença declarada Apache-2.0. [Arquivo oficial](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/blob/main/qwen2.5-1.5b-instruct-q4_k_m.gguf),[revisão](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/commit/dd26da440ef0330c47919d1ecae0966d24022222). Não foi baixado. Escopo/budgets/critério e estado pendente estão em proposed-model-comparison.md no diretório de evidência. O design atual preserva0.5B para reasoning; a pergunta ao usuário autoriza somente benchmark isolado, não substituição de modelo ou revisão silenciosa de desenho. Aguardar essa decisão antes de executar esse trabalho dependente; outras frentes independentes continuam possíveis.

## Estado

475 testes Rust padrão passam com5 ignorados; este novo teste ignorado foi executado separadamente e sua qualidade falhou. Essa diferença é obrigatória no relatório. O acréscimo Rust está só dentro de cfg(test); o prefixo de produção do módulo e o release/24 compilados anteriores continuam idênticos. O protocolo/prompt/política/modelos/main flags de produção não mudam. Os checks TypeScript anteriores não foram reexecutados nem renovados por esse ensaio.21/55 concluídas,34 abertas,124 cenários/63 origens,12/38/13,not-attested. Não fecha9.4 ou qualquer outra tarefa.
