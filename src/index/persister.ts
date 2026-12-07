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

    /** Drop every cache, awaiting only this vault's. */
    private async dropAll(): Promise<void> {
        const own = LocalStorageCache.DB_PREFIX + this.appId;
        await localforage.dropInstance({ name: own }); // must finish before open()
        this.dropAllExcept(new Set([own])); // also deletes the legacy "primary" cache
    }

    /** Delete every cache not in `skip`, without waiting for the deletions to finish. */
    private dropAllExcept(skip: Set<string>): void {
        if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return;

        indexedDB
            .databases()
            .then((dbs) => {
                for (const { name } of dbs) {
                    if (!name?.startsWith(LocalStorageCache.DB_PREFIX) || skip.has(name)) continue;

                    const request = indexedDB.deleteDatabase(name);
                    request.onerror = () =>
                        console.warn(`Datacore: unable to delete cache database '${name}'.`, request.error);
                }
            })
            .catch((ex) => console.warn("Datacore: unable to list cache databases for cleanup.", ex));
    }

    /** Drop every cache and re-create this vault's. */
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
