import localforage from "localforage";

/** A piece of data that has been cached for a specific version and time. */
export interface Cached<T> {
    /** The version of the plugin that the data was written to cache with. */
    version: string;
    /** The UNIX epoch time in milliseconds that the data was written to cache. */
    time: number;
    /** The data that was cached. */
    data: T;
}

/** Simpler wrapper for a file-backed cache for arbitrary metadata. */
export class LocalStorageCache {
    /** Prefix of every IndexedDB database the Datacore cache creates. */
    private static readonly DB_PREFIX = "datacore/cache/";

    public persister: LocalForage;

    public constructor(public appId: string, public version: string) {
        this.persister = this.open();
    }

    /** Open (creating if needed) the cache database for this vault. */
    private open(): LocalForage {
        return localforage.createInstance({
            name: LocalStorageCache.DB_PREFIX + this.appId,
            driver: [localforage.INDEXEDDB],
            description: "Cache metadata about files and sections in the datacore index.",
        });
    }

    /**
     * Drop every Datacore cache database on this device: the caches of all vaults (including ones that no
     * longer exist) and the legacy cache that was shared by all vaults. Where the browser cannot list
     * databases, only this vault's cache and the legacy shared cache are dropped.
     */
    private async dropAll(): Promise<void> {
        const names = new Set([LocalStorageCache.DB_PREFIX + this.appId, LocalStorageCache.DB_PREFIX + "primary"]);

        if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
            try {
                for (const db of await indexedDB.databases()) {
                    if (db.name?.startsWith(LocalStorageCache.DB_PREFIX)) names.add(db.name);
                }
            } catch (ex) {
                console.warn("Datacore: unable to list cache databases; dropping only known caches.", ex);
            }
        }

        for (const name of names) await localforage.dropInstance({ name });
    }

    /** Drop every Datacore cache database (see `dropAll`) and re-create a fresh cache for this vault. */
    public async recreate() {
        await this.dropAll();
        this.persister = this.open();
    }

    /** Load file metadata by path. */
    public async loadFile(path: string): Promise<Cached<Partial<unknown>> | null | undefined> {
        const raw = await this.persister.getItem(this.fileKey(path));
        return raw as unknown as Cached<Partial<unknown>>;
    }

    /** Store file metadata by path. */
    public async storeFile(path: string, data: Partial<unknown>): Promise<void> {
        await this.persister.setItem(this.fileKey(path), {
            version: this.version,
            time: Date.now(),
            data: data,
        });
    }

    /** Drop old file keys that no longer exist. */
    public async synchronize(existing: string[] | Set<string>): Promise<Set<string>> {
        let keys = new Set(await this.allFiles());
        for (let exist of existing) keys.delete(exist);

        // Any keys remaining after deleting existing keys are non-existent keys that should be cleared from cache.
        for (let key of keys) await this.persister.removeItem(this.fileKey(key));

        return keys;
    }

    /** Obtain a list of all metadata keys. */
    public async allKeys(): Promise<string[]> {
        return this.persister.keys();
    }

    /** Obtain a list of all persisted files. */
    public async allFiles(): Promise<string[]> {
        let keys = await this.allKeys();
        return keys.filter((k) => k.startsWith("file:")).map((k) => k.substring(5));
    }

    /** Get a unique key for a given file path. */
    public fileKey(path: string): string {
        return "file:" + path;
    }
}
