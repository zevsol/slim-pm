export const DEFAULT_FILTERS = Object.freeze({
  filterStatus: "all",
  filterPriority: "all",
  filterTag: "",
  searchQuery: "",
  hideDone: false
});

export function createWorkspace() {
  let view = "stages";
  let stageMode = "all";
  let returnLocation = null;
  let filters = DEFAULT_FILTERS;

  return {
    snapshot() { return { view, stageMode, returnLocation, filters }; },
    setView(value) { view = value; },
    setStageMode(value) { stageMode = value; },
    setReturnLocation(value) { returnLocation = value; },
    setFilters(changes) { filters = Object.freeze({ ...filters, ...changes }); },
    resetFilters() { filters = DEFAULT_FILTERS; }
  };
}
