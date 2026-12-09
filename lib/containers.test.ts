import { describe, expect, it } from "vitest";
import { cleanName, DEFAULT_STORE, filterWord, isContainer, parseContainerFilter, reopenTarget, unusedColor } from "./containers";

const boxes = [
    { cookieStoreId: "firefox-container-1", name: "Work" },
    { cookieStoreId: "firefox-container-2", name: "Workshop" },
    { cookieStoreId: "firefox-container-3", name: "Online Banking" },
];

describe("parseContainerFilter", () => {
    it("pulls out an @ word that names a container", () => {
        // Only the start of a name counts, so "@banking" is just text.
        expect(parseContainerFilter("@banking", boxes)).toEqual({ stores: null, rest: "@banking" });
        const named = parseContainerFilter("@online gmail", boxes);
        expect([...(named.stores ?? [])]).toEqual(["firefox-container-3"]);
        expect(named.rest).toBe("gmail");
    });

    it("prefers an exact name over names it starts", () => {
        expect([...(parseContainerFilter("@work", boxes).stores ?? [])]).toEqual(["firefox-container-1"]);
        expect([...(parseContainerFilter("@wor", boxes).stores ?? [])]).toEqual(["firefox-container-1", "firefox-container-2"]);
    });

    it("matches names with spaces written without them", () => {
        expect([...(parseContainerFilter("@onlinebanking", boxes).stores ?? [])]).toEqual(["firefox-container-3"]);
        expect(filterWord("Online Banking")).toBe("@onlinebanking");
    });

    it("@none means tabs outside any container", () => {
        expect([...(parseContainerFilter("@none docs", boxes).stores ?? [])]).toEqual([DEFAULT_STORE]);
    });

    it("leaves other @ words and email addresses alone", () => {
        expect(parseContainerFilter("@someone", boxes)).toEqual({ stores: null, rest: "@someone" });
        expect(parseContainerFilter("me@work.com", boxes)).toEqual({ stores: null, rest: "me@work.com" });
    });
});

describe("reopenTarget", () => {
    it("keeps web pages", () => {
        expect(reopenTarget("https://example.com/a")).toEqual({ ok: true, url: "https://example.com/a" });
    });

    it("turns new tab pages into a fresh new tab", () => {
        expect(reopenTarget("about:newtab")).toEqual({ ok: true });
        expect(reopenTarget("moz-extension://abc/newtab.html#x", "moz-extension://abc/newtab.html")).toEqual({ ok: true });
    });

    it("refuses pages extensions can't open", () => {
        expect(reopenTarget("about:config").ok).toBe(false);
        expect(reopenTarget("file:///home/me/a.pdf").ok).toBe(false);
        expect(reopenTarget("moz-extension://abc/options.html", "moz-extension://abc/newtab.html").ok).toBe(false);
    });
});

describe("helpers", () => {
    it("picks a colour nobody uses", () => {
        expect(unusedColor([{ color: "blue" }, { color: "turquoise" }])).toBe("green");
    });

    it("tidies names", () => {
        expect(cleanName("  My   Work  ")).toBe("My Work");
    });

    it("knows which stores are containers", () => {
        expect(isContainer("firefox-container-4")).toBe(true);
        expect(isContainer(DEFAULT_STORE)).toBe(false);
        expect(isContainer("firefox-private")).toBe(false);
        expect(isContainer(undefined)).toBe(false);
    });
});
