# Finalidade pública da navegação host — 2.6 parcial

AgentPrivateInputs.publicDestinationAllowed classifica o URI original contra valores protegidos e padrões de credenciais pelo sanitizador de URL existente. Também examina marcador redacted/private-input no original e até oito camadas percent-encoded, incluindo escapes válidos adjacentes a sintaxe malformada. Opacidade além do teto é recusa conservadora. A visão decodificada serve somente à classificação; o destino nunca é reescrito.

O runtime usa a mesma guarda em navigate e nativeTool/tab_create antes de solicitar consentimento ou executar. Proposta recusada é descartada no sidecar e recebe feedback estático sem valor bruto. resolveCommand repete a guarda imediatamente antes do despacho: um valor aprendido enquanto se aguarda aprovação não recebe autorização de navegação. Referências privadas continuam restritas ao propósito de campo autorizado existente. URI público é preservado byte por byte.

Uma navegação HTTP(S) pública solicitada pelo usuário a partir da página interna vazia `oyvyo://newtab/` não exige um segundo consentimento para o primeiro salto, inclusive uma busca solicitada. A intenção é limitada a objetivos explícitos de busca/abertura/navegação; a validação de esquema, host, credenciais, marcadores privados e dados sensíveis permanece anterior à dispensa do prompt. Sem intenção de navegação, uma origem inicial diferente continua exigindo consentimento.

Quando o objetivo também pede para abrir um resultado/fonte, a ativação de um link público observado na página de resultados fica coberta pela autorização da tarefa; não há confirmação adicional apenas porque a origem muda. Formulários e destinos que envolvam dados protegidos permanecem sujeitos à política de finalidade/destino. Termos de risco presentes em uma consulta de pesquisa ou no raciocínio do modelo, sem evidência correspondente no alvo/efeito, não convertem leitura em operação sensível; negações explícitas continuam prevalecendo.

A capacidade de retenção local sem superfície agora bloqueia também sanitizeObserved após falha, em vez de somente observações/campos/marcas. O caminho com superfície conserva o bloqueio anterior. Isso não transforma sanitização de logs em nova fonte de dados observados.

## Evidência

Treze testes novos: onze testes da guarda/local capacity falhavam e uma integração do task loop executava duas propostas privadas antes (12falhas/415passagens no conjunto427). Agora os13 passam; o teste da integração verifica zero execução, zero pedido de consentimento e descarte vinculado ao task ID realmente iniciado. Dois ensaios intermediários corrigiram somente expectativas da fixture (ID gerado e requestApproval sem spy), preservados e excluídos dos positivos finais.

verify_host_navigation_privacy.cjs adquire campos type=text/apiToken em Chromium real e invoca a guarda final do host com escopo/aprovação de fixture. Quando admitido, o comando exato chega a ActionAgent e Page.navigate reais e o servidor HTTP loopback conta a chegada. O compilado anterior isolado admitiu três casos indevidos: valor literal, valor percent-encoded em três camadas e marcador redacted codificado. A classe anterior é carregada por snapshot com imports relativos ao caminho original; o restante da aplicação é atual. Não é replay do produto anterior completo. Sem a política Rust neste ensaio, a ausência da guarda host é reproduzida isoladamente; não afirma que toda pilha antiga admitia o marcador já recusado no Rust.

Três processos atuais*quatro casos recusam os três destinos privados/placeholder sem chegar ao servidor e admitem um público por processo. Nenhum URI da ação muda. Fixture inicial sem getMode e tentativa com encodeURIComponent que preservava caracteres não reservados foram preservadas com produtor correspondente, sem contar como prova final das camadas de encoding. Planner/modelo não participa deste ensaio, não há provider nem dados privados reais. O task loop é exercitado separadamente no Vitest; o ensaio nativo é de componente host/ActionAgent/CDP, não E2E de chat.

A regressão main/chat/Chromium/SDK/Rust usa respostas e consentimento controlados, flags de renderer oculto disable-backgrounding-occluded-windows,disable-renderer-backgrounding,disable-background-timer-throttling. Sem prova de qualidade de modelo/UI padrão. Logs/hashes/checks finais estão em validation.json.

## Limites

Não intercepta toda rede/handler nem detecta todo segredo/transformação. Não concede transferência por navegação mediante consentimento genérico. Demais canais de finalidade/destino/arquivo/share continuam sob revisão de2.6. Sem promoção de tarefa/origem:30/55,25abertas;18implementadas/32parciais/13sem prova;124cenários/63origens;not-attested. Rust/binário permanecem no candidato anterior,545testes/8ignorados herdados sob hashes inalterados. SomenteQwen0.5B; sem comparação alternativa. Atualizar inventário não renova provas históricas.
