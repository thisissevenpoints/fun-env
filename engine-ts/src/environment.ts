import type { FunValue } from "./types.js";

export class Environment {
  private readonly values = new Map<string, FunValue>();

  constructor(readonly parent?: Environment) {}

  declare(name: string, value: FunValue): void {
    this.values.set(name.toLowerCase(), value);
  }

  hasOwn(name: string): boolean {
    return this.values.has(name.toLowerCase());
  }

  has(name: string): boolean {
    return this.values.has(name.toLowerCase()) || Boolean(this.parent?.has(name));
  }

  get(name: string): FunValue {
    if (this.values.has(name.toLowerCase())) return this.values.get(name.toLowerCase());
    if (this.parent) return this.parent.get(name);
    return undefined;
  }

  assign(name: string, value: FunValue): void {
    if (this.values.has(name.toLowerCase()) || !this.parent) {
      this.values.set(name.toLowerCase(), value);
      return;
    }
    this.parent.assign(name, value);
  }

  entries(): Array<[string, FunValue]> {
    return [...this.values.entries()];
  }
}
