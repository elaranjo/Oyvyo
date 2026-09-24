# 🌊 Aether Browser — Guia de Estilos & Design System (DESIGN.md)

> **Documento Normativo Central de Interface e Estilo para Desenvolvedores e Agentes de IA.**
> Qualquer implementação, tela ou alteração de componentes no **Aether Browser** DEVE seguir estritamente as regras deste arquivo.

---

## 🧭 1. Filosofia de Design & Identidade

O **Aether Browser** adota uma linguagem visual moderna e fluida combinando o estilo **Arc Browser** com **Glassmorphism de alta fidelidade**:
- **Superfícies de Vidro Fosco**: Painéis translúcidos elevados com desfoque profundo (`backdrop-filter: blur(28px)`).
- **Bordas Arejadas**: Delimitações sutis semi-transparentes (`border: 1px solid rgba(255, 255, 255, 0.64)`).
- **Acento Luminoso Ciano-Azul**: Elementos interativos vibrantes (`#4f8cff`), transmitindo precisão e tecnologia.
- **Nome Oficial do Copiloto de IA**: **Oyvyo** (ou **Agente Oyvyo**). Não utilize "Laya" ou outros nomes.

---

## 🎨 2. Tokens de Design e Variáveis Globais (`:root`)

Os estilos em `src/ui/styles.css` fornecem os seguintes tokens obrigatórios:

### 2.1 Superfícies & Cores
| Variável CSS | Valor | Aplicação |
| :--- | :--- | :--- |
| `--bg` | `#eef6ff` | Fundo base global com gradientes radiais em ciano/azul |
| `--surface` | `rgba(255, 255, 255, 0.74)` | Fundo padrão para painéis translúcidos (Sidebar, Canvas, Copilot) |
| `--surface-warm` | `rgba(238, 246, 255, 0.72)` | Superfícies secundárias, cartões neutros e split-panes |
| `--surface-hover` | `rgba(255, 255, 255, 0.92)` | Estado de hover em botões e linhas interativas |
| `--surface-active` | `rgba(255, 255, 255, 0.98)` | Estado pressionado / ativo |
| `--fg` | `#102033` | Texto principal de alto contraste |
| `--fg-2` | `#34465f` | Texto secundário e títulos de itens |
| `--muted` | `#60708a` | Metadados, legendas e descrições auxiliares |
| `--border` | `rgba(255, 255, 255, 0.64)` | Bordas externas dos painéis e cartões de vidro |
| `--border-soft` | `rgba(255, 255, 255, 0.38)` | Divisores internos e linhas sutis |

### 2.2 Acentos & Cores Semânticas
| Variável CSS | Valor | Aplicação |
| :--- | :--- | :--- |
| `--accent` | `#4f8cff` | Cor primária luminosa (ações, abas ativas, foco) |
| `--accent-hover` | `#3d7bf0` | Hover em botões primários |
| `--accent-soft` | `rgba(79, 140, 255, 0.12)` | Fundo de itens selecionados e badges suaves |
| `--success` | `#22c55e` | Status "Online" do Oyvyo, etapas concluídas |
| `--warn` | `#f59e0b` | Checkpoints de segurança e alertas do Decision Gate |
| `--danger` | `#ef4444` | Fechar abas, rejeição de autorizações e erros |

### 2.3 Tipografia
- **Interface & Leitura**: `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` (`var(--font-body)`)
- **Código, Logs & Pensamentos (Thought Stream)**: `'JetBrains Mono', 'SF Mono', ui-monospace, Menlo, monospace` (`var(--font-mono)`)

### 2.4 Raios & Elevações
- **Raios**: `--radius-xs: 8px` | `--radius-sm: 14px` | `--radius-md: 20px` | `--radius-lg: 28px` | `--radius-pill: 9999px`
- **Elevações**:
  - `--elev-low`: `0 4px 16px rgba(16, 32, 51, 0.04)`
  - `--elev-raised`: `0 20px 60px rgba(79, 140, 255, 0.14), 0 2px 10px rgba(0, 0, 0, 0.04)`
  - `--elev-modal`: `0 28px 90px rgba(16, 32, 51, 0.20), 0 4px 20px rgba(0, 0, 0, 0.08)`

---

