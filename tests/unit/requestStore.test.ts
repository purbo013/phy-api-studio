import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useRequestStore } from "@/app/stores/requestStore";

describe("requestStore tab & URL sync behavior", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("creates, duplicates, closes, and restores tabs", () => {
    const store = useRequestStore();
    expect(store.tabs).toHaveLength(1);

    const firstId = store.tabs[0].tabId;
    store.tabs[0].name = "Get Users";
    store.duplicateTab(firstId);
    expect(store.tabs).toHaveLength(2);
    expect(store.tabs[1].name).toBe("Get Users (Copy)");

    const dupId = store.tabs[1].tabId;
    store.closeTab(dupId);
    expect(store.tabs).toHaveLength(1);
    expect(store.closedTabs).toHaveLength(1);

    store.restoreClosedTab();
    expect(store.tabs).toHaveLength(2);
    expect(store.tabs[1].name).toBe("Get Users (Copy)");
  });

  it("syncs query and path params bidirectionally with URL", () => {
    const store = useRequestStore();
    const tab = store.activeTab;

    store.updateUrl(tab, "https://api.example.com/users/:id?role=admin&active=true");
    expect(tab.pathParams.map((p) => p.key)).toEqual(["id"]);
    expect(tab.params).toHaveLength(2);
    expect(tab.params[0]).toMatchObject({ key: "role", value: "admin", enabled: true });

    tab.params[1].enabled = false;
    store.syncUrlFromParams(tab);
    expect(tab.url).toBe("https://api.example.com/users/:id?role=admin");
  });
});
