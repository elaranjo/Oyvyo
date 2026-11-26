# Fronteira de experiências persistidas — incremento de 2.6

SessionMemoryL2 aplica sanitized_experience na escrita e na recuperação. Proveniência do episódio aceita apenas agent/user_assisted; evidência precisa de digest hexadecimal de64 caracteres; resultados mantêm o vocabulário fechado de ação/efeito/origem já existente e precisam conter finish/confirmed/agent. A marca confirmed no SQLite sozinha não transforma uma linha inválida em experiência verificada.

O domain_hint opcional é normalizado com o parser URL para origem HTTP(S): userinfo, caminho, query e fragmento são removidos antes do bind SQLite e antes de devolver uma linha antiga. Esquema não web, URL inválida ou texto livre viram hint vazio. A origem opcional continua só um desempate; recuperar em outra página não exige o mesmo domínio e não substitui observação/autorização. O parser normaliza porta padrão/host, aplicado também ao hint de consulta.

A leitura filtra resultados fora do vocabulário e ignora episódios com proveniência/digest/JSON malformados ou ausência de conclusão verificada, reaplicando a mesma fronteira de escrita. Linhas antigas não são apagadas nem atualizadas: isto protege o conteúdo retornado ao raciocínio, sem alegar migração/erasure do arquivo existente. A API de checkpoints e a memória de trabalho não foram substituídas por um journal.

Três novos testes usam SQLite real: escrita/reabertura com URL contendo marcador privado em userinfo/caminho/query/fragmento e inspeção dos bytes do arquivo; rejeição de source livre e minimização de hint não web; recuperação de seis linhas legadas, recusando cinco malformadas/não concluídas e devolvendo só metadados minimizados da válida, com as seis linhas originais preservadas. Os testes existentes mantêm isolamento de perfil, similaridade e reutilização entre páginas.

Clippy do core passou após ajustes mecânicos em SafetyPolicy::default (derive equivalente a Vec vazia/false) e substituição de clones em slices de fixtures por from_ref. Não há mudança da política de autorização nem dependência nova neste incremento.

Limites: digest válido e fonte conhecida são metadados, não assinatura criptográfica da execução; a autoridade de concluir continua no serviço Rust. Memória recuperada é hipótese. Este incremento não completa integração humana/recuperação de7.2, journal7.3/7.4, minimização de objetivos/prompts fornecidos pelo usuário, handles privados, logs antigos ou arquivo/compartilhamento. 2.6 permanece aberta.
