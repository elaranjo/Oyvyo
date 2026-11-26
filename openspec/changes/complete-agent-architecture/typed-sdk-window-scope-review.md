# Janela de recibos tipados no SDK — parcial de 5.1

O SDK registra a janela da tarefa após confirmação correlacionada de início quando o par anuncia a capacidade tipada. Esse vínculo volátil cobre tarefas privadas, normais e sem storage, independentemente do mecanismo de entrega operacional. Uma resposta existing_task não substitui a janela do proprietário existente. Cancelamento, falha, liberação de storage e encerramento do sidecar retiram o vínculo; retomadas continuam usando a linhagem própria de recuperação.

Testes do cliente com sidecar de fixture aceitam recibos coerentes nos três modos, recusam janela/contexto divergentes e verificam cancelamento, duplicação e isolamento entre partições. Eles não ativam a capacidade pública nem comprovam IPC tipado real, navegador, modelo, recuperação privada ou release. Integração e gates de 5.1 permanecem abertos.
