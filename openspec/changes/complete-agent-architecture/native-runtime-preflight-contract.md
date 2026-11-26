# Preflight de arquitetura e dependência nativa — 10.1/11.2 parciais

O staging llama/ONNX aceita um resources-parent opcional e conserva os caminhos
padrão. Isso permite preparar cada alvo num diretório próprio, sem substituir
os recursos Mac usados pelo checkout. Ambos conferem arquitetura antes de
publicar. O verificador do pacote confere sidecar, servidor e bibliotecas,
além dos hashes/manifestos já exigidos. Nenhum binário estrangeiro é executado.

O parser lê cabeçalhos Mach-O arm64, ELF64 little-endian x64 e PE32+ x64 com
intervalos limitados. Recusa formato/máquina errados, arquivo truncado, symlink,
RVA inválido/ambíguo e nomes de importação não terminados ou com caminho. O
check de Windows confere a presença e arquitetura das dependências estáticas
Microsoft C++ diretas nos diretórios do componente/sidecar, recusando ausência
ou identidade ambígua. Isso não comprova exports, dependências transitivas,
delay-load, assinatura/licença, ordem de busca do loader ou execução nativa.

A inspeção dos ativos reais fixados encontrou estas dependências ausentes dos
dois runtimes Windows preparados:

- MSVCP140.dll
- MSVCP140_1.dll
- MSVCP140_ATOMIC_WAIT.dll
- VCRUNTIME140.dll
- VCRUNTIME140_1.dll

A orientação primária da Microsoft exige disponibilizar as bibliotecas das
quais o aplicativo depende e descreve as opções de distribuição e seus termos.
Não foi escolhido nem baixado um novo pacote C++ neste incremento; falta integrar
uma origem/versão/hash/licença adequada e provar instalação/carregamento no alvo.
Fontes: [Deployment in Microsoft C++](https://learn.microsoft.com/en-us/cpp/windows/deployment-in-visual-cpp?view=msvc-170) e [Redistribute Visual C++ files](https://learn.microsoft.com/en-us/cpp/windows/redistributing-visual-cpp-files?view=msvc-170).

Os três alvos foram preparados no Mac usando arquivos oficiais já fixados e
licenças com hashes conferidos. A série final captura fontes antes de executar
os seis comandos. Foram inspecionados 92 binários: 21 Mac, 40 Linux e 31 Windows.
São provas de dados/ABI de arquivo; não de loader, inferência ou pacote instalado
Windows/Linux. Os recursos ativos do Mac mantiveram todos os hashes anteriores.

O controle de integração usa os runtimes Windows reais, mas um cabeçalho sidecar
sintético declarado. O verificador anterior aceitava esse layout sem C++;
o novo recusa os DLLs ausentes e, em outra variante, a arquitetura errada do
sidecar. O mesmo verificador novo aprova o bundle Mac real do incremento anterior.
Esse controle negativo não é uma execução nem um candidato Windows válido.

18 testes novos cobrem as recusas e o ONNX Windows real, sem carregá-lo. O
incremento não fecha 10.1: provisão C++ Windows, closure geral e provas dos alvos
continuam faltando. 10.3–10.6/11.2 continuam pendentes. A publicação ONNX existente
ainda substitui seu diretório no final do staging; transação/rollback/concorrência
integrais não são comprovados por esta inspeção isolada e permanecem na fila.

Estado preservado: 32/55, 23 abertas, 18/32/13, 124 cenários/63 critérios,
not-attested. Sem alteração de modelos/pesos, builds/execução estrangeira,
conta/cloud, assinatura/publicação ou commit. Ver o selo em
`docs/evidence/complete-agent-architecture/native-runtime-preflight/validation.json`.
