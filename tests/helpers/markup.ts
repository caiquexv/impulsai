import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

export function render<P extends object>(type: FunctionComponent<P>, props: P): string {
  return renderToStaticMarkup(createElement(type, props));
}

/** Atributos do primeiro <button> cujo texto visível contém `text`, independentemente da ordem dos atributos. */
export function buttonAttributes(markup: string, text: string): string {
  for (const [, attributes, inner] of markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    if (inner.replace(/<[^>]+>/g, "").includes(text)) return attributes;
  }
  throw new Error(`Botão não encontrado: ${text}`);
}

export function isDisabled(markup: string, text: string): boolean {
  return /\sdisabled=""/.test(buttonAttributes(markup, text));
}
