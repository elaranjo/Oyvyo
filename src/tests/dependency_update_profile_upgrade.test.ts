import { afterEach, describe, expect, it } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { createProfileContext } from "../profiles/schemas";
import { ProfileStorageFactory } from "../profiles/storage_factory";
import { storeManifestRegistry } from "../profiles/store_manifest_registry";
import { HistoryStore, registerHistoryStoreManifest } from "../history/history_store";
import { HISTORY_STORE_KIND } from "../history/types";
import { SessionStore, registerSessionStoreManifests } from "../session/session_store";
import { RECENTLY_CLOSED_STORE_KIND, SESSION_STORE_KIND } from "../session/types";

const profileId = "upgrade-legacy-profile";
const now = 1_761_000_000_000;

describe("previous-version profile upgrade recovery", () => {
  let tempRoot = "";

  afterEach(() => {
    if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
    tempRoot = "";
    storeManifestRegistry.unlockForTesting();
  });

  it("preserves v1 session, recently closed tabs, and history across upgrade, restart, and backup restore", async () => {
    storeManifestRegistry.unlockForTesting();
    registerSessionStoreManifests();
    registerHistoryStoreManifest();

    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aether-dependency-upgrade-"));
    const activeBase = path.join(tempRoot, "active-profiles");
    const backupBase = path.join(tempRoot, "pre-upgrade-copy");
    const restoreBase = path.join(tempRoot, "restored-profiles");
    const profileContext = createProfileContext(
      {
        id: profileId,
        name: "Upgrade Fixture",
        status: "active",
        schemaVersion: 1,
        createdAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString()
      },
      "persist:upgrade-legacy-profile",
      true
    );
    const legacyProfileDir = path.join(activeBase, profileId);
    fs.mkdirSync(legacyProfileDir, { recursive: true });

    const writeLegacyStore = (kind: string, data: unknown) => {
      fs.writeFileSync(
        path.join(legacyProfileDir, `${kind}.json`),
        JSON.stringify(
          {
            schemaVersion: 1,
            kind,
            profileId,
            updatedAt: new Date(now).toISOString(),
            data
          },
          null,
          2
        )
      );
    };

    // These v1 envelopes match the session/history store schemas in the prior checkout.
    writeLegacyStore(SESSION_STORE_KIND, {
      schemaVersion: 1,
      profileId,
      timestamp: now,
      cleanExit: true,
      windows: [
        {
          id: "legacy-window",
          activeTabIndex: 1,
          tabs: [
            { id: "legacy-tab-one", url: "https://one.example/path", title: "One" },
            { id: "legacy-tab-two", url: "https://two.example/path", title: "Two", pinned: true }
          ]
        }
      ]
    });
    writeLegacyStore(RECENTLY_CLOSED_STORE_KIND, {
      schemaVersion: 1,
      profileId,
      maxEntries: 20,
      tabs: [
        {
          id: "legacy-closed-tab",
          url: "https://closed.example/path",
          title: "Closed before upgrade",
          closedAt: now - 1_000
        }
      ]
    });
    writeLegacyStore(HISTORY_STORE_KIND, {
      schemaVersion: 1,
      profileId,
      lastUpdated: now,
      visits: {
        "https://one.example/path": {
          id: "legacy-history-one",
          url: "https://one.example/path",
          title: "One",
          firstVisitTime: now - 10_000,
          lastVisitTime: now - 1_000,
          visitCount: 2,
          transition: "link",
          origin: "https://one.example"
        },
        "https://two.example/path": {
          id: "legacy-history-two",
          url: "https://two.example/path",
          title: "Two",
          firstVisitTime: now - 20_000,
          lastVisitTime: now - 2_000,
          visitCount: 1,
          transition: "typed",
          origin: "https://two.example"
        }
      }
    });
    fs.cpSync(legacyProfileDir, path.join(backupBase, profileId), { recursive: true });

    const assertProfileData = async (factory: ProfileStorageFactory) => {
      const session = new SessionStore({ storageFactory: factory, profileContext });
      const history = new HistoryStore({ storageFactory: factory, profileContext });
      await session.initialize();
      await history.initialize();
      const snapshot = await session.getLatestSnapshot();
      const visits = history.query({ limit: 10 });
      expect(snapshot?.windows).toHaveLength(1);
      expect(snapshot?.windows[0].tabs.map((tab) => tab.id)).toEqual([
        "legacy-tab-one",
        "legacy-tab-two"
      ]);
      expect(snapshot?.windows[0].tabs[1]).toMatchObject({ pinned: true, muted: false });
      expect(session.getRecentlyClosedTabs().map((tab) => tab.id)).toEqual(["legacy-closed-tab"]);
      expect(visits.totalCount).toBe(2);
      expect(visits.items.reduce((sum, visit) => sum + visit.visitCount, 0)).toBe(3);
      session.close();
      history.close();
    };

    await assertProfileData(new ProfileStorageFactory({ baseDir: activeBase }));
    expect(
      JSON.parse(fs.readFileSync(path.join(legacyProfileDir, `${SESSION_STORE_KIND}.json`), "utf8"))
        .schemaVersion
    ).toBe(2);

    await assertProfileData(new ProfileStorageFactory({ baseDir: activeBase }));

    fs.cpSync(path.join(backupBase, profileId), path.join(restoreBase, profileId), {
      recursive: true
    });
    await assertProfileData(new ProfileStorageFactory({ baseDir: restoreBase }));
  });
});
