(function () {
  const DB_NAME = "liusheng-local-media-files";
  const DB_VERSION = 1;
  const STORE_HANDLES = "handles";

  function normalizeLocalMediaFileUrl(rawUrl = "") {
    try {
      const url = new URL(String(rawUrl || "").trim());
      return url.protocol === "file:" ? url.href : "";
    } catch {
      return "";
    }
  }

  function localMediaFileNameFromUrl(rawUrl = "") {
    try {
      const url = new URL(String(rawUrl || ""));
      const parts = String(url.pathname || "").split("/").filter(Boolean);
      const encoded = parts[parts.length - 1] || "";
      return decodeURIComponent(encoded);
    } catch {
      return "";
    }
  }

  function normalizeName(name = "") {
    return String(name || "").trim().normalize("NFC");
  }

  function namesLookCompatible(expected = "", actual = "") {
    const expectedName = normalizeName(expected);
    const actualName = normalizeName(actual);
    return !expectedName || !actualName || expectedName === actualName;
  }

  function requestToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("IndexedDB request failed."));
    });
  }

  function openDb() {
    if (!globalThis.indexedDB) {
      return Promise.reject(new Error("Trình duyệt hiện tại không hỗ trợ lưu quyền file cục bộ."));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES, { keyPath: "key" });
      }
    };
    return requestToPromise(request);
  }

  async function withStore(mode, action) {
    const db = await openDb();
    try {
      const tx = db.transaction(STORE_HANDLES, mode);
      const store = tx.objectStore(STORE_HANDLES);
      const result = await action(store);
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted."));
        tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed."));
      });
      return result;
    } finally {
      db.close();
    }
  }

  function keyForSource(sourceUrl = "") {
    return normalizeLocalMediaFileUrl(sourceUrl) || String(sourceUrl || "").trim();
  }

  async function putStoredLocalMediaFileHandle(sourceUrl, handle, file = null) {
    const key = keyForSource(sourceUrl);
    if (!key) {
      throw new Error("Nguồn file media cục bộ không hợp lệ.");
    }
    const mediaFile = file || await handle.getFile();
    const entry = {
      key,
      sourceUrl: normalizeLocalMediaFileUrl(sourceUrl),
      handle,
      name: mediaFile?.name || "",
      size: Number(mediaFile?.size || 0) || 0,
      lastModified: Number(mediaFile?.lastModified || 0) || 0,
      updatedAt: Date.now()
    };
    await withStore("readwrite", store => requestToPromise(store.put(entry)));
    return entry;
  }

  async function getStoredLocalMediaFileEntry(keyOrSourceUrl = "") {
    const key = keyForSource(keyOrSourceUrl);
    if (!key) {
      return null;
    }
    return withStore("readonly", store => requestToPromise(store.get(key)));
  }

  async function ensureReadPermission(handle, options = {}) {
    if (!handle) {
      return "denied";
    }
    const permissionOptions = { mode: "read" };
    let permission = "granted";
    if (typeof handle.queryPermission === "function") {
      permission = await handle.queryPermission(permissionOptions).catch(() => "prompt");
    }
    if (permission !== "granted" && options.request && typeof handle.requestPermission === "function") {
      permission = await handle.requestPermission(permissionOptions).catch(() => permission);
    }
    return permission;
  }

  async function getStoredLocalMediaFile(keyOrSourceUrl = "") {
    const entry = await getStoredLocalMediaFileEntry(keyOrSourceUrl);
    if (!entry?.handle) {
      throw new Error("File media cục bộ chưa được cấp quyền; hãy bấm trích xuất lại và chọn file hiện tại.");
    }
    const permission = await ensureReadPermission(entry.handle);
    if (permission !== "granted") {
      throw new Error("Quyền đọc file media cục bộ đã hết hiệu lực; hãy bấm trích xuất lại và chọn lại file.");
    }
    const file = await entry.handle.getFile();
    return {
      key: entry.key,
      entry,
      file
    };
  }

  async function pickLocalMediaFileForSource(sourceUrl = "") {
    if (typeof showOpenFilePicker !== "function") {
      throw new Error("Chrome hiện tại không hỗ trợ cấp quyền file cục bộ; không đọc ổn định video file:// được.");
    }
    const expectedName = localMediaFileNameFromUrl(sourceUrl);
    let handles;
    try {
      handles = await showOpenFilePicker({
        multiple: false,
        excludeAcceptAllOption: false
      });
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new Error("Đã huỷ chọn file media cục bộ.");
      }
      throw error;
    }
    const handle = handles?.[0];
    if (!handle) {
      throw new Error("Chưa chọn file media cục bộ.");
    }
    const permission = await ensureReadPermission(handle, { request: true });
    if (permission !== "granted") {
      throw new Error("Chưa có quyền đọc file media cục bộ.");
    }
    const file = await handle.getFile();
    if (!namesLookCompatible(expectedName, file.name)) {
      throw new Error(`Hãy chọn đúng file cục bộ đang phát: ${expectedName || file.name}`);
    }
    const entry = await putStoredLocalMediaFileHandle(sourceUrl, handle, file);
    return {
      key: entry.key,
      name: entry.name,
      size: entry.size,
      lastModified: entry.lastModified
    };
  }

  globalThis.FuguangLocalMediaFiles = {
    normalizeLocalMediaFileUrl,
    localMediaFileNameFromUrl,
    namesLookCompatible,
    pickLocalMediaFileForSource,
    getStoredLocalMediaFile,
    getStoredLocalMediaFileEntry,
    putStoredLocalMediaFileHandle
  };
})();
