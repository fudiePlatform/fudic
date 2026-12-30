/** The products the search demo and the page of results look in. */

export const PRODUCTS = [
  { code: "SH-1", name: "Running shoes" },
  { code: "SH-2", name: "Hiking boots" },
  { code: "SH-3", name: "Red shoes" },
  { code: "BG-1", name: "Backpack" },
  { code: "BG-2", name: "Travel bag" },
  { code: "CL-1", name: "Rain jacket" },
  { code: "CL-2", name: "Wool socks" },
  { code: "AC-1", name: "Water bottle" },
];

/** The products whose name holds `text`. All of them when it is empty. */
export function matching(text: string) {
  const wanted = text.trim().toLowerCase();
  return PRODUCTS.filter(({ name }) => name.toLowerCase().includes(wanted));
}
