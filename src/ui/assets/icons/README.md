# 🎯 Ícones do Aether Browser

## 📁 Estrutura de Diretórios

```
src/ui/assets/icons/
├── svg/              # Ícones SVG individuais
│   ├── navigation/   # back, forward, refresh, home
│   ├── tabs/         # new_tab, close_tab
│   ├── security/     # lock, unlock, shield
│   ├── bookmarks/    # star, star_filled
│   ├── menu/         # menu, more_vertical, more_horizontal
│   ├── actions/      # download, upload, share, print
│   └── ui/           # settings, search, zoom, etc.
└── README.md         # Este arquivo
```

## 🎨 Especificações dos Ícones

Seguindo o **Aqua Flow Design System**:

- **Tamanho padrão**: 24×24px
- **Stroke width**: 2px
- **Stroke linecap**: round
- **Stroke linejoin**: round
- **Color**: currentColor (herda cor do elemento pai)
- **ViewBox**: 0 0 24 24
- **Formato**: SVG otimizado

## 📝 Exemplo de Ícone SVG

```svg
<svg xmlns="http://www.w3.org/2000/svg" 
     width="24" 
     height="24" 
     viewBox="0 0 24 24" 
     fill="none" 
     stroke="currentColor" 
     stroke-width="2" 
     stroke-linecap="round" 
     stroke-linejoin="round">
  <path d="M19 12H5M12 19l-7-7 7-7"/>
</svg>
```

## 🔧 Como Usar

### 1. Importar como componente React:

```tsx
import BackIcon from './assets/icons/svg/navigation/back.svg';

<BackIcon className="icon" />
```

### 2. Inline SVG:

```tsx
<svg className="icon">
  <use href="/assets/icons/sprite.svg#back" />
</svg>
```

### 3. Como imagem:

```tsx
<img src="/assets/icons/svg/navigation/back.svg" alt="Back" />
```

## 🎨 Estilização

```css
.icon {
  width: 24px;
  height: 24px;
  color: var(--aqua-500);
  transition: all 200ms var(--ease-water);
}

.icon:hover {
  color: var(--aqua-400);
  transform: scale(1.1);
  filter: drop-shadow(0 0 8px rgba(0, 188, 212, 0.5));
}
```

## 📦 Categorias de Ícones

### Navigation (4)
- `back.svg` - Voltar
- `forward.svg` - Avançar
- `refresh.svg` - Recarregar
- `home.svg` - Página inicial

### Tabs (2)
- `new_tab.svg` - Nova aba
- `close_tab.svg` - Fechar aba

### Security (3)
- `lock.svg` - Cadeado fechado
- `unlock.svg` - Cadeado aberto
- `shield.svg` - Escudo de segurança

### Bookmarks (2)
- `star.svg` - Estrela vazia
- `star_filled.svg` - Estrela preenchida

### Menu (3)
- `menu.svg` - Menu hambúrguer
- `more_vertical.svg` - Três pontos verticais
- `more_horizontal.svg` - Três pontos horizontais

### Actions (4)
- `download.svg` - Download
- `upload.svg` - Upload
- `share.svg` - Compartilhar
- `print.svg` - Imprimir

### UI (8)
- `search.svg` - Busca
- `settings.svg` - Configurações
- `zoom_in.svg` - Aumentar zoom
- `zoom_out.svg` - Diminuir zoom
- `eye.svg` - Visualizar
- `eye_off.svg` - Ocultar
- `sun.svg` - Tema claro
- `moon.svg` - Tema escuro

### Aqua Special (2)
- `water_drop.svg` - Gota d'água
- `waves.svg` - Ondas

## 🚀 Build Process

Os ícones são copiados automaticamente para `dist/ui/assets/icons/` durante o build:

```bash
npm run build:ui
```

O script `copy_ui_assets.ts` cuida da cópia dos assets.
