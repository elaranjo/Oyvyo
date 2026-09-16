## ADDED Requirements

### Requirement: Entendimento visual como primeira evidência
O sistema SHALL usar uma observação visual limpa do viewport como primeira evidência para entender conteúdo visível, regiões, affordances, hierarquia visual e intenção aparente dos controles antes de depender de marcadores Set-of-Marks.

#### Scenario: Controle visível com texto claro
- **WHEN** a tela exibe um controle como "Start a post", "Write article" ou texto equivalente visivelmente associado a uma ação
- **THEN** o snapshot representa esse controle como evidência visual relevante mesmo que o DOM use divs genéricas, classes opacas ou atributos instáveis

#### Scenario: Conteúdo visual diverge do DOM
- **WHEN** a imagem do viewport contém texto ou affordance que não aparece de forma confiável no texto DOM extraído
- **THEN** o snapshot preserva a evidência visual com confiança, região aproximada e indicação de que a origem é visual

#### Scenario: Página sem modelo de visão disponível
- **WHEN** o provider ativo não suporta análise de imagem
- **THEN** o sistema usa DOM, acessibilidade e marcadores como fallback explícito, sem alegar confiança visual

### Requirement: Fusão de evidências visuais e semânticas
O sistema SHALL combinar evidência visual, DOM renderizado, árvore de acessibilidade, estado de componentes e sinais de layout em um snapshot unificado com origem e confiança por sinal.

#### Scenario: Evidências concordantes
- **WHEN** a imagem, o DOM e a acessibilidade indicam o mesmo controle e finalidade
- **THEN** o snapshot aumenta a confiança do controle e preserva as fontes que sustentam a conclusão

#### Scenario: Evidências conflitantes
- **WHEN** a imagem indica um texto ou finalidade diferente do DOM ou da acessibilidade
- **THEN** o snapshot mantém o conflito explícito e não promove a inferência conflitante a fato determinístico

#### Scenario: Controle semanticamente fraco
- **WHEN** um controle é implementado com divs, ids embaralhados ou classes sem significado estável
- **THEN** a compreensão usa texto visível, posição, agrupamento, tamanho, affordance e estado visual como evidências primárias

