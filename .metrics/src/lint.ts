import type { ESLint, Linter, Rule } from "eslint";
import sonarjs from "eslint-plugin-sonarjs";
import tseslint from "typescript-eslint";

/** The rule that says each function's name and how many parameters it has; `src/functions.ts` joins its reports to the other rules'. */
export const SHAPE_RULE = "metrics/function-shape";
export const ANONYMOUS = "(anonymous)";

/** What the shape rule says of one function, as its message: the number of parameters, a space, the name. */
export const readShape = (message: string): { name: string; params: number } => {
  const space = message.indexOf(" ");
  return { name: message.slice(space + 1), params: Number(message.slice(0, space)) };
};

interface Key {
  type: string;
  name?: string;
  value?: unknown;
}

/** What a function's parent may hold of it: a class member or a property by its key, a binding or an assignment by its target. */
interface Holder {
  type: string;
  key?: Key;
  computed?: boolean;
  value?: unknown;
  id?: Key | null;
  init?: unknown;
  left?: Key & { property?: Key; computed?: boolean };
  right?: unknown;
  method?: boolean;
  kind?: string;
}

const holderOf = (node: Rule.Node): Holder => node.parent as unknown as Holder;

/**
 * True for a method or an accessor written as one (`grow() {}`, `get size() {}`): the lint rules report such a function
 * at the member that holds it, from its key on, not at the function. The same test as in ESLint's `max-lines-per-function`.
 */
const isEmbedded = (node: Rule.Node): boolean => {
  const holder = holderOf(node);
  if (holder.value !== node) return false;
  if (holder.type === "MethodDefinition") return true;
  return holder.type === "Property" && (holder.method === true || holder.kind === "get" || holder.kind === "set");
};

const keyName = (key: Key, computed: boolean, text: string): string => {
  if (computed) return `[${text}]`;
  if (key.type === "PrivateIdentifier") return `#${key.name ?? ""}`;
  if (key.type === "Identifier") return key.name ?? ANONYMOUS;
  return String(key.value);
};

/**
 * A function's name, read from the syntax tree: its own, or that of the class member, the property, the binding, the
 * assignment target or the parameter it is the value of. A function handed to a call or returned has none.
 */
const nameOf = (node: Rule.Node, textOf: (key: Key) => string): string => {
  const own = (node as unknown as { id?: Key | null }).id;
  if (own?.name !== undefined) return own.name;
  const holder = holderOf(node);
  if (holder.key !== undefined && holder.value === node) return keyName(holder.key, holder.computed === true, textOf(holder.key));
  if (holder.type === "VariableDeclarator" && holder.init === node && holder.id?.type === "Identifier") return holder.id.name ?? ANONYMOUS;
  if ((holder.type === "AssignmentExpression" || holder.type === "AssignmentPattern") && holder.right === node && holder.left !== undefined) {
    const { left } = holder;
    if (left.type === "Identifier") return left.name ?? ANONYMOUS;
    if (left.type === "MemberExpression" && left.property !== undefined) return keyName(left.property, left.computed === true, textOf(left.property));
  }
  return ANONYMOUS;
};

interface Parameter {
  type: string;
  name?: string;
  typeAnnotation?: { typeAnnotation?: { type: string } };
}

/**
 * How many parameters a function declares, as ESLint's `max-params` counts them: a `this: void` annotation is none.
 * Read from the function itself: `max-params` also reports function types, which are no functions.
 */
const paramsOf = (node: Rule.Node): number => {
  const params = (node as unknown as { params: Parameter[] }).params;
  const [first] = params;
  const voidThis = first?.type === "Identifier" && first.name === "this" && first.typeAnnotation?.typeAnnotation?.type === "TSVoidKeyword";
  return params.length - (voidThis ? 1 : 0);
};

const functionShape: Rule.RuleModule = {
  meta: { type: "suggestion", schema: [], messages: { shape: "{{params}} {{name}}" } },
  create(context) {
    const textOf = (key: Key): string => context.sourceCode.getText(key as unknown as Rule.Node);
    const report = (node: Rule.Node): void => {
      context.report({
        node: (isEmbedded(node) ? node.parent : null) ?? node,
        messageId: "shape",
        data: { name: nameOf(node, textOf), params: String(paramsOf(node)) },
      });
    };
    return { FunctionDeclaration: report, FunctionExpression: report, ArrowFunctionExpression: report };
  },
};

/**
 * The metrics' lint config, for files of the given extensions, not the repository's own. Every threshold is 0, so each
 * rule reports each function with its value; `src/functions.ts` reads the values out of the reports. Inline
 * `eslint-disable` comments are not honoured: a suppressed function is measured like any other. The parser reads JSX
 * in a `.tsx` file, by its extension.
 */
export const lintConfig = (extensions: readonly string[]): Linter.Config[] => [
  {
    files: extensions.map((extension) => `**/*${extension}`),
    languageOptions: { parser: tseslint.parser as Linter.Parser, ecmaVersion: 2022, sourceType: "module" },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "off" },
    plugins: {
      sonarjs: sonarjs as unknown as ESLint.Plugin,
      "@typescript-eslint": tseslint.plugin as unknown as ESLint.Plugin,
      metrics: { rules: { "function-shape": functionShape } },
    },
    rules: {
      "max-lines": ["error", { max: 0, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["error", { max: 0, skipBlankLines: true, skipComments: true, IIFEs: true }],
      complexity: ["error", { max: 0 }],
      "max-depth": ["error", { max: 0 }],
      "sonarjs/cognitive-complexity": ["error", 0],
      "@typescript-eslint/no-explicit-any": "error",
      [SHAPE_RULE]: "error",
    },
  },
];
