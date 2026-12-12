export class FunError extends Error {
    kind;
    loc;
    constructor(kind, message, loc, options) {
        super(message, options);
        this.name = kind === "parse" ? "FunParseError" : "FunRuntimeError";
        this.kind = kind;
        this.loc = loc;
    }
}
export class ReturnSignal {
    value;
    constructor(value) {
        this.value = value;
    }
}
export class ExitSignal {
}
export class NextSignal {
}
