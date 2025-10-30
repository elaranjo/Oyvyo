# 🌊 Aqua Flow Browser Design System - Hierarquia de Componentes

## 📐 Estrutura Hierárquica

```
┌─────────────────────────────────────────────────────────────┐
│                      Browser View (Root)                     │
│                     Background: --dark-1                     │
└─────────────────────────────────────────────────────────────┘
                              │
        ┌─────────────────────┼─────────────────────┬──────────────────┐
        │                     │                     │                  │
   Navigation            Content Area          UI Actions          System
  (--dark-2)              (--dark-1)           (--dark-3)        (--dark-4)
        │                     │                     │                  │
        │                     │                     │                  │
   ┌────┴────┐           ┌────┴────┐          ┌────┴────┐        ┌────┴────┐
   │         │           │         │          │         │        │         │
Tabs     Address      Web      Bookmarks  Dropdown  Tooltips  Theme    Settings
Container   Bar      Content   /Search    /Search             Toggle    Panel
   │                                          │
   │                                          │
┌──┴──┐                                  ┌────┴────┐
│     │                                  │         │
Tab  New Tab                         Context    Search
Item  Button                          Menu    Suggestions
```

## 🎨 Níveis de Elevação (Z-Index)

### Nível 0 - Base
- **Browser View Container**: `z-index: 0`
- **Background**: `--dark-1`

### Nível 1 - Navigation
- **Tabs Container**: `z-index: 10`
- **Address Bar**: `z-index: 10`
- **Background**: `--dark-2` com glassmorphism

### Nível 2 - Content
- **Web Content (BrowserView)**: `z-index: 5`
- **Bookmarks Bar**: `z-index: 8`
- **Background**: `--dark-1`

### Nível 3 - UI Actions
- **Dropdown Menus**: `z-index: 100`
- **Search Suggestions**: `z-index: 100`
- **Context Menu**: `z-index: 100`
- **Background**: `--dark-3` com glassmorphism

### Nível 4 - System
- **Settings Panel**: `z-index: 200`
- **Theme Toggle**: `z-index: 150`
- **Tooltips**: `z-index: 300`
- **Background**: `--dark-4` com glassmorphism

## 📦 Componentes por Categoria

### 1️⃣ Navigation (Navegação)
**Cor Base**: `--dark-2` (#1E2936)

#### Tabs Container
- **Componente**: `TabBar.tsx`
- **Filhos**:
  - Individual Tab
  - New Tab Button
- **Estilos**: `.tab-bar`
- **Glassmorphism**: `backdrop-filter: blur(20px) saturate(160%)`

#### Address Bar
- **Componente**: Parte de `NativeBrowserView.tsx`
- **Estilos**: `.browser-view__url-bar`
- **Glassmorphism**: `backdrop-filter: blur(20px) saturate(180%)`

### 2️⃣ Content Area (Área de Conteúdo)
**Cor Base**: `--dark-1` (#1A2532)

#### Tabs (Web Content)
- **Componente**: Electron BrowserView (nativo)
- **Container**: `.browser-view__content`

#### Bookmarks
- **Componente**: `BookmarkBar.tsx`
- **Estilos**: `.bookmark-bar`
- **Glassmorphism**: `backdrop-filter: blur(15px)`

#### Search/Context Menu
- **Componente**: A implementar
- **Estilos**: `.context-menu`, `.search-suggestions`

### 3️⃣ UI Actions (Ações de Interface)
**Cor Base**: `--dark-3` (#242F3E)

#### Dropdown/Search
- **Componente**: A implementar
- **Estilos**: `.dropdown-menu`
- **Animação**: `dropdown-appear`

#### Tooltips
- **Componente**: A implementar
- **Estilos**: `.tooltip`
- **Animação**: `fade-in`

### 4️⃣ System (Sistema)
**Cor Base**: `--dark-4` (#2A3546)

#### Theme Toggle
- **Componente**: A implementar
- **Estilos**: `.theme-toggle`
- **Ícones**: `sun.svg`, `moon.svg`

#### Settings Panel
- **Componente**: `SettingsPanel.tsx`
- **Container**: `.side-panel`
- **Glassmorphism**: `backdrop-filter: blur(25px) saturate(160%)`

## 🎯 Regras de Composição

### 1. Hierarquia de Cores
```css
--bg-level-0: var(--dark-1);  /* Base */
--bg-level-1: var(--dark-2);  /* Navigation */
--bg-level-2: var(--dark-1);  /* Content */
--bg-level-3: var(--dark-3);  /* UI Actions */
--bg-level-4: var(--dark-4);  /* System */
```

### 2. Glassmorphism por Nível
```css
/* Nível 1 - Navigation */
background: rgba(30, 41, 54, 0.95);
backdrop-filter: blur(20px) saturate(160%);

/* Nível 2 - Content */
background: rgba(26, 37, 50, 0.7);
backdrop-filter: blur(15px);

/* Nível 3 - UI Actions */
background: rgba(36, 47, 62, 0.9);
backdrop-filter: blur(25px) saturate(140%);

/* Nível 4 - System */
background: rgba(42, 53, 70, 0.95);
backdrop-filter: blur(25px) saturate(160%);
```

### 3. Bordas e Separadores
```css
/* Bordas entre níveis */
border-color: rgba(0, 188, 212, 0.2);  /* --aqua-500 com 20% opacity */

/* Bordas em hover */
border-color: rgba(0, 188, 212, 0.4);  /* --aqua-500 com 40% opacity */
```

### 4. Sombras por Elevação
```css
/* Nível 1 - Baixa elevação */
box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);

/* Nível 2 - Média elevação */
box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);

/* Nível 3 - Alta elevação */
box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);

/* Nível 4 - Máxima elevação */
box-shadow: 0 12px 32px rgba(0, 0, 0, 0.25);

/* Glow Aqua (elementos interativos) */
box-shadow: 0 0 20px rgba(0, 188, 212, 0.4);
```

## 🔄 Fluxo de Interação

1. **Usuário** → **Navigation** (Tabs/Address Bar)
2. **Navigation** → **Content** (Carrega página)
3. **Content** → **UI Actions** (Abre menu/busca)
4. **UI Actions** → **System** (Abre configurações)

## ✅ Checklist de Implementação

- [x] Browser View (raiz)
- [x] Navigation - Tabs Container
- [x] Navigation - Address Bar
- [x] Content - Web Content
- [x] Content - Bookmarks
- [ ] Content - Search/Context Menu
- [ ] UI Actions - Dropdown
- [ ] UI Actions - Tooltips
- [x] System - Settings Panel
- [ ] System - Theme Toggle

## 📝 Próximos Passos

1. Implementar Context Menu
2. Implementar Search Suggestions
3. Implementar Tooltips
4. Implementar Theme Toggle
5. Ajustar z-index de todos os componentes
6. Validar hierarquia visual
