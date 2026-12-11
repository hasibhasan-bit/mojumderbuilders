/** Fallback pictures for the public site (files live in /public/images). A product's own image_url always wins. */

export function categoryImage(name: string): string | null {
  if (name.includes("খোয়া")) return "/images/p-khoa.jpg";
  if (name.includes("ব্লক")) return "/images/cat-block.jpg";
  if (name.includes("ইট")) return "/images/cat-brick.jpg";
  if (name.includes("বালু") || name.includes("বালি")) return "/images/cat-sand.jpg";
  if (name.includes("পাথর")) return "/images/cat-stone.jpg";
  if (name.includes("রড")) return "/images/cat-rod.jpg";
  if (name.includes("সিমেন্ট")) return "/images/cat-cement.jpg";
  return null;
}

export function productImage(p: { name_bn: string; category: string; brand?: string | null; image_url?: string | null }): string | null {
  if (p.image_url) return p.image_url;
  const n = `${p.name_bn} ${p.brand ?? ""}`;
  if (/BSRM/i.test(n)) return "/images/p-bsrm.jpg";
  if (n.includes("শাহ")) return "/images/p-shah-cement.jpg";
  if (n.includes("খোয়া")) return "/images/p-khoa.jpg";
  if (n.includes("সিলেট")) return "/images/p-sylhet-sand.jpg";
  if (n.includes("আস্তর") || n.includes("যমুনা")) return "/images/p-coarse-sand.jpg";
  if (/(১ নম্বর|১ম)/.test(n) && n.includes("ইট")) return "/images/p-brick1.jpg";
  return categoryImage(p.category);
}

/** Packaged goods (bags, branded rods) look better shown whole on white. */
export function isPackshot(src: string | null) {
  return !!src && /p-(bsrm|shah-cement)|cat-cement/.test(src);
}
