/** Tracks profile-switch requests so late async completions cannot override a newer choice. */
export class ProfileSwitchSequence {
  private generation = 0;

  public begin(): number {
    this.generation += 1;
    return this.generation;
  }

  public isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  public commitIfCurrent(generation: number, commit: () => void): boolean {
    if (!this.isCurrent(generation)) return false;
    commit();
    return true;
  }
}
