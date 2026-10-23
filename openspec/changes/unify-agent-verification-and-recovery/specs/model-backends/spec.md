## MODIFIED Requirements

### Requirement: Tipagem forte no pipeline de chat
`runAssistantInteraction` SHALL tipar o cliente de modelo como `ModelClient`, não como `any`, e SHALL preservar erros de transporte, parsing ou limite como estados explícitos do loop. Erros de provider SHALL ser encaminhados à política de recuperação antes de se tornarem falha terminal da tarefa, sem executar respostas parciais.

#### Scenario: Cliente tipado
- **WHEN** `runAssistantInteraction` é chamado
- **THEN** o cliente de modelo é passado como `ModelClient` tipado, sem duck-typing via `any`

#### Scenario: Erro de provider
- **WHEN** o provider falha antes de produzir uma resposta final
- **THEN** o runtime emite erro explícito de provider, não executa comandos parciais e avalia recuperação, escalonamento ou suspensão antes de declarar falha terminal

## ADDED Requirements

### Requirement: Seleção por capacidade efetiva de visão
O sistema SHALL identificar capacidades efetivas do modelo selecionado, incluindo entrada de imagem e raciocínio visual adequado à verificação, e encaminhar imagens apenas a modelos que as suportem. A disponibilidade de um backend SHALL NOT implicar capacidade visual de todos os seus modelos. Fallback textual SHALL explicitar ausência de verificação visual.

#### Scenario: Modelo externo textual
- **WHEN** o provider externo está configurado mas o modelo selecionado não aceita imagens
- **THEN** o sistema não afirma ter realizado análise visual e encaminha a limitação à política de recuperação

#### Scenario: Raciocínio visual local indisponível
- **WHEN** a verificação exige imagem e não existe um modelo local com capacidade efetiva de raciocínio visual
- **THEN** o sistema envia o frame original a um LLM externo multimodal configurado e permitido quando disponível ou registra a limitação sem fabricar avaliação

### Requirement: Contrato multimodal de verificação
O sistema SHALL transportar imagem real, expectativa, objetivo e contexto de observação por um contrato multimodal tipado a um modelo capaz de raciocinar sobre a imagem, com suporte explícito negociado entre os componentes. A resposta SHALL incluir efeito, impacto, evidências e incertezas vinculados à solicitação. O formato específico do provider SHALL permanecer no adaptador.

#### Scenario: Avaliação externa visual
- **WHEN** uma verificação é escalada para modelo externo com visão
- **THEN** ele recebe imagem por seu formato multimodal nativo e a mesma expectativa pendente, sem substituição silenciosa por texto

#### Scenario: Avaliação local multimodal
- **WHEN** o modelo local selecionado oferece entrada de imagem e raciocínio visual adequado
- **THEN** ele recebe a captura original e o contexto tipado da expectativa, e sua análise é vinculada à geração observada

#### Scenario: Componente sem contrato compatível
- **WHEN** um componente não suporta o contrato de verificação negociado
- **THEN** o sistema informa indisponibilidade da funcionalidade e não trata resultado legado como nova verificação autoritativa

#### Scenario: Resposta malformada
- **WHEN** a resposta multimodal não satisfaz o contrato
- **THEN** o sistema registra erro de parsing e segue recuperação limitada sem concluir a ação

### Requirement: Recursos e falhas de inferência limitados
Inferências SHALL ter prazo, cancelamento e limites de payload. O sistema SHALL distinguir falha transitória, autenticação inválida, capacidade ausente, parsing inválido e cancelamento. Imagens SHALL permanecer transitórias e respeitar a política de exposição ao provider configurado, sem persistência em logs ou memória de experiências.

#### Scenario: Inferência cancelada ou obsoleta
- **WHEN** cancelamento ou nova geração invalida uma chamada
- **THEN** sua resposta não altera a tarefa e os recursos transitórios são liberados

#### Scenario: Payload acima do limite
- **WHEN** a captura excede os limites aceitos
- **THEN** o sistema reduz a captura de forma explícita ou retorna limitação tipada sem envio ilimitado ou confirmação presumida

#### Scenario: Falha não transitória
- **WHEN** o provider rejeita autenticação ou capacidade
- **THEN** o sistema não repete a mesma chamada indefinidamente e informa a indisponibilidade à política de recuperação
