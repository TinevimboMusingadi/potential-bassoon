/** Shared by the /search server page and the client SearchForm (values can't cross a "use client" boundary). */
export const SORTS = [
  { value: "relevance", label: "Best match" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "rating", label: "Top rated" },
] as const;