## 📐 3. Arquitetura de Layout (3 Colunas Resizáveis com Drag & Drop)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                   Browser Frame (.browser-frame)                       │
├───────────────┬─┬────────────────────────────────────────────┬─┬───────────────────────┤
│ Left Sidebar  │ │              Browser Canvas                │ │  Oyvyo Agent Panel    │
│  (.sidebar)   │R│            (.browser-canvas)               │R│   (.agent-sidebar)    │
│  [200-450px]  │E│         [Elevated Floating Card]           │E│      [280-600px]      │
│  • Traffic    │S│                                            │S│                       │
│  • Command ⌘T │I│  • Navbar (.browser-navbar)                │I│  • Header (Oyvyo)     │
│  • Pinned Apps│Z│    - History (Back/Fwd/Reload)             │Z│  • Decision Gate Card │
│  • Tabs (Arc) │E│    - Omnibox (.omnibox)                    │E│  • Task Queue Card    │
│  • Spaces Bar │ │    - Action Controls (⌘,, Oyvyo Btn)       │ │  • Thought Stream     │
│  • Profile/⌘, │ │  • Native BrowserView Viewport             │ │  • Agent Input Dock   │
└───────────────┴─┴────────────────────────────────────────────┴─┴───────────────────────┘
```

### Regras de Redimensionamento:
1. **Barra Lateral Esquerda (`.sidebar`)**:
   - Largura padrão: `260px` (faixa permitida: `200px` a `450px`).
   - O divisor `.resize-handle` permite arrastar com o mouse para ajuste contínuo de largura.
   - Atalho `Cmd+S` alterna entre aberto e recolhido (`.collapsed`).
2. **Painel do Agente Oyvyo (`.agent-sidebar`)**:
   - Largura padrão: `340px` (faixa permitida: `280px` a `600px`).
   - O divisor `.resize-handle` à esquerda do painel permite arrastar com o mouse para redimensionamento fluido.
   - Sincroniza automaticamente a largura com os bounds do `BrowserView` no backend Electron (`updateLayout`).

---

## 🧩 4. Componentes Principais

### 4.1 Barra Lateral Arc (`.sidebar`)
- **Traffic Lights**: Controles nativos macOS (`.traffic-dot.close`, `.min`, `.max`) no topo.
- **Command Pill (`.command-pill`)**: Botão em formato de pílula acionado por `⌘T` para buscas e comandos.
- **Pinned Web Apps (`.pinned-apps`)**: Grid 4x1 com ícones de aplicativos fixados e `.app-badge`.
- **Lista Vertical de Abas (`.tabs-list`)**:
  - Seções: **Fixadas** e **Abas Abertas**.
  - Cada item `.tab-item` contém favicon, título truncado, `.agent-status-indicator` (quando o Oyvyo estiver ativo na aba) e botão `.tab-close-btn` visível no hover.
- **Seletor de Espaços (`.spaces-bar`)**: Pílulas navegáveis (`.space-pill`: "Pesquisa IA", "Engenharia", "Pessoal").
- **Rodapé de Workspace**: Identificação de perfil e botão de configurações (`⌘,`).

### 4.2 Canvas Flutuante Central (`.browser-canvas`)
- Moldura elevada com `border-radius: var(--radius-md)`.
- **Barra de Navegação Superior (`.browser-navbar`)**:
  - Botão de expansão da barra lateral (quando recolhida).
  - Histórico de navegação (Voltar, Avançar, Recarregar).
  - **Omnibox (`.omnibox`)**: Badge `.omnibox-badge` ("Seguro"), input de URL e tag "Aether Sandbox".
  - **Botão do Agente Oyvyo (`.agent-toggle-btn`)**: Gradiente suave com ícone de faísca animado por `pulse-glow`.
- Área para o container nativo do Electron BrowserView.

### 4.3 Painel Copilot Oyvyo (`.agent-sidebar`)
- **Decision Gate Card (`.decision-gate-card`)**:
  - Exibido obrigatoriamente quando uma ação necessita de aprovação humana (ex: compras, envio de senhas, download binário).
  - Possui barra gradiente superior, badge `.gate-badge`, descrição clara e botões `.btn.btn-primary` (Aprovar) e `.btn.btn-secondary` (Recusar).
- **Task Queue Card (`.task-queue-card`)**:
  - Decomposição das etapas do agente com ícones: concluído (`.step-icon.done` `✓`), em execução (`.step-icon.running` `⟳`), pendente (`.step-icon.pending`).
- **Thought Stream (`.thought-stream`)**:
  - Bloco de raciocínio com timestamps em fonte monoespaçada.
- **Agent Input Dock (`.agent-input-dock`)**:
  - Campo de instrução com redimensionamento de altura e seletor de modelo de IA ativo.

### 4.4 Modais
- **Command Bar Modal (`.command-dialog`)**: Abertura rápida por `⌘T`, navegação por setas e fechamento por `ESC`.
- **Janela de Configurações (`.settings-window`)**: Modal em vidro com abas laterais (Agente Oyvyo & IA, Geral, Mecanismos de Busca, Downloads, Perfis & Espaços, Segurança & Decision Gate).

---

## 🚫 5. Anti-Patterns (O que NÃO fazer)

1. ❌ **Nunca usar cores escuras chapadas antigas** (ex: fundos `#1A2532` opacos) — use sempre as superfícies glassmórficas `--surface` com `backdrop-filter: blur(28px)`.
2. ❌ **Nunca chamar o agente de "Laya" ou outro nome** — o nome oficial e exclusivo é **Oyvyo**.
3. ❌ **Nunca fixar largura dos painéis laterais de forma estática** — utilize os drag handles para suportar redimensionamento contínuo.
4. ❌ **Nunca remover as bordas de vidro** — preserve `border: 1px solid var(--border)` ou `var(--border-soft)`.
5. ❌ **Nunca usar fontes sem fallback** — use `var(--font-body)` para interface e `var(--font-mono)` para comandos e raciocínio.
