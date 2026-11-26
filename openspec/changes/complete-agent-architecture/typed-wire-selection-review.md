# Seleção do contrato tipado no transporte — parcial de 5.1

O SDK inclui o identificador do contrato em agent_next_action somente quando o sidecar anuncia a capacidade e há tarefa, observação e janela correntes. Se a janela estiver ausente, recusa antes de solicitar inferência. O parser e o handler Rust reconhecem o campo e rejeitam solicitação tipada enquanto o gate único de prontidão estiver desativado; o mesmo gate controla o anúncio da capacidade e a seleção do ator tipado. Quando esse gate for concluído, pedido sem negociação não deve cair silenciosamente no loop legado.

O gate permanece false: referências/recursos, recuperação, SDK/runtime integral e qualidade real ainda não foram concluídos. Fixtures verificam negociação no cliente e recusa no parser e handler, inclusive chamada direta sem precheck. Não há prova de caminho tipado positivo por JSONL real ou navegador, nem autorização para ativação pública.
