# Migração da comparação de repetição — parcial de 5.1

Tentativas tipadas novas guardam no journal hashes das projeções tipada e legada. O gate compara a projeção aplicável e trata registros antigos sem indicador de versão de modo conservador. Quando o histórico identifica uma tentativa tipada antiga sem projeção legada, a restauração bloqueia a mesma operação no caminho legado porque não consegue comparar o estado com segurança. Mudanças reais nos fatos tipados de registros novos continuam distinguíveis.

Fixtures verificam serialização legada, registros novos, hashes inválidos e restauração de registro tipado antigo. Registros experimentais anteriores que não contenham histórico tipado não podem ser identificados como tal; a capacidade tipada pública nunca foi anunciada. Não há prova de navegador, modelo ou pacote real.
