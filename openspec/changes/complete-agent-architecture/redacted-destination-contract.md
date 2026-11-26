# URL redigida e consentimento de destino — incremento de2.6

## Lacuna e regra

O host já removia valores privados conhecidos do href/form_action antes de enviar observações, mantendo um testemunho HMAC do destino original para conferir mudanças. A política anterior pedia consentimento por nomes sensíveis de query ou mudança de origem, mas um link da mesma origem com parâmetro genérico q contendo [redacted] podia herdar allow genérico. Redação não transforma uma transferência em operação pública.

A política Rust agora exige Sensitive/Ask para destino efetivo com marcador de redação literal ou percent-encoded, preservando deny explícito. A regra vale também para formulário/input quando esse for o destino efetivo. O nome do parâmetro, a origem compartilhada, o rótulo e o pensamento do modelo não dispensam consentimento. Motivos são constantes sem URL/valor bruto.

agent.redacted-destination.v1 anuncia essa semântica; o runtime recusa o comando antes de solicitar aprovação ou despachar se houver URL redigida mas o serviço não anunciar suporte. Não muda protocolo.v2 nem as17 operações. O helper do host identifica o destino efetivo para essa guarda, sem conceder autorização.

## Autoridade preservada

O modelo continua recebendo somente a URL sanitizada. Um clique aprovado usa o alvo atual, com testemunho original conferido antes/depois do consentimento e antes do despacho. A aprovação mostra finalidade link/form_submission e origem efetiva, vinculadas à ação/geração. Ela não resolve valores privados no modelo nem substitui parâmetros com a string [redacted]. Só o clique privilegiado no alvo autorizado pode seguir o href original.

Navegação direta cujo argumento é um placeholder continua negada, mesmo com objetivo explícito: a string redigida não é um handle de URL. Origem redacted.invalid, credenciais em URL, esquemas não web e destinos inválidos continuam recusados. Um link público com destino próprio não passa a usar o formulário que o contém. Clipboard e teclas sem Enter não são confundidos com envio para o form_action.

## Provas

Core: marcadores literais/encoded em query/caminho/fragmento exigem ask, deny prevalece, placeholder navigate é negado e destino público próprio permanece permitido. Helper: seleção do destino efetivo e separação de clipboard. Runtime: capacidade ausente impede aprovação e execução do link.

O smoke Chromium/CDP/Rust foi estendido com um href da mesma origem e parâmetro q contendo um valor sintético conhecido da tarefa anterior. Sob allow genérico, a negativa produz zero requisições e a aprovação exatamente uma; o receiver local confere o valor original e responde Link received. A navegação realmente ocorre e a observação da URL resultante continua sanitizada. O valor não aparece nos pedidos do planner/protocolo nem nos eventos/resultados inspecionados. O percurso completo é repetido para um valor que contém sintaxe de referência. Permanecem as provas de entrada, segunda tarefa, formulário por clique/Enter e destino incompatível.

Planner e avaliações são sintéticos; o host usa fonte TypeScript e perfil lógico de fixture, sem main completo ou app instalado. A prova confirma transporte/autorização no candidato, não qualidade de modelo/provider real.

## Restante

Esta regra depende da redação conhecida e dos destinos observáveis; não promete identificar todo dado arbitrário, transformação/encoding ou efeito de JavaScript. Handles privados de navegação direta, outras fronteiras de clipboard/arquivo/compartilhamento/exports e dados legados ainda exigem os critérios restantes. Não completa2.6, journal, aceitação real ou distribuição. Mantidos17/55 e origens10/40/13, com aceite not-attested.
