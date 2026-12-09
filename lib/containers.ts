/**
 * Firefox containers (contextual identities). Shared by the overlay and the background script,
 * so both agree on the message names and on what a container looks like.
 */

export const CONTAINERS_MESSAGE = "containers";

/** The cookie store of tabs that aren't in any container. */
export const DEFAULT_STORE = "firefox-default";

export interface ContainerInfo {
    cookieStoreId: string;
    name: string;
    /** Firefox's colour name, e.g. "blue". */
    color: string;
    /** The colour as CSS, e.g. "#37adff". */
    colorCode: string;
    icon: string;
}

/** The colours Firefox accepts, in the order its own container settings list them. */
export const CONTAINER_COLORS = ["blue", "turquoise", "green", "yellow", "orange", "red", "pink", "purple", "toolbar"] as const;
export type ContainerColor = (typeof CONTAINER_COLORS)[number];

/** CSS for each colour, matching Firefox's own, for rows drawn before Firefox has told us the colorCode. */
export const COLOR_CODES: Record<ContainerColor, string> = {
    blue: "#37adff",
    turquoise: "#00c79a",
    green: "#51cd00",
    yellow: "#ffcb00",
    orange: "#ff9f00",
    red: "#ff613d",
    pink: "#ff4bda",
    purple: "#af51f5",
    toolbar: "#8f8f9d",
};

export const CONTAINER_ICONS = [
    "fingerprint",
    "briefcase",
    "dollar",
    "cart",
    "vacation",
    "gift",
    "food",
    "fruit",
    "pet",
    "tree",
    "chill",
    "circle",
    "fence",
] as const;

export const MAX_NAME_LENGTH = 64;

export type ContainerRequest =
    | { op: "list" }
    | { op: "create"; name: string; color: string; icon?: string }
    | { op: "update"; cookieStoreId: string; name?: string; color?: string; icon?: string }
    | { op: "remove"; cookieStoreId: string }
    /** A new tab in a container. No url means a new tab page. */
    | { op: "open"; cookieStoreId: string; url?: string }
    /** Closes the tab and opens the same page in the same place, in another container. */
    | { op: "reopen"; tabId: number; cookieStoreId: string }
    | { op: "close-tabs"; cookieStoreId: string };

export interface ContainerReply {
    success: boolean;
    message?: string;
    containers?: ContainerInfo[];
}

export function isContainer(cookieStoreId: string | undefined): boolean {
    return !!cookieStoreId && cookieStoreId !== DEFAULT_STORE && cookieStoreId !== "firefox-private";
}

export function cleanName(name: string): string {
    return name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH);
}

/** The first colour no container uses yet, so a new one stands out. Blue when every colour is taken. */
export function unusedColor(containers: Pick<ContainerInfo, "color">[]): ContainerColor {
    const used = new Set(containers.map((c) => c.color));
    return CONTAINER_COLORS.find((c) => !used.has(c)) ?? "blue";
}

function squash(text: string): string {
    return text.toLowerCase().replace(/\s+/g, "");
}

/**
 * Pulls `@name` words out of a tab search. `@work gmail` lists Gmail tabs in the Work container,
 * `@none` lists tabs outside any container. A word only counts when it names a container (or the
 * start of one), so a pasted email address is left alone. Several `@` words widen the filter.
 */
export function parseContainerFilter(query: string, containers: Pick<ContainerInfo, "cookieStoreId" | "name">[]): { stores: Set<string> | null; rest: string } {
    const stores = new Set<string>();
    let found = false;
    const kept: string[] = [];
    for (const word of query.split(/\s+/)) {
        const m = word.match(/^@(.+)$/);
        if (!m) {
            if (word) {
                kept.push(word);
            }
            continue;
        }
        const wanted = squash(m[1] as string);
        if (wanted === "none" || wanted === "default") {
            stores.add(DEFAULT_STORE);
            found = true;
            continue;
        }
        // An exact name wins over names it is merely the start of: "@work" shouldn't pull in "Workshop".
        const exact = containers.filter((c) => squash(c.name) === wanted);
        const matches = exact.length > 0 ? exact : containers.filter((c) => squash(c.name).startsWith(wanted));
        if (matches.length === 0) {
            kept.push(word);
            continue;
        }
        for (const c of matches) {
            stores.add(c.cookieStoreId);
        }
        found = true;
    }
    return { stores: found ? stores : null, rest: kept.join(" ") };
}

/** The `@word` that filters a search to this container: its name without spaces. */
export function filterWord(name: string): string {
    return `@${squash(name)}`;
}

/** Pages Firefox opens as a blank new tab. Reopening one in a container means opening a new tab there. */
const BLANK_PAGES = ["about:newtab", "about:home", "about:blank", "about:privatebrowsing"];

/**
 * What to load when a tab is reopened in another container. `url: undefined` opens a new tab page.
 * Extensions can't open about:, file: or similar pages, so those can't move.
 */
export function reopenTarget(url: string | undefined, ownNewTab?: string): { ok: true; url?: string } | { ok: false } {
    if (!url || BLANK_PAGES.some((p) => url.startsWith(p))) {
        return { ok: true };
    }
    if (ownNewTab && url.split(/[?#]/)[0] === ownNewTab) {
        return { ok: true };
    }
    if (/^(https?|ftp):/i.test(url)) {
        return { ok: true, url };
    }
    return { ok: false };
}
