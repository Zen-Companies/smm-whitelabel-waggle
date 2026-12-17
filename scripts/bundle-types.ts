import path from "node:path";
import ts from "typescript";

// Writes the types a file exports as one declaration file that needs nothing else: every type is
// spelled out, however many files or packages it comes from. Only what JSON can hold: `any`,
// `unknown`, a function, a class or a type that contains itself stops it, with the place.
//
// The same types always give the same text: TypeScript's own order of a union or of picked keys
// depends on what it happened to read first, so both are sorted here.

const F = ts.TypeFlags;

export function bundleTypes(file: string, options: ts.CompilerOptions): string {
  const program = ts.createProgram([file], { ...options, noEmit: true, incremental: false });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const root = source && checker.getSymbolAtLocation(source);
  if (!source || !root) throw new Error(`${file} can't be read, or exports nothing`);

  const exported = checker
    .getExportsOfModule(root)
    .map((s) => (s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s));
  const named = new Set(exported);

  /** `inside`: the types being written, to find one that contains itself. */
  function print(type: ts.Type, at: string, inside: ts.Type[], optional = false): string {
    const refuse = (why: string): never => {
      throw new Error(`${at}: ${why}`);
    };
    if (type.flags & F.Any) return refuse("the type is any (or couldn't be worked out)");
    if (type.flags & F.Unknown) return refuse("the type is unknown");
    if (type.flags & F.Never) return "never";
    if (type.flags & F.Null) return "null";
    if (type.flags & (F.Undefined | F.Void)) return "undefined";
    if (inside.length && type.aliasSymbol && named.has(type.aliasSymbol)) {
      const args = (type.aliasTypeArguments ?? []).map((t) => print(t, at, inside));
      return type.aliasSymbol.name + (args.length ? `<${args.join(", ")}>` : "");
    }
    if (type.isStringLiteral() || type.isNumberLiteral()) return JSON.stringify(type.value);
    if (type.flags & (F.String | F.Number | F.Boolean | F.BooleanLiteral | F.TemplateLiteral)) {
      return checker.typeToString(type);
    }
    if (type.flags & F.TypeParameter) return type.symbol.name;
    if (inside.includes(type)) return refuse("the type contains itself");
    const within = [...inside, type];
    if (type.isUnion()) {
      // `a?: X` is said without its own "| undefined".
      const sent = type.types.filter((t) => !(optional && t.flags & F.Undefined));
      const parts = sent.map((t) => print(t, at, within));
      const both = parts.includes("true") && parts.includes("false");
      const kept = both
        ? [...parts.filter((p) => p !== "true" && p !== "false"), "boolean"]
        : parts;
      return kept
        .toSorted()
        .map((p) => `(${p})`)
        .join(" | ");
    }
    if (checker.isTupleType(type)) {
      const { elementFlags } = (type as ts.TupleTypeReference).target;
      if (elementFlags.some((f) => f !== ts.ElementFlags.Required)) {
        return refuse("a list with optional or repeated places");
      }
      const items = checker.getTypeArguments(type as ts.TypeReference);
      return `[${items.map((t, i) => print(t, `${at}[${i}]`, within)).join(", ")}]`;
    }
    if (checker.isArrayType(type)) {
      const [item] = checker.getTypeArguments(type as ts.TypeReference);
      return `(${print(item, `${at}[]`, within)})[]`;
    }
    if (!(type.flags & (F.Object | F.Intersection))) {
      return refuse(`${checker.typeToString(type)} can't be sent as JSON`);
    }
    if (type.getCallSignatures().length || type.getConstructSignatures().length) {
      return refuse("a function");
    }
    if (type.isClass()) return refuse("a class");

    const lines = checker.getPropertiesOfType(type).map((property) => {
      const optional = (property.flags & ts.SymbolFlags.Optional) !== 0;
      const value = checker.getTypeOfSymbol(property);
      const text = print(value, `${at}.${property.name}`, within, optional);
      return `${JSON.stringify(property.name)}${optional ? "?" : ""}: ${text};`;
    });
    const indexes = checker
      .getIndexInfosOfType(type)
      .map(
        (info) =>
          `[key: ${checker.typeToString(info.keyType)}]: ${print(info.type, `${at}[key]`, within)};`,
      );
    return `{ ${[...indexes, ...lines.toSorted()].join(" ")} }`;
  }

  return exported
    .toSorted((a, b) => (a.name < b.name ? -1 : 1))
    .map((symbol) => {
      const declared = symbol.declarations?.find(ts.isTypeAliasDeclaration);
      if (!declared) throw new Error(`${symbol.name}: export it as a type`);
      const params = declared.typeParameters?.map((p) => p.getText()).join(", ");
      const text = print(checker.getDeclaredTypeOfSymbol(symbol), symbol.name, []);
      return `export type ${symbol.name}${params ? `<${params}>` : ""} = ${text};`;
    })
    .join("\n\n");
}

/** A tsconfig's compiler options. */
export function compilerOptions(configFile: string): ts.CompilerOptions {
  const { config, error } = ts.readConfigFile(configFile, ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  return ts.parseJsonConfigFileContent(config, ts.sys, path.dirname(configFile)).options;
}
