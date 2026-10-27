## ADDED Requirements

### Requirement: Links do sistema abrem no navegador e contexto corretos

O navegador SHALL aceitar links HTTP/HTTPS recebidos pelo sistema tanto no primeiro processo quanto com instância já aberta, usando uma janela/perfil autorizado e política explícita de seleção, sem executar URL inválida ou abrir janela duplicada indevida.

#### Scenario: Navegador padrão é aberto por link
- **WHEN** o sistema entrega link HTTP/HTTPS ao app fechado
- **THEN** o destino aparece numa aba de contexto comum válido e a preferência de navegador padrão reflete o resultado do sistema

#### Scenario: Segunda instância
- **WHEN** o sistema entrega outro link com app aberto
- **THEN** a instância existente trata o link uma vez e focaliza a janela/aba correspondente sem enviar dados para perfil privado inadvertidamente
