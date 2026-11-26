# Destino, finalidade e revalidação de foco

Incremento parcial de 2.6 e da revalidação de 3.4. Não constitui aceite dessas tarefas completas.

## Contrato implementado

- A capacidade privada `agent.destination-authorization.v1` é obrigatória antes de iniciar a tarefa. Rust mantém a decisão de autorização; TypeScript fornece metadados de apresentação e verifica compatibilidade antes do despacho.
- Navegação não HTTP(S), userinfo, referências redigidas e destinos inválidos são negados. Allowlist de navegação usa host/porta exatos, sem substring. Motivos não incluem o destino bruto.
- Uma regra genérica allow da origem não concede transferência a outra origem. Navegação, links, entrada e submissão de formulário com destino diferente exigem consentimento contextual; deny explícito prevalece. Um comando positivo completo de abrir uma única URL exata pode autorizar essa navegação ordinária; mera menção de URL não concede autorização.
- Valores com padrões reconhecidos de credencial e queries sensíveis exigem categoria sensível; detecção limitada não constitui prevenção universal de exfiltração.
- A UI mostra somente origem de destino e finalidade. Não mostra query, corpo ou credencial. Formulários respeitam formaction/formmethod do submitter efetivo e o primeiro submitter associado, inclusive fora da subárvore do form.
- Um witness HMAC privado vincula marca/ID e contexto de interação original, mesmo após redação. Alteração de destino é detectada sem depender de texto/valor/URL da página. O witness não vai ao modelo ou protocolo. Foco é conferido separadamente para teclado.
- O contexto é relido antes da autorização, durante a espera, depois da aprovação e antes do despacho. A observação privada também é comparada novamente depois do reconhecimento de aprovação pelo Rust. Incompatibilidade descarta a ação e provoca reobservação.
- Teclas têm um único base key e uma matriz limitada de modificadores. Rust e TypeScript reconhecem aliases de copiar/cortar/colar; esses comandos exigem consentimento sensível mesmo com allow genérico. O adaptador CDP preserva modificadores e códigos portáveis. Atalhos ambíguos ou de ferramentas nativas são recusados.
- Teclas usam o controle realmente focado, não targetId proposto pelo modelo. Clipboard requer um único alvo focado conhecido, origem de documento HTTP(S) compatível com a tarefa e foco ainda válido no despacho. Receptor ausente/ambíguo, frame não verificável ou outra origem não é despachado nesta implementação. A apresentação de colar não inventa receptor a partir da URL principal.

## Evidência e limites

Testes de contrato Rust e TypeScript cobrem destino, override de formulário, regras, segredos reconhecidos, consentimento negado, alteração após aprovação, foco desconhecido/ambíguo/movido e canonicalização de teclas. O teste do adaptador usa CDP simulado: não lê nem altera o clipboard do usuário. O smoke nativo cobre mutações reais de formaction/formmethod sem mudança do snapshot textual e submitter externo ao form, além das regressões de privacidade e autoridade. Planner/avaliador de fixture não comprovam qualidade de provider real.

O witness e a releitura reduzem decisões obsoletas; não são uma transação atômica com o evento de entrada e não tornam DOM/main world confiáveis. Referências CDP/isolated world, actionability completa, mudanças no intervalo final de despacho e frames entre origens continuam no escopo pendente de 3.1/3.4. Copiar seleção geral do documento e clipboard em outra origem precisam de contratos de fonte/destino verificáveis; não se usa um fallback inseguro para fingir suporte.

2.6 permanece aberta para handles seguros de dados privados fornecidos pelo usuário, arquivo/compartilhamento/ferramentas nativas, minimização e retenção uniformes de erros/logs/memória/artefatos e guardas adicionais de fluxo de dados. JavaScript da página pode enviar dados independentemente de form action; este incremento não intercepta toda a rede nem promete imunidade universal a exfiltração. Evidência de sistema operacional, três plataformas e provider real permanece pendente nas tarefas de aceitação/distribuição.
