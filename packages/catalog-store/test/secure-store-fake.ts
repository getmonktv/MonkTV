// Test only: expo-secure-store 58.0.3 as documented. Its key rule is copied from build/SecureStore.js. The documented
// "roughly 2048 bytes" is a hard limit here, and each call runs on a later turn. It does not prove how a keystore behaves.
export class FakeSecureStore {
  entries = new Map<string, string>();
  /** Writes and deletes so far, and the one before which the process dies: then nothing works any more. */
  changes = 0;
  dieAt = Infinity;
  /** The options of every call. */
  readonly options: unknown[] = [];

  private async call(key: string, options: unknown, change: boolean): Promise<void> {
    this.options.push(options);
    await new Promise((r) => { setImmediate(r); });
    if (!/^[\w.-]+$/.test(key)) throw new Error('Invalid key provided to SecureStore.');
    if (change && this.changes < this.dieAt) this.changes++;
    if (this.changes >= this.dieAt) throw new Error('the process died');
  }
  async getItemAsync(key: string, options?: object): Promise<string | null> {
    await this.call(key, options, false);
    return this.entries.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string, options?: object): Promise<void> {
    if (Buffer.byteLength(value) > 2048) throw new Error('the value is too large');
    await this.call(key, options, true);
    this.entries.set(key, value);
  }
  async deleteItemAsync(key: string, options?: object): Promise<void> {
    await this.call(key, options, true);
    this.entries.delete(key);
  }
}
