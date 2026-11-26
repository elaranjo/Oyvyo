# Formato de referência privada tipada — parcial de 5.1

Os validadores Rust e TypeScript e o schema de geração agora reconhecem, além dos identificadores anteriores, o formato opaco exato já emitido pelo proprietário de dados privados do Electron: [private-input:v1:<32 hexadecimais minúsculos>]. Formatos truncados ou alterados são recusados.

Reconhecer a forma não comprova propriedade, finalidade ou validade. O host Rust atual continua recusando referências privadas não registradas; ainda falta integrar o registro efêmero de Electron, comparações protegidas, reentrada após restart e revogação. A capacidade tipada permanece desativada. Fixtures verificam parsing Rust/TypeScript e schema JSON; nenhum valor privado real ou browser foi usado.
