// Pure list-parameter helpers with no database access, so client components can import them.

export const CONTACT_PAGE_SIZES = [5, 10, 25, 50, 100] as const;
export const CONTACT_VIEWS = ["all", "mine", "active", "inactive", "archived"] as const;
export type ContactView = (typeof CONTACT_VIEWS)[number];

export const CONTACT_SORTS = ["name", "contactNumber", "designation", "createdAt"] as const;
export type ContactSort = (typeof CONTACT_SORTS)[number];

export type ContactListParams = {
  q: string;
  view: ContactView;
  page: number;
  pageSize: number;
  sort: ContactSort;
  dir: "asc" | "desc";
  ownerId: string | null;
  accountId: string | null;
};

/** Reads list parameters from a URL's query string, falling back to safe defaults for anything invalid. */
export function parseContactListParams(sp: URLSearchParams | Record<string, string | string[] | undefined>): ContactListParams {
  const get = (k: string) => {
    const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const view = (CONTACT_VIEWS as readonly string[]).includes(get("view")) ? (get("view") as ContactView) : "all";
  const sort = (CONTACT_SORTS as readonly string[]).includes(get("sort")) ? (get("sort") as ContactSort) : "name";
  const pageSizeRaw = Number(get("pageSize"));
  const pageSize = (CONTACT_PAGE_SIZES as readonly number[]).includes(pageSizeRaw) ? pageSizeRaw : 10;
  const page = Math.max(1, Math.floor(Number(get("page"))) || 1);
  return {
    q: get("q").trim().slice(0, 100),
    view,
    page,
    pageSize,
    sort,
    dir: get("dir") === "desc" ? "desc" : "asc",
    ownerId: get("ownerId") || null,
    accountId: get("accountId") || null,
  };
}
