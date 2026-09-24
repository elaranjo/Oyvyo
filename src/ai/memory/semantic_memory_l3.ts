/**
 * SemanticMemoryL3
 *
 * Camada de memória semântica de longo prazo (integração Qdrant / Banco Vetorial).
 * Utilizada sob demanda para preferências duradouras, fatos consolidados e conhecimento de domínios,
 * evitando consultas vetoriais pesadas e desnecessárias a cada ciclo de ação.
 */

export interface SemanticMemoryItem {
  id: string;
  text: string;
  vector?: number[];
  category?: 'preference' | 'domain_knowledge' | 'task_pattern' | 'user_fact';
  metadata?: Record<string, unknown>;
  createdAt: number;
}

export interface SemanticMemoryOptions {
  qdrantUrl?: string;
  collectionName?: string;
  apiKey?: string;
}

export class SemanticMemoryL3 {
  private readonly qdrantUrl: string;
  private readonly collectionName: string;
  private readonly inMemoryCache = new Map<string, SemanticMemoryItem>();

  constructor(options: SemanticMemoryOptions = {}) {
    this.qdrantUrl = options.qdrantUrl ?? 'http://localhost:6333';
    this.collectionName = options.collectionName ?? 'ybytu_agent_memory';
  }

  /**
   * Verifica disponibilidade do endpoint do Qdrant.
   */
  public async isAvailable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.qdrantUrl}/collections/${this.collectionName}`, {
        method: 'GET',
        signal: AbortSignal.timeout(1000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Armazena ou atualiza um item na memória semântica de longo prazo.
   */
  public async upsert(item: Omit<SemanticMemoryItem, 'createdAt'>): Promise<boolean> {
    const record: SemanticMemoryItem = {
      ...item,
      createdAt: Date.now(),
    };

    // Sempre mantém em cache local imediato
    this.inMemoryCache.set(record.id, record);

    try {
      if (await this.isAvailable()) {
        const payload = {
          points: [
            {
              id: record.id,
              vector: record.vector ?? [],
              payload: {
                text: record.text,
                category: record.category,
                metadata: record.metadata,
                createdAt: record.createdAt,
              },
            },
          ],
        };

        const res = await fetch(`${this.qdrantUrl}/collections/${this.collectionName}/points`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        return res.ok;
      }
    } catch {
      // Falha silenciosa de rede com persistência em cache
    }

    return true;
  }

  /**
   * Busca itens relevantes na memória semântica por texto ou filtro de categoria.
   */
  public async search(
    queryText: string,
    limit = 5,
    category?: SemanticMemoryItem['category'],
  ): Promise<SemanticMemoryItem[]> {
    const results: SemanticMemoryItem[] = [];
    const lowerQuery = queryText.toLowerCase();

    for (const item of this.inMemoryCache.values()) {
      if (category && item.category !== category) continue;
      if (item.text.toLowerCase().includes(lowerQuery) || lowerQuery.includes(item.text.toLowerCase())) {
        results.push(item);
      }
    }

    return results.slice(0, limit);
  }

  /**
   * Remove um item da memória semântica.
   */
  public async delete(id: string): Promise<boolean> {
    this.inMemoryCache.delete(id);
    return true;
  }

  public clear(): void {
    this.inMemoryCache.clear();
  }

  public get size(): number {
    return this.inMemoryCache.size;
  }
}
