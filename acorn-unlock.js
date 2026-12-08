const cloudHopAccess = (() => {
  const unlockKey = 'nancy-cloud-hop-unlocked-v1';

  function isUnlocked() {
    for (const name of ['localStorage', 'sessionStorage']) {
      try {
        if (window[name].getItem(unlockKey) === '1') return true;
      } catch { /* The browser can block storage. */ }
    }
    return false;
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

  return { isUnlocked, unlock };
})();
