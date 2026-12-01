let currentAccount = null;

export function selectWorkspaceAccount(account) {
  if (account !== null && (typeof account !== 'string' || !/^[a-zA-Z0-9_-]{1,96}$/.test(account))) {
    throw Error('账号标识无效');
  }
  currentAccount = account;
}

export const workspaceAccount = () => currentAccount;
export const scopedKey = (account, key) => account ? key + '.account.' + account : key;

export function notifyWorkspaceWrite(account) {
  if (account && typeof globalThis.dispatchEvent === 'function') {
    globalThis.dispatchEvent(new CustomEvent('manxing-workspace-write', {detail: {account}}));
  }
}

export function workspaceStorage(account, storage) {
  return {
    getItem(key) { return storage.getItem(scopedKey(account, key)); },
    setItem(key, value) {
      storage.setItem(scopedKey(account, key), value);
      notifyWorkspaceWrite(account);
    },
    removeItem(key) {
      storage.removeItem(scopedKey(account, key));
      notifyWorkspaceWrite(account);
    },
  };
}
