# Histórico da expectativa tipada — implementação parcial de 5.1

O ledger mantém a classe do sujeito e predicado, hash da proposta e, para controles, hash da identidade nativa. Uma avaliação independente aceita acrescenta geração, fingerprint e resultado observável. O registro é histórico: não reconstrói binding nem autoriza despacho; textos, URLs e identificadores brutos não são persistidos nesse registro.

Testes locais cobrem checkpoint serializado e recuperação sem ação ou binding herdado, recusa de autoridade e resultado forjados e campos desconhecidos. Os testes do ator verificam que uma avaliação rejeitada não altera o histórico e uma aceita registra o resultado. São fixtures nativas, sem prova de navegador, modelo real ou ativação pública.

O hash não permite recuperar literais nem referências privadas: reconciliação tipada integral e reentrada privada continuam pendentes, assim como integração ao gate de repetição, registros nativos, SDK/runtime e avaliação real. 5.1 permanece aberta.
