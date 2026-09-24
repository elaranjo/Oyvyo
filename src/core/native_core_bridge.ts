/**
 * NativeCoreBridge
 *
 * Ponte de integração de alta performance entre o Node/Electron e o módulo nativo em Rust (`crates/ybytu-core`).
 * Inclui fallback automático em TypeScript puro para ambientes onde o binário nativo ainda não foi compilado.
 */

export interface INativeCore {
  normalizeAxNode(role: string, name?: string): boolean;
  calculateSemanticRelevance(text: string, query: string): number;
}

class TypeScriptFallbackCore implements INativeCore {
  private readonly actionableRoles = new Set([
    'button',
    'link',
    'textbox',
    'searchbox',
    'checkbox',
    'combobox',
    'menuitem',
    'radio',
    'tab',
    'switch',
    'slider',
  ]);

  public normalizeAxNode(role: string, name?: string): boolean {
    const lowerRole = role.toLowerCase();
    return (
      this.actionableRoles.has(lowerRole) ||
      Boolean(name && lowerRole !== 'generic' && lowerRole !== 'none')
    );
  }

  public calculateSemanticRelevance(text: string, query: string): number {
    const textLower = text.toLowerCase();
    const queryLower = query.toLowerCase();
    if (textLower === queryLower) {
      return 1.0;
    }
    if (textLower.includes(queryLower)) {
      return 0.8;
    }
    return 0.0;
  }
}

export class NativeCoreBridge {
  private static instance: INativeCore | null = null;
  private static isNative = false;

  public static getCore(): INativeCore {
    if (!this.instance) {
      try {
        // Tenta carregar o binário compilado pelo NAPI-rs
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const path = require('path');
        const nativePath = path.resolve(__dirname, '../../crates/ybytu-core/ybytu-core.node');
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const nativeModule = require(nativePath);
        this.instance = nativeModule;
        this.isNative = true;
      } catch {
        // Fallback em TypeScript puro
        this.instance = new TypeScriptFallbackCore();
        this.isNative = false;
      }
    }
    return this.instance ?? new TypeScriptFallbackCore();
  }

  public static isNativeActive(): boolean {
    this.getCore();
    return this.isNative;
  }
}
