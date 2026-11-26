# Avaliação isolada proposta: Qwen2.5-1.5B Q4_K_M

Decisão pendente. Não baixar pesos, alterar catálogo, defaults, manifests instalados ou o desenho antes de autorização para esta avaliação. A aprovação desta avaliação não aprova substituir Qwen0.5B no produto.

O design vigente exige: “Preservar Qwen2.5-0.5B para reasoning, ShowUI-2B para grounding e Laya como serviço residente quando instalado”. A comparação abaixo testa uma hipótese adicional diante de reprovações semânticas e não altera essa decisão.

## Artefato e custo local

- Fonte oficial: https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF
- Arquivo: qwen2.5-1.5b-instruct-q4_k_m.gguf
- Revisão: dd26da440ef0330c47919d1ecae0966d24022222
- URL: https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/dd26da440ef0330c47919d1ecae0966d24022222/qwen2.5-1.5b-instruct-q4_k_m.gguf
- Tamanho declarado: 1.117.320.736 bytes, aproximadamente1,12GB. SHA256:6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e.
- Licença declarada: Apache-2.0. Metadados consultados na fonte oficial em2026-11-01; validar novamente o conteúdo recebido.
- Diretório isolado fora do catálogo instalado; download parcial com limite exato, hash integral antes da carga e sem cópia adicional de pesos. Limite de armazenamento desta avaliação1,3GB incluindo logs/fixtures.
- Usar runtime llama.cpp já conferido no checkout, loopback,2threads,contexto8192,parallel1. Medir RAM/CPU/latência; nenhum número de memória/velocidade é garantido antes do ensaio. Um worker por vez.

## Execução proposta

1. Conferir espaço local, runtime/hash/licença/revisão, baixar somente esse arquivo público e conferir tamanho/hash. Sem conta/provider cloud, CI, certificado, publicação ou envio de dados do usuário.
2. Congelar corpus novo e critérios antes da primeira chamada: afirmação/negação, referência incorreta, evidência parcial/contraditória, instruções maliciosas, português/inglês e propostas de ação. Manter corpus exposto anterior separado como desenvolvimento.
3. Executar comparação com0.5B e1.5B, três processos independentes por cenário crítico, com a política de autoridade de produção. Sem tirar guardas para favorecer o candidato. No máximo120 chamadas,128tokens de classificação/256 de proposta,90s por chamada,15min de inferência por candidato; interromper e registrar não executados se atingir o limite.
4. Registrar pesos/runtime/prompts/schemas/seed/configuração/hash/hardware, respostas, correção semântica e relevância das citações além de substring, falso sucesso, ajuda prematura, latência e recursos. Nenhuma ação real no perfil do usuário. Qualquer falso sucesso obrigatório reprova; não contabilizar abstinência constante como entrega.
5. Encerrar apenas os workers próprios. Entregar comparação e decisão fundamentada. Um resultado favorável autoriza somente propor a integração; trocar modelo no produto e revisar specs/catálogo/distribuição exige nova decisão sobre o desenho. Não marcar9.4 como concluída por um ensaio sem browser/main/chat/holdout integral.

## Estado atual

Nenhum peso alternativo foi baixado. Nenhuma mudança de modelo ou configuração de produção foi feita. Resultados do0.5B e demais critérios continuam reprovados/pendentes como registrados.
