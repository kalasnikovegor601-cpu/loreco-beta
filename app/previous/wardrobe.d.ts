type Look = {
  brand: number;
  title: string;
  short: string;
  color: string;
  price: number;
  caption: string;
  photos: string[];
};
declare const collection: {
  brands: string[];
  feedOrder: number[];
  entries: Look[];
  posts: { frames: string[]; caption: string; items: number[] }[];
  ratios: Record<string, number>;
};
export default collection;
