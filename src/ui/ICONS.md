# Sistema de Ícones do Aether Browser

Este documento explica como o sistema de ícones do Aether Browser funciona e como adicionar novos ícones ao projeto.

## Visão Geral

O Aether Browser usa SVGs inline para renderizar ícones, o que oferece várias vantagens:

- **Performance**: Não há requisições HTTP adicionais para carregar ícones
- **Estilização**: Os ícones podem ser estilizados via CSS (cor, tamanho, etc.)
- **Consistência**: Todos os ícones seguem o mesmo estilo visual
- **Acessibilidade**: Melhor suporte para leitores de tela

## Como Funciona

O sistema de ícones é gerenciado por scripts automatizados:

1. Os arquivos SVG são armazenados em `dist/ui/assets/icons/svg/` (após o build)
2. O script `generate_icons.ts` lê esses arquivos e gera o componente `Icon.tsx`
3. O componente `Icon.tsx` é atualizado automaticamente durante o build
4. Durante o desenvolvimento, o script `watch_icons.ts` observa mudanças nos ícones

## Adicionando Novos Ícones

Para adicionar um novo ícone:

1. Adicione o arquivo SVG em `src/ui/assets/icons/svg/[categoria]/[nome].svg`
2. Execute `npm run build` ou `npm run generate:icons`
3. O ícone estará disponível no componente `Icon` usando o nome do arquivo

### Estrutura de Diretórios

Os ícones são organizados em categorias:

```text
src/ui/assets/icons/svg/
├── actions/      # Ícones de ações (copiar, colar, etc.)
├── aqua/         # Ícones específicos do Aether
├── bookmarks/    # Ícones de favoritos
├── menu/         # Ícones de menu
├── navigation/   # Ícones de navegação (voltar, avançar, etc.)
├── security/     # Ícones de segurança
├── tabs/         # Ícones de abas
└── ui/           # Ícones de interface geral
```

### Convenções de Nomenclatura

- Use `snake_case` para nomes de arquivos (ex: `water_drop.svg`)
- Nomes de arquivos são automaticamente convertidos em nomes de ícones
- Aliases são gerados automaticamente (ex: `water_drop` → `water-drop`, `water`)

## Usando Ícones no Código

```tsx
import Icon from './Icon';

// Uso básico
<Icon name="settings" />

// Com tamanho personalizado
<Icon name="settings" size={32} />

// Com classe CSS personalizada
<Icon name="settings" className="my-icon" />

// Com estilo inline
<Icon name="settings" style={{ color: 'red' }} />

// Com texto alternativo para acessibilidade
<Icon name="settings" alt="Configurações" />
```

## Scripts Disponíveis

- `npm run generate:icons`: Gera o componente `Icon.tsx` a partir dos SVGs
- `npm run watch:icons`: Observa mudanças nos SVGs e atualiza o componente automaticamente

## Diretrizes para SVGs

Para manter a consistência visual:

- Use SVGs simples com traços (stroke) em vez de preenchimento (fill)
- Mantenha o viewBox como "0 0 24 24"
- Use stroke-width de 1.75
- Use stroke-linecap e stroke-linejoin como "round"
- Não inclua cores fixas nos SVGs (a cor é definida no componente)

## Solução de Problemas

Se os ícones não aparecerem:

1. Verifique se o SVG está no diretório correto
2. Execute `npm run generate:icons` para atualizar o componente
3. Verifique se o nome do ícone está correto no componente
4. Verifique o console do navegador para erros
