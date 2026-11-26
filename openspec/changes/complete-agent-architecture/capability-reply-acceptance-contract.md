# Negociação e capacidade efetiva antes dos eventos — incremento de 1.2

O handshake usa o mesmo predicado no recebimento e no start: versão, campos fechados, build, readiness e lista textual sem duplicatas são conferidos antes de aplicar eventos anexados. Um hello inválido não anuncia ready/warming de modo transitório antes de falhar. Capacidade ausente continua limitada pelas guardas existentes; nomes futuros não concedem capacidades não negociadas.

A resolução de capacidade efetiva compartilha seu validador entre a fronteira de recepção e o método público, antes de qualquer lifecycle/cache. A expectativa do pedido guarda provider, modelo, perfil, revisão de exposição e fingerprint derivado; não guarda endpoint bruto, página, imagem ou credencial. O contrato fechado coincide com ModelCapabilities no Rust. Além dos vínculos e consistências já existentes, campos extras, papéis duplicados e timestamp negativo são recusados. ModelFailed exige mensagem textual e campos fechados antes dos eventos.

O cache mantém identidade por provider/modelo/endpoint/perfil/revisão e limites/expiração existentes. Resolução inicial, reutilização e getter devolvem cópias defensivas, inclusive de roles. Alterações feitas pelo consumidor não alteram o registro privado nem dão suporte visual a outro pedido.

Prova sintética: 17 corrupções de capacidade/falha com lifecycle promotível são rejeitadas sem cache nem transporte de frame de usuário. Retirar somente a validação antecipada de capacidade faz 16 casos falharem por lifecycle promovido antes da conferência pública; a falha malformada continua barrada por guarda própria. A chamada é restaurada antes da regressão completa. Os quatro casos de handshake já existentes agora também verificam ausência de ready/warming nos callbacks; um novo teste altera os três resultados públicos do cache sem afetar a cópia privada ou fazer nova sondagem.

1.2 permanece aberta para a revisão de fechamento e cobertura nativa/bidirecional dos contratos consolidados. Essas provas de consumidor não equivalem à capacidade de um modelo real de interpretar todo frame, nem substituem os critérios de qualidade, persistência ou distribuição.
