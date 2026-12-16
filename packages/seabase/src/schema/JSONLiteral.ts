/** Value of a JSON literal, the result of `JSON.parse()`. */
type JSONValue = boolean | number | string | null | readonly JSONValue[] | { readonly [key: string]: JSONValue };

/** JSON literal, a strict object with "@type" of "@json" and "@value" only, e.g. `{ "@type": "@json", "@value": {} }`. */
type JSONLiteral = {
  readonly '@type': '@json';
  readonly '@value': JSONValue;
};

export { type JSONLiteral, type JSONValue };
