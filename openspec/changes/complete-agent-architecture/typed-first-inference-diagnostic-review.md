# Diagnóstico da primeira inferência tipada

O prompt e schema atuais do ator foram enviados diretamente ao Qwen0.5B em três cenários públicos conhecidos, com limites de 256 e 512 tokens. Foram seis inferências locais, sem reparos e sem despacho. Os seis retornos eram JSON completo; para cada cenário, as saídas foram idênticas nos dois limites.

No aviso, o modelo usou o rótulo como destino de navegação e foi recusado pela forma da ação. No checkbox, escolheu a propriedade enabled, cujo estado não estava disponível, e o host recusou como não observável. Na navegação, o host preparou uma ação válida, mas o predicado descreveu a URL como texto da página em vez da navegação pedida. Portanto, nesta amostra, aumentar apenas o limite de tokens não resolveu as falhas.

O diagnóstico é uma execução por condição, usa casos conhecidos e não prova comportamento de reparos, browser, holdout ou release. O registro completo com prompts, schema e respostas públicas está em docs/evidence/complete-agent-architecture/typed-first-inference-diagnostic/first.json. A capacidade tipada continua desativada.
