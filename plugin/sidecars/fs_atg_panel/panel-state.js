    const LS_POLICIES_KEY = 'fs_atg_model_policies_v1';
    function loadLocalPolicies() {
      try {
        const raw = localStorage.getItem(LS_POLICIES_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const out = {};
          for (const [k, v] of Object.entries(parsed)) {
            if (k && ['allow', 'ask', 'deny'].includes(v)) out[k] = v;
          }
          return out;
        }
      } catch {}
      return {};
    }
    function saveLocalPolicies(policies) {
      try {
        if (!policies || typeof policies !== 'object') return;
        const merged = { ...loadLocalPolicies(), ...policies };
        localStorage.setItem(LS_POLICIES_KEY, JSON.stringify(merged));
      } catch {}
    }

    let S = {
      active: null,
      history: null,
      models: [],
      modelCatalog: [],
      imageModels: [],
      imageModelsMeta: {},
      imageModelPreference: 'auto',
      imageGenMode: 'auto',
      routingMatrix: null,
      tierModels: { light: [], medium: [], heavy: [] },
      tiers: { light: [], medium: [], heavy: [] },
      modelPolicies: loadLocalPolicies(),
      allowedModels: [],
      blockedModels: [],
      autoDelegate: true,
      recentErrors: 0,
      authLogin: { state: 'idle' },
    };
    let stateLoad = 'loading';
    let selectedChoice = '';
    let pendingApproval = null;
    let settingsLoaded = false;
    let localPolicySyncedToServer = false;
    let pollTimer = null;
    let loginPollTimer = null;
    let settingsSaveInFlight = 0;
    let settingsSaveSeq = 0;
    const pendingUiOverrides = {};
    const pendingOwners = new Map();
    let lastPollStarted = 0;
    let lastPollApplied = 0;
    let settingsTail = Promise.resolve();
    const sliderWrites = new Map();
    let hoverTimer = null;
    let popHideTimer = null;
    let activeTab = 'dash';
    let modelsSubTab = 'catalog';
    let matrixEffortFilter = 'all';
    const expandedMatrixCats = new Set();
    let settingsSubTab = 'essential';
    let logFilter = 'all';
    let logEntries = [];
    let modelQuery = '';
    const KEY_MASK = '••••••••••••';
    let keyIsMask = false;
    let keyIsVisible = false;
    let draggingCutoff = null;
    let liveVisionAttached = false;
    let liveStreamActive = false;
    let liveStreamTimer = null;
    let availableScreens = [];
    const expandedHistory = new Set();

