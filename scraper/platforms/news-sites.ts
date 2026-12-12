/**
 * Site adapters for news sites: the class names of a site's own units (teaser cards, article header, advertising labels).
 * One entry per VERIFIED host. The host list the build registers is `news-hosts.json`; keep the two in step.
 */
export interface NewsSite {
  host: RegExp;
  /** one teaser card on a front or section page */
  card?: string;
  kicker?: string;
  headline?: string;
  lead?: string;
  /** the advertising label of a teaser card ("Sponsored") */
  cardLabel?: string;
  /** the headline of an article page: where it exists the page is an article, however short, and never a listing */
  articleHeadline?: string;
  /** the label above an article's headline ("Advertorial", "Comment") */
  articleLabel?: string;
  /** where an article states affiliate or commercial content */
  disclaimer?: string;
  standfirst?: string;
  /** address of a reduced copy of a picture on the site's own image host */
  smallImage?(url: URL): string;
}

export const NEWS_SITES: NewsSite[] = [{
  // Measured logged out, before cookie acceptance. The page after acceptance and member-only articles are UNVERIFIED.
  host: /^www\.thesun\.co\.uk$/,
  card: "div.story",
  kicker: ".story__kicker",
  headline: ".story__headline",
  lead: ".story__lead",
  cardLabel: ".story__slug",
  articleHeadline: "header.article-header h1",
  articleLabel: "header.article-header > .text-slug",
  disclaimer: ".article-header__subdeck",
  standfirst: ".article-header__subdeck",
  smallImage: (u) => `${u.origin}${u.pathname}?w=512&quality=75&strip=all`,
}];

export function newsSiteFor(hostname: string): NewsSite | undefined {
  return NEWS_SITES.find((site) => site.host.test(hostname));
}
