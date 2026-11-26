# Correlação de payload malformado — parcial de 1.2/9.2

Quando o JSON é completo, mas o payload não corresponde ao contrato Rust, o sidecar recupera apenas um request_id único e limitado e o inclui no erro genérico. O SDK pode rejeitar o pedido correspondente imediatamente, sem refletir o payload nem encerrar o fluxo. IDs duplicados, inválidos e JSON incompleto permanecem sem correlação; não se adivinha um destinatário.

O teste serve_stream usa o leitor/escritor real do protocolo com caixa de observação incompleta, ID duplicado, ping e shutdown. Um teste separado usa sidecar de fixture para verificar rejeição correlacionada no SDK. O primeiro teste Rust detectou que serde aceita arrays para structs; a implementação passou a exigir objeto JSON antes da recuperação. Esses testes não são prova de SDK e sidecar reais juntos nem de todos os erros de transporte. Os critérios amplos de 9.2 e 5.1 continuam abertos.
