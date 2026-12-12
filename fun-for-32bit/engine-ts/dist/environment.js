export class Environment {
    parent;
    values = new Map();
    constructor(parent) {
        this.parent = parent;
    }
    declare(name, value) {
        this.values.set(name.toLowerCase(), value);
    }
    hasOwn(name) {
        return this.values.has(name.toLowerCase());
    }
    has(name) {
        return this.values.has(name.toLowerCase()) || Boolean(this.parent?.has(name));
    }
    get(name) {
        if (this.values.has(name.toLowerCase()))
            return this.values.get(name.toLowerCase());
        if (this.parent)
            return this.parent.get(name);
        return undefined;
    }
    assign(name, value) {
        if (this.values.has(name.toLowerCase()) || !this.parent) {
            this.values.set(name.toLowerCase(), value);
            return;
        }
        this.parent.assign(name, value);
    }
    entries() {
        return [...this.values.entries()];
    }
}
