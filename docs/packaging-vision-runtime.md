# Empacotamento do runtime visual

O instalador inclui o executável `llama-server` e todas as bibliotecas dinâmicas
necessárias para a plataforma. Usuários do Oyvyo não instalam llama.cpp à parte.

Antes de gerar cada instalador, coloque o pacote oficial do llama.cpp descompactado
em uma destas pastas, preservando ao lado do executável as bibliotecas fornecidas
no mesmo pacote:

- `vendor/llama-runtime/darwin-arm64/llama-server`
- `vendor/llama-runtime/win32-x64/llama-server.exe`
- `vendor/llama-runtime/linux-x64/llama-server`

Os comandos `dist:mac`, `dist:win` e `dist:linux` validam a presença do runtime,
preparam os recursos e os copiam para `Resources/bin` no instalador. A build falha
se o runtime da plataforma não estiver disponível. Isso impede distribuir uma
versão que só funciona quando encontra uma instalação pessoal no `PATH`.

O runtime do llama.cpp é usado apenas pelo fallback visual ShowUI. O raciocínio
local usa `node-llama-cpp`, que já é dependência do app e inclui binários nativos
por plataforma.
