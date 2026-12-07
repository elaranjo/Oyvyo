# Verificação de Fronteiras Arquiteturais Specification

## Purpose

Permitir a quem modifica o navegador verificar localmente as direções de dependência que o projeto exige e reproduzir a decisão do CI.

## Requirements

### Requirement: Verificação reproduzível das fronteiras declaradas

O projeto SHALL disponibilizar o mesmo comando no ambiente de desenvolvimento e no CI para verificar as dependências de produção do núcleo de decisão, dos adaptadores de plataforma e dos módulos de abas e ferramentas. A documentação SHALL identificar as fronteiras cobertas e as exceções legadas individuais.

#### Scenario: Dependência proibida

- **WHEN** um módulo de decisão protegido passa a alcançar a UI ou o adaptador Electron, diretamente ou por uma reexportação
- **THEN** a verificação termina com erro e identifica a regra, o arquivo de origem e o caminho até a dependência.

#### Scenario: Ciclo reintroduzido

- **WHEN** uma mudança volta a fazer o registro de abas e o dispatcher de ferramentas dependerem um do outro em tempo de execução
- **THEN** o comando falha e mostra os módulos do ciclo.

#### Scenario: Composição permitida

- **WHEN** a composição conecta os adaptadores ao núcleo por contratos permitidos e todas as dependências satisfazem as regras
- **THEN** a verificação termina com sucesso tanto localmente como no job de PR que executa o comando.
