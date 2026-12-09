import type { ContainerInfo, ContainerReply, ContainerRequest } from "./containers";
import { cleanName, DEFAULT_STORE, isContainer, reopenTarget } from "./containers";

/** Firefox's contextualIdentities API. Not in the shared browser types, which follow Chrome. */
interface Identities {
    query(details: { name?: string }): Promise<ContainerInfo[]>;
    get(cookieStoreId: string): Promise<ContainerInfo>;
    create(details: { name: string; color: string; icon: string }): Promise<ContainerInfo>;
    update(cookieStoreId: string, details: { name?: string; color?: string; icon?: string }): Promise<ContainerInfo>;
    remove(cookieStoreId: string): Promise<ContainerInfo>;
}

/** Tab fields Firefox has and the shared types don't. */
type FirefoxTab = Browser.tabs.Tab & { cookieStoreId?: string };

const NEWTAB_PAGE = "/newtab.html";

function identities(): Identities | undefined {
    return (browser as unknown as { contextualIdentities?: Identities }).contextualIdentities;
}

function plural(n: number, word: string): string {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function pick(c: ContainerInfo): ContainerInfo {
    return { cookieStoreId: c.cookieStoreId, name: c.name, color: c.color, colorCode: c.colorCode, icon: c.icon };
}

/** Every container, in the order Firefox lists them. Empty when containers are off or unsupported. */
export async function listContainers(): Promise<ContainerInfo[]> {
    const api = identities();
    if (!api) {
        return [];
    }
    try {
        return (await api.query({})).map(pick);
    } catch {
        // Containers are turned off in this profile.
        return [];
    }
}

async function nameOf(cookieStoreId: string): Promise<string> {
    if (!isContainer(cookieStoreId)) {
        return "no container";
    }
    try {
        return (await identities()?.get(cookieStoreId))?.name ?? "that container";
    } catch {
        return "that container";
    }
}

/**
 * Runs one container request from the overlay. `originTabId` is the tab the overlay is open in:
 * bulk closing leaves it alone, like every other bulk close.
 */
export async function handleContainerRequest(req: ContainerRequest, originTabId: number | undefined): Promise<ContainerReply> {
    const api = identities();
    if (!api) {
        return { success: false, message: "This browser has no containers" };
    }

    switch (req.op) {
        case "list":
            return { success: true, containers: await listContainers() };

        case "create": {
            const name = cleanName(req.name);
            if (!name) {
                return { success: false, message: "Type a name for the container" };
            }
            const made = await api.create({ name, color: req.color, icon: req.icon ?? "circle" });
            return { success: true, message: `✓ Made the ${made.name} container`, containers: await listContainers() };
        }

        case "update": {
            const changes: { name?: string; color?: string; icon?: string } = {};
            if (req.name !== undefined) {
                const name = cleanName(req.name);
                if (!name) {
                    return { success: false, message: "Type a name for the container" };
                }
                changes.name = name;
            }
            if (req.color !== undefined) {
                changes.color = req.color;
            }
            if (req.icon !== undefined) {
                changes.icon = req.icon;
            }
            const updated = await api.update(req.cookieStoreId, changes);
            const what =
                changes.name !== undefined ? `Renamed it ${updated.name}` : changes.color !== undefined ? `${updated.name} is ${updated.color} now` : "Updated";
            return { success: true, message: `✓ ${what}`, containers: await listContainers() };
        }

        case "remove": {
            const all = (await browser.tabs.query({})) as FirefoxTab[];
            const inside = all.filter((t) => t.cookieStoreId === req.cookieStoreId).length;
            // Firefox closes the container's tabs along with it.
            const gone = await api.remove(req.cookieStoreId);
            const closed = inside > 0 ? ` and closed ${plural(inside, "tab")}` : "";
            return { success: true, message: `✓ Deleted ${gone.name}${closed}`, containers: await listContainers() };
        }

        case "open": {
            const target = reopenTarget(req.url, browser.runtime.getURL(NEWTAB_PAGE));
            if (!target.ok) {
                return { success: false, message: "Firefox doesn't let extensions open that page" };
            }
            const tab = await browser.tabs.create({ url: target.url, cookieStoreId: req.cookieStoreId, active: true } as Browser.tabs.CreateProperties);
            if (tab.windowId !== undefined) {
                await browser.windows.update(tab.windowId, { focused: true });
            }
            return { success: true };
        }

        case "reopen": {
            const tab = (await browser.tabs.get(req.tabId)) as FirefoxTab;
            const from = tab.cookieStoreId ?? DEFAULT_STORE;
            if (tab.incognito) {
                return { success: false, message: "Private tabs can't go in a container" };
            }
            if (from === req.cookieStoreId) {
                return { success: true, message: `Already in ${await nameOf(from)}` };
            }
            const target = reopenTarget(tab.url, browser.runtime.getURL(NEWTAB_PAGE));
            if (!target.ok) {
                return { success: false, message: "Firefox doesn't let extensions reopen this page" };
            }
            // Same window, right next to the old one, so it looks like the tab changed in place.
            await browser.tabs.create({
                url: target.url,
                cookieStoreId: req.cookieStoreId,
                windowId: tab.windowId,
                index: tab.index + 1,
                pinned: tab.pinned,
                active: tab.active,
            } as Browser.tabs.CreateProperties);
            await browser.tabs.remove(req.tabId);
            return { success: true, message: `✓ Reopened in ${await nameOf(req.cookieStoreId)}` };
        }

        case "close-tabs": {
            const all = (await browser.tabs.query({})) as FirefoxTab[];
            const ids = all
                .filter((t) => t.cookieStoreId === req.cookieStoreId && !t.pinned && t.id !== undefined && t.id !== originTabId)
                .map((t) => t.id as number);
            if (ids.length === 0) {
                return { success: true, message: "No tabs to close" };
            }
            await browser.tabs.remove(ids);
            return { success: true, message: `✓ Closed ${plural(ids.length, "tab")}` };
        }

        default:
            return { success: false, message: "Unknown container request" };
    }
}
