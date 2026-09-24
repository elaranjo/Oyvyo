# 🌊 Aether Browser Design System — Hierarquia e Arquitetura de Componentes

## 📐 Estrutura Hierárquica em 3 Colunas (Arc Shell)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              Browser Frame (Root View)                                 │
│                              Background: var(--bg)                                     │
└────────────────────────────────────────────────────────────────────────────────────────┘
                                    │
         ┌──────────────────────────┼──────────────────────────┐
         │                          │                          │
    Arc Sidebar               Browser Canvas              Oyvyo Copilot
   (--surface)                 (--surface)                 (--surface)
   [Z-Index: 20]              [Z-Index: 5]                [Z-Index: 25]
         │                          │                          │
   ┌─────┴─────┐              ┌─────┴─────┐              ┌─────┴─────┐
   │           │              │           │              │           │
Traffic     Command        Browser     Viewport       Decision    Task Queue/
Lights      Pill (⌘T)       Navbar     (Native)         Gate      Thought Stream
   │           │              │           │              │           │
   ▼           ▼              ▼           ▼              ▼           ▼
 Pinned      Spaces        Omnibox /    Split View    Approve /   Agent Dock /
  Apps        Bar         Nav Actions    (Panes)       Reject      Model Selector
```

## 🎨 Níveis de Elevação e Z-Index

### Nível 0 - Base
- **Root Background**: `z-index: 0` (`var(--bg)` com gradientes radiais)

### Nível 1 - Viewport
- **Web Content (Native BrowserView)**: `z-index: 5`

### Nível 2 - Shell & Navigation
- **Arc Left Sidebar (`.sidebar`)**: `z-index: 20`
- **Right Oyvyo Copilot (`.agent-sidebar`)**: `z-index: 25`
- **Resize Handles (`.resize-handle`)**: `z-index: 30`

### Nível 3 - Overlays & Dropdowns
- **Context Menus & Dropdowns**: `z-index: 100`

### Nível 4 - Modais & Diálogos
- **Command Bar Modal (`⌘T`)**: `z-index: 200`
- **Settings Modal Window (`⌘,`)**: `z-index: 200`
- **Site Permissions & Prompts**: `z-index: 200`

### Nível 5 - Sistema & Alertas
- **Toasts de Notificação (`.success-toast`)**: `z-index: 300`
- **Tooltips**: `z-index: 400`

---

## 📦 Componentes por Categoria

### 1️⃣ Arc Sidebar (Barra Lateral Esquerda)
- **Componente**: `TabBar.tsx` + Header/Footer no `App.tsx`
- **Largura**: `200px - 450px` (redimensionável via drag & drop)
- **Glassmorphism**: `backdrop-filter: blur(28px)`, bordas `var(--border)`
- **Filhos**:
  - Traffic lights macOS
  - Command pill (`⌘T`)
  - Grid de Pinned Apps
  - Lista de abas categorizadas ("Fixadas" e "Abas Abertas") com indicador de atividade do Oyvyo
  - Spaces switcher ("Pesquisa IA", "Engenharia", "Pessoal")
  - Workspace / Settings trigger (`⌘,`)

### 2️⃣ Browser Canvas (Canvas Central Flutuante)
- **Componente**: `NativeBrowserView.tsx`
- **Elevação**: `--elev-raised` com bordas arredondadas (`var(--radius-md)`)
- **Filhos**:
  - `header.browser-navbar`: Histórico de navegação, Omnibox, botões de ação e gatilho do Agente Oyvyo
  - Viewport container para o Electron BrowserView

### 3️⃣ Oyvyo Copilot (Barra Lateral Direita)
- **Componente**: `ChatPanel.tsx`
- **Largura**: `280px - 600px` (redimensionável via drag & drop)
- **Filhos**:
  - Header com status "Online"
  - Decision Gate Card (autorização humana explícita)
  - Task Queue Card (passos com status visual)
  - Monospace Thought Stream (logs de raciocínio)
  - Agent Input Dock (prompt input + seletor de modelos)

---

## 🔄 Fluxo de Interação do Agente Oyvyo

1. **Usuário solicita meta** no Omnibox, Command Bar (`⌘T`) ou Dock do Agente.
2. **Oyvyo decompõe em passos atômicos** exibidos no Task Queue Card.
3. **Se encontrar ponto crítico** (transação financeira, envio de credenciais, download executável, navegação externa):
   - Ativa o **Decision Gate Card** com badge identificador.
   - Aguarda aprovação ou recusa do usuário antes de prosseguir.
4. **Pensamentos e logs** são transmitidos em tempo real no Thought Stream.
