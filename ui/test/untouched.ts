/**
 * Helpers for the one hard rule of Contra round 2: a post is never changed. Only `data-fedo-*` attributes on existing elements
 * may differ; no element of ours is ever inside a post.
 */
const OURS = /^FEDO-/;
/** The post as the page owns it: our data-fedo-* attributes taken out. Our elements must not be there at all. */
export function pageHtml(el: Element): string {
  const c = el.cloneNode(true) as Element;
  for (const x of [c, ...c.querySelectorAll("*")]) for (const a of [...x.attributes]) if (a.name.startsWith("data-fedo-")) x.removeAttribute(a.name);
  return c.outerHTML;
}
export const oursInside = (el: Element) => [...el.querySelectorAll("*")].filter((x) => OURS.test(x.tagName)).length;
