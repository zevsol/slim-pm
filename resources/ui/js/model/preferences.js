const languageKey = "slim-pm:lang";
const themeKey = "slim-pm:theme";
const collapseKey = (project) => "slim-pm:collapsed:" + (project || "default");

export function createPreferences(storage) {
  function initialLanguage(defaultLanguage, browserLanguage) {
    const stored = storage.getItem(languageKey);
    if (stored === "zh" || stored === "en") return stored;
    if (defaultLanguage === "zh" || defaultLanguage === "en") return defaultLanguage;
    return String(browserLanguage || "").toLowerCase().startsWith("zh") ? "zh" : "en";
  }

  function initialTheme() {
    return storage.getItem(themeKey) === "dark" ? "dark" : "light";
  }

  function readCollapsed(project) {
    try {
      return JSON.parse(storage.getItem(collapseKey(project)) || "{}") ?? {};
    } catch {
      return {};
    }
  }

  function isStageCollapsed(project, root) {
    const saved = readCollapsed(project);
    return Object.hasOwn(saved, root.id)
      ? Boolean(saved[root.id])
      : Boolean(root.fold || root.computedStatus === "done" || root.computedStatus === "dropped");
  }

  function setStageCollapsed(project, id, collapsed) {
    const saved = { ...readCollapsed(project), [id]: collapsed };
    storage.setItem(collapseKey(project), JSON.stringify(saved));
  }

  return {
    initialLanguage,
    initialTheme,
    saveLanguage(value) { storage.setItem(languageKey, value === "zh" ? "zh" : "en"); },
    saveTheme(value) { storage.setItem(themeKey, value === "dark" ? "dark" : "light"); },
    isStageCollapsed,
    setStageCollapsed
  };
}
