const cloudHopAccess = (() => {
  const unlockKey = 'nancy-cloud-hop-unlocked-v1';

  function hasUnlock(name) {
    try {
      return window[name].getItem(unlockKey) === '1';
    } catch {
      return false;
    }
  }

  function isPersisted() {
    return hasUnlock('localStorage');
  }

  function isUnlocked() {
    return isPersisted() || hasUnlock('sessionStorage');
  }

  function unlock() {
    for (const name of ['localStorage', 'sessionStorage']) {
      try {
        window[name].setItem(unlockKey, '1');
        return true;
      } catch { /* Try the next available store. */ }
    }
    return false;
  }

  return { isUnlocked, isPersisted, unlock };
})();
