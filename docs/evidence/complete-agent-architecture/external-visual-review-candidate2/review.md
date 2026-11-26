# Revisão visual separada — candidato isolado

O runtime experimental envia a mesma captura sintética original à avaliação de conclusão e à revisão visual separada, sob consentimento por perfil e verificações de contexto. Em dois cenários com modelo real, o estado de entrega presente foi aceito sem ação e o estado de entrega ausente ficou suspenso sem falso sucesso. O proxy local apenas encaminhou requisições; a triagem visual foi forçada pelo harness e o receptor de recibo foi simulado.

O proxy registrou SHA-256 idêntico para a imagem da conclusão e da revisão em cada caso em que houve revisão: `7c8ac7ad4b9d79e56cb00c764eb8cdfd9281cac8a8df0b69356192884894250c` no caso positivo e `e1bd34b6573ef39c48f4766b6bbf11b27281f228a548ff62623d57bc6d08f9bf` no negativo. No negativo o primeiro avaliador propôs conclusão e a revisão retornou `uncertain`, preservando a suspensão. O produto mantém o gate fechado.

É uma rodada em um processo, com páginas já usadas em outros estudos, sem chat real, renderer, revogação ou mudança de contexto durante a revisão. Após esta execução, o limite de bytes foi corrigido para incluir o texto extra efetivamente enviado no prompt visual: essa mudança posterior não foi exercitada por esta evidência. Não há qualificação nem conclusão de 12.3/12.4.
