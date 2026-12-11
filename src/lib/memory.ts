/** Clears private things kept in memory, such as photos and unsaved work, when the user changes. */
const tasks: (() => void)[] = [];

export const onUserChange = (task: () => void) => { tasks.push(task); };
export const clearMemory = () => tasks.forEach((task) => task());

/** Unsaved estimates kept in the browser, so a reload does not lose them. Removed when the person logs out. */
export const STORED_DRAFT = 'erp:estimate-draft:';
export const forgetStoredDrafts = () => {
  try { Object.keys(localStorage).filter((k) => k.startsWith(STORED_DRAFT)).forEach((k) => localStorage.removeItem(k)); } catch { /* nothing kept */ }
};
