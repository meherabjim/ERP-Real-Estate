/** Clears private things kept in memory, such as photos and unsaved work, when the user changes. */
const tasks: (() => void)[] = [];

export const onUserChange = (task: () => void) => { tasks.push(task); };
export const clearMemory = () => tasks.forEach((task) => task());
