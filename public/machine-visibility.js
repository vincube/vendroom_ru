(function(){
  const CACHE_TTL_MS = 5 * 60 * 1000;

  function readStorage(key) {
    try { return localStorage.getItem(key) || sessionStorage.getItem(key); } catch (_) { return null; }
  }

  function getContext() {
    const ownerId = parseInt(readStorage('owner_id'), 10) || 0;
    const token = readStorage('token') || '';
    const memberId = parseInt(readStorage('member_id'), 10) || 0;
    const userId = parseInt(readStorage('user_id'), 10) || 0;
    const memberSessionToken = readStorage('member_session_token') || '';
    return { ownerId, token, memberId, userId, memberSessionToken };
  }

  function cacheKey(scopeMemberId) {
    const ctx = getContext();
    return `machineVisibility:${ctx.ownerId}:${scopeMemberId}`;
  }

  function readCache(scopeMemberId) {
    try {
      const raw = sessionStorage.getItem(cacheKey(scopeMemberId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.savedAt || (Date.now() - parsed.savedAt) > CACHE_TTL_MS) return null;
      return parsed.data || null;
    } catch (_) {
      return null;
    }
  }

  function writeCache(scopeMemberId, data) {
    try {
      sessionStorage.setItem(cacheKey(scopeMemberId), JSON.stringify({ savedAt: Date.now(), data }));
    } catch (_) {}
  }

  function clearCache(scopeMemberId) {
    const ctx = getContext();
    const scopes = typeof scopeMemberId === 'number' ? [scopeMemberId] : [0, ctx.memberId].filter((v, i, arr) => arr.indexOf(v) === i);
    scopes.forEach((scope) => {
      try { sessionStorage.removeItem(cacheKey(scope)); } catch (_) {}
    });
  }

  async function post(endpoint, payload) {
    const res = await fetch(`/api/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error(data.error || 'Request failed');
    return data;
  }

  async function fetchVisibility(options = {}) {
    const ctx = getContext();
    if (!ctx.ownerId || !ctx.token) {
      return { enabled: false, items: [], scopeMemberId: 0, effectiveScopeMemberId: 0 };
    }
    const scopeMemberId = options.scopeMemberId != null ? options.scopeMemberId : ctx.memberId;
    if (!options.force) {
      const cached = readCache(scopeMemberId);
      if (cached) return cached;
    }
    const data = await post('machine-visibility/get', {
      token: ctx.token,
      ownerId: ctx.ownerId,
      userId: ctx.userId,
      scopeMemberId,
      memberSessionToken: ctx.memberSessionToken || undefined,
      fallbackToOwner: options.fallbackToOwner !== false
    });
    writeCache(scopeMemberId, data);
    return data;
  }

  function machineIdOf(item) {
    const raw = item && (item.id ?? item.machine_id ?? item.machineId);
    return raw == null ? null : String(raw);
  }

  async function filterMachines(list, options = {}) {
    const arr = Array.isArray(list) ? list.slice() : [];
    if (!arr.length) return arr;
    try {
      const visibility = await fetchVisibility(options);
      if (!visibility || !visibility.enabled) return arr;
      const allowed = new Set((visibility.items || [])
        .filter(item => item.display !== false)
        .map(item => String(item.machine_id)));
      return arr.filter(item => allowed.has(machineIdOf(item)));
    } catch (_) {
      return arr;
    }
  }

  window.MachineVisibility = {
    getContext,
    fetchVisibility,
    filterMachines,
    clearCache
  };
})();
