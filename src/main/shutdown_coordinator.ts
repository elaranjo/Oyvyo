/** Shares one durable shutdown operation across Electron lifecycle callbacks. */
export class ShutdownCoordinator {
  private pending: Promise<void> | null = null;
  private didComplete = false;

  public get completed(): boolean {
    return this.didComplete;
  }

  public run(shutdown: () => Promise<void>): Promise<void> {
    if (this.didComplete) return Promise.resolve();
    if (this.pending) return this.pending;

    const operation = shutdown().then(() => {
      this.didComplete = true;
    }).catch((error) => {
      this.pending = null;
      throw error;
    });
    this.pending = operation;
    return operation;
  }
}
